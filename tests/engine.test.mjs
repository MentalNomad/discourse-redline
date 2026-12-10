import test from "node:test";
import assert from "node:assert/strict";
import { readFile } from "node:fs/promises";
import { parseFragment } from "parse5";
import { compareSnapshots } from "../client/src/compare.js";
import { parseDocument } from "../client/src/document.js";
import { escapeHTML, renderComparison, renderSource } from "../client/src/render.js";
import { comparisonURL, exportHTML, makeEvidence, markdownReference, snapshotHash } from "../client/src/export.js";

const fixtures = JSON.parse(await readFile(new URL("../fixtures.json", import.meta.url)));
const snapshot = (cooked, raw = cooked) => ({ cooked, raw });
const compare = (before, after) => compareSnapshots(snapshot(before), snapshot(after));
const fromParts = (parts, side) => parts.filter((p) => p.type !== (side === "before" ? "insert" : "delete")).map((p) => p.text).join("");

function assertLossless(result, before, after) {
  assert.equal(fromParts(result.rawParts, "before"), before.raw);
  assert.equal(fromParts(result.rawParts, "after"), after.raw);
  for (const side of ["before", "after"]) {
    const input = side === "before" ? before : after;
    const blocks = result.operations.flatMap((o) => o[side]).sort((a, b) => a.index - b.index);
    assert.deepEqual(blocks, parseDocument(input.cooked).blocks, `Every ${side} block appears once`);
    for (const operation of result.operations) assert.equal(fromParts(operation.parts, side), operation[side].map((b) => b.text).join("\n\n"));
  }
}

for (const fixture of fixtures.fixtures) test(`source fidelity: ${fixture.name}`, () => {
  const before = snapshot(fixture.old.split(/\n\n/).map((p) => `<p>${escapeHTML(p)}</p>`).join(""), fixture.old);
  const after = snapshot(fixture.new.split(/\n\n/).map((p) => `<p>${escapeHTML(p)}</p>`).join(""), fixture.new);
  assertLossless(compareSnapshots(before, after), before, after);
});

for (const fixture of fixtures.richFixtures) test(`formatted fidelity: ${fixture.name}`, () => {
  const before = snapshot(fixture.old), after = snapshot(fixture.new);
  assertLossless(compareSnapshots(before, after), before, after);
});

test("moved and edited notice clause retains its identity and exposes only deadline wording", () => {
  const f = fixtures.richFixtures.find((x) => x.name === "Moved and edited paragraphs");
  const result = compare(f.old, f.new);
  const move = result.operations.find((o) => o.moved);
  assert.equal(result.summary.moved, 1);
  assert.match(move.before[0].text, /30 days/);
  assert.match(move.after[0].text, /45 days/);
  assert.deepEqual(move.parts.filter((p) => p.type !== "equal").map((p) => p.text), ["30", "45"]);
});

test("duplicate boilerplate deletion does not replace unchanged clauses or invent moves", () => {
  const old = "<p>The director shall disclose any interest.</p><p>The trustee shall disclose any interest.</p><p>The director shall disclose any interest.</p>";
  const result = compare(old, "<p>The director shall disclose any interest.</p><p>The director shall disclose any interest.</p>");
  assert.equal(result.summary.deleted, 1);
  assert.equal(result.summary.changed, 1);
  assert.equal(result.summary.moved, 0);
  assert.match(result.operations.find((o) => !o.after.length).before[0].text, /trustee/);
});

test("table edit remains in Notice and Appeal is a whole-row deletion", () => {
  const f = fixtures.richFixtures.find((x) => x.name === "Table cell and deleted row");
  const result = compare(f.old, f.new);
  const notice = result.operations.find((o) => o.before[0]?.rowKey === "Notice");
  const appeal = result.operations.find((o) => o.before[0]?.rowKey === "Appeal");
  assert.equal(notice.after[0].rowKey, "Notice");
  assert.equal(notice.cells[1].after.text, "45 days");
  assert.equal(appeal.after.length, 0);
  assert.equal(result.summary.deleted, 1);
});

test("renamed and duplicate table labels are handled conservatively", () => {
  const result = compare("<table><tr><td>A</td><td>10</td></tr><tr><td>A</td><td>20</td></tr></table>", "<table><tr><td>A</td><td>30</td></tr><tr><td>B</td><td>20</td></tr></table>");
  assert.equal(result.operations.filter((o) => o.before.length && o.after.length).length, 0);
  assert.ok(result.warnings.some((w) => w.includes("ambiguous")));
});

test("paragraph splits and joins retain all clauses", () => {
  const a = "<p>The board approves the request. The secretary records the decision.</p>";
  const b = "<p>The board approves the request.</p><p>The secretary records the decision promptly.</p>";
  assert.equal(compare(a, b).operations[0].reason, "split paragraph");
  assert.equal(compare(b, a).operations[0].reason, "joined paragraphs");
});

test("link, emphasis and numbering changes remain visible even with identical wording", () => {
  for (const name of ["Formatting only", "Link destination only", "Ordered list renumbering"]) {
    const f = fixtures.richFixtures.find((x) => x.name === name);
    const result = compare(f.old, f.new);
    assert.ok(result.summary.changed > 0, name);
    assert.match(renderComparison(result), /Formatting, links, or structure changed/);
  }
});

test("moving emphasis to a different word opens the before-and-after comparison", () => {
  const result = compare("<p>The <strong>board</strong> shall act.</p>", "<p>The board <strong>shall</strong> act.</p>");
  assert.equal(result.summary.changed, 1);
  assert.match(renderComparison(result), /<details open><summary>Formatting/);
});

