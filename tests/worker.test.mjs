import test from "node:test";
import assert from "node:assert/strict";
import { ComparisonWorker } from "../client/src/worker-client.js";

class FakeWorker {
  static instances = [];
  constructor() { FakeWorker.instances.push(this); }
  postMessage(message) { this.message = message; }
  terminate() { this.terminated = true; }
  reply(data) { this.onmessage({ data }); }
}

test("new comparison terminates obsolete work and ignores stale worker replies", async () => {
  const client = new ComparisonWorker("worker.js", FakeWorker);
  const old = client.compare({}, {});
  const rejection = assert.rejects(old, /cancelled/);
  const first = FakeWorker.instances.at(-1);
  const current = client.compare({}, {}), second = FakeWorker.instances.at(-1);
  assert.ok(first.terminated);
  first.reply({ id: first.message.id, result: "obsolete" });
  second.reply({ id: second.message.id, result: "current" });
  assert.equal(await current, "current");
  await rejection;
});

test("worker failures return an actionable error and release the worker", async () => {
  const client = new ComparisonWorker("worker.js", FakeWorker);
  const pending = client.compare({}, {}), worker = FakeWorker.instances.at(-1);
  worker.onerror();
  await assert.rejects(pending, /worker could not run/);
  assert.ok(worker.terminated);
});

test("an unresponsive worker is terminated by the wall-clock watchdog", async () => {
  const client = new ComparisonWorker("worker.js", FakeWorker);
  const pending = client.compare({}, {}, { timeoutMs: 1 }), worker = FakeWorker.instances.at(-1);
  await assert.rejects(pending, /timed out/);
  assert.ok(worker.terminated);
});
