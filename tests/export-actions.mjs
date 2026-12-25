import assert from "node:assert/strict";
import { compareSnapshots } from "../client/src/compare.js";

// Run the viewer's actual click handlers against the Ruby controller in memory.
// This fixture has no network, browser profile, file downloads or printer.
export async function checkExportActions(vm) {
  const nodes = new Map(), actions = [], reads = [];
  const node = (id) => {
    if (!nodes.has(id)) {
      nodes.set(id, {
        value: "", classList: { toggle() {} }, append() {}, replaceChildren() {},
        addEventListener(type, fn) { this[type] = fn; },
      });
    }
    return nodes.get(id);
  };
  globalThis.document = {
    documentElement: { dataset: { apiBase: "/redline/posts/42", assetBase: "/plugins/discourse-redline" } },
    getElementById: node, querySelectorAll: () => [],
    createElement: (tag) => tag === "a" ? { click() { actions.push(this.download); } } : {},
  };
  globalThis.location = { href: "https://fixture.invalid/redline/42?from=1&to=2" };
  globalThis.history = { replaceState() {} };
  globalThis.window = { addEventListener() {}, print() { actions.push("print"); } };
  globalThis.Worker = class {
    terminate() {}
    postMessage({ id, before, after }) {
      this.onmessage({ data: { id, result: compareSnapshots(before, after) } });
    }
  };
  vm.eval("$viewer = permission_fixture");
  globalThis.fetch = async (path) => {
    const url = new URL(path, location.href);
    assert.equal(url.origin, "https://fixture.invalid");
    const list = url.pathname === "/redline/posts/42/versions";
    if (!list) {
      assert.equal(url.pathname, "/redline/posts/42/compare");
      assert.equal(url.search, "?from=1&to=2");
    }
    const result = JSON.parse(vm.eval(list
      ? "JSON.generate(action_response($viewer, :versions))"
      : "JSON.generate(action_response($viewer, :compare, from: 1, to: 2))"
    ).toString());
    reads.push(list ? "versions" : "compare");
    const ok = typeof result !== "string";
    return { ok, json: async () => ok ? result : { errors: ["History unavailable."] } };
  };

  await import("../client/src/app.js");
  assert.match(node("status").textContent, /changed blocks/);
  assert.deepEqual(reads, ["versions", "compare"]);
  const exports = ["export-html", "export-json", "print"];
  const expected = ["redline-post-42-v1-v2.html", "redline-post-42-v1-v2.json", "print"];
  for (const button of exports) await node(button).click();
  assert.deepEqual(actions, expected);
  vm.eval("Post.record.hidden = true");
  for (const button of exports) {
    await node(button).click();
    assert.equal(node("status").textContent, "History unavailable.");
  }
  assert.deepEqual(actions, expected);
  vm.eval("$viewer.staff = true");
  for (const button of exports) await node(button).click();
  assert.deepEqual(actions, [...expected, ...expected]);
  assert.deepEqual(reads.slice(2), Array(9).fill("compare"));
  console.log("PASS HTML, JSON and print actions reauthorize through the controller on all 9 attempts.");
}