test("column insertion and reordering avoid positional cell comparisons", () => {
  const old = "<table><tr><th>Rule</th><th>Days</th></tr><tr><td>Notice</td><td>30</td></tr></table>";
  for (const next of [
    "<table><tr><th>Rule</th><th>Owner</th><th>Days</th></tr><tr><td>Notice</td><td>Board</td><td>45</td></tr></table>",
    "<table><tr><th>Rule</th><th>Hours</th></tr><tr><td>Notice</td><td>45</td></tr></table>",
  ]) {
    const result = compare(old, next), row = result.operations.find((o) => o.before[0]?.rowKey === "Notice");
    assert.ok(row.tableFallback);
    assert.equal(row.cells, undefined);
    assert.match(renderComparison(result), /Table columns changed/);
    assertLossless(result, snapshot(old), snapshot(next));
  }
});

test("multiple tables cannot silently align identical labels across unrelated tables", () => {
  const a = "<table><tr><td>Notice</td><td>30</td></tr></table>";
  const b = "<table><tr><td>Notice</td><td>90</td></tr></table>";
  const result = compare(a, b + a);
  assert.equal(result.operations.filter((o) => o.before.length && o.after.length).length, 0);
  assert.ok(result.warnings.some((w) => w.includes("Multiple tables")));
});

test("rare clause identifiers improve bulk wording edits without forcing ambiguous matches", () => {
  const old = Array.from({ length: 80 }, (_, i) => `<p>Clause ${i}: the committee shall review application ${i} within 30 days and record its reasons.</p>`).join("");
  const result = compare(old, old.replaceAll("30 days", "45 days"));
  assert.ok(result.operations.filter((o) => o.before.length && o.after.length).length >= 75);
});

test("expired processing budget fails explicitly", () => {
  assert.throws(() => compareSnapshots(snapshot("<p>before</p>"), snapshot("<p>after</p>"), { timeoutMs: -1 }), /time limit/);
});

test("unsupported active content never becomes executable output", () => {
  const malicious = '<p onclick="alert(1)"><a href="javascript:alert(1)">Click</a></p><img src=x onerror=alert(1)><script>alert(1)</script><svg onload=alert(1)></svg>';
  const result = compare("<p>Before</p>", malicious);
  for (const output of [renderComparison(result), renderSource(result)]) {
    assert.doesNotMatch(output, /<(script|svg|img|iframe)\b/i);
    assert.doesNotMatch(output, /\shref="javascript:/i);
    const inspect = (node) => {
      for (const attr of node.attrs || []) assert.doesNotMatch(attr.name, /^on/i);
      for (const child of node.childNodes || []) inspect(child);
    };
    inspect(parseFragment(output));
  }
  assert.ok(result.warnings.length);
});

test("empty inputs, equality, reverse comparisons and exact CRLF/Unicode are preserved", () => {
  for (const [old, next] of [["", ""], ["", "x"], ["x", ""], ["A\r\nJosé ⚖️", "A\r\nZoë ⚖️"]]) {
    const before = snapshot(`<p>${escapeHTML(old)}</p>`, old), after = snapshot(`<p>${escapeHTML(next)}</p>`, next);
    assertLossless(compareSnapshots(before, after), before, after);
    assertLossless(compareSnapshots(after, before), after, before);
  }
  assert.equal(compare("<p>Equal</p>", "<p>Equal</p>").summary.changed, 0);
});

test("bounded input and block counts produce explicit errors", () => {
  assert.throws(() => compareSnapshots(snapshot("<p>12345</p>"), snapshot(""), { maxChars: 4 }), /oversized|size limit/);
  assert.throws(() => compareSnapshots(snapshot("<p>A</p><p>B</p>"), snapshot(""), { maxBlocks: 1 }), /too many blocks/);
});

test("deterministic edits and moves preserve every block in 120 generated comparisons", () => {
  let seed = 17;
  const random = (n) => { seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0; return seed % n; };
  for (let iteration = 0; iteration < 120; iteration++) {
    const clauses = Array.from({ length: 3 + random(12) }, (_, i) => `<p>Clause ${i}: ${["board", "member", "trustee"][random(3)]} shall act within ${10 + random(50)} days.</p>`);
    const changed = [...clauses];
    changed.splice(random(changed.length), 1);
    changed.push(changed.shift());
    changed[random(changed.length)] = `<p>A new exception ${iteration} applies to emergencies.</p>`;
    const before = snapshot(clauses.join("")), after = snapshot(changed.join(""));
    assertLossless(compareSnapshots(before, after), before, after);
  }
});

test("share references and offline exports are tied to exact snapshot hashes", async () => {
  const before = { ...snapshot("<p>30 days.</p>"), version: 1 }, after = { ...snapshot("<p>45 days.</p>"), version: 7 };
  before.sha256 = await snapshotHash(before); after.sha256 = await snapshotHash(after);
  const pair = { post_id: 42, title: "Notice <script>alert(1)</script>", before, after };
  const result = compareSnapshots(before, after);
  const url = comparisonURL("https://forum.example/community/redline/42?unrelated=1", pair);
  assert.equal(new URL(url).searchParams.get("to"), "7");
  assert.equal(new URL(url).searchParams.get("from_hash"), before.sha256);
  assert.match(markdownReference(url, pair), /^\[Compare versions 1 and 7\]/);
  const evidence = await makeEvidence(pair, result, url, "2026-11-13T00:00:00Z");
  const html = exportHTML(evidence);
  assert.match(html, /Content-Security-Policy/);
  assert.doesNotMatch(html, /<script\b/i);
  assert.ok(html.includes(before.sha256) && html.includes(after.sha256));
  assert.equal(JSON.parse(JSON.stringify(evidence)).pair.before.raw, before.raw);
  await assert.rejects(makeEvidence({ ...pair, before: { ...before, raw: "Changed" } }, result, url), /hash verification/);
});
