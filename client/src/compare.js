import { diffWordsWithSpace } from "diff";
import { normalize, parseDocument } from "./document.js";

export const ENGINE_VERSION = "0.1.0-draft.1";
const signature = (b) => JSON.stringify([b.kind, b.text, b.context, b.meta, b.runs, b.cells]);
const words = (s) => normalize(s).toLocaleLowerCase("en").match(/[\p{L}\p{N}]+|[^\s\p{L}\p{N}]/gu) || [];

function makeScorer(blocks) {
  const frequency = new Map();
  for (const block of blocks) for (const word of new Set(words(block.text))) frequency.set(word, (frequency.get(word) || 0) + 1);
  const weight = (word) => 1 + Math.log((blocks.length + 1) / ((frequency.get(word) || 0) + 1));
  const cache = new Map();
  const tokens = (s) => {
    if (!cache.has(s)) {
      const list = words(s), counts = new Map();
      for (const word of list) counts.set(word, (counts.get(word) || 0) + 1);
      cache.set(s, { size: list.reduce((total, word) => total + weight(word), 0), counts });
    }
    return cache.get(s);
  };
  return (a, b) => {
    const aa = tokens(a), bb = tokens(b);
    let common = 0;
    for (const [word, count] of aa.counts) common += Math.min(count, bb.counts.get(word) || 0) * weight(word);
    return aa.size + bb.size ? 2 * common / (aa.size + bb.size) : 1;
  };
}

export function textDiff(oldText, newText, deadline = Date.now() + 2000) {
  if (Date.now() > deadline) throw new Error("Comparison exceeded its time limit. Compare smaller revisions.");
  const parts = diffWordsWithSpace(oldText, newText, { timeout: Math.max(1, deadline - Date.now()), maxEditLength: 20000 });
  if (!parts) throw new Error("Comparison exceeded its time or edit limit. Compare smaller revisions.");
  let oldOffset = 0, newOffset = 0;
  return parts.map((p) => {
    const part = { text: p.value, type: p.added ? "insert" : p.removed ? "delete" : "equal", oldOffset, newOffset };
    if (!p.added) oldOffset += p.value.length;
    if (!p.removed) newOffset += p.value.length;
    return part;
  });
}

function compatible(a, b, allowTables = true) {
  if (a.kind !== b.kind) return false;
  // A renamed row label is deliberately shown as deletion/addition in this draft.
  if (a.kind === "table-row") return allowTables && a.rowKey === b.rowKey && a.meta.table === b.meta.table && a.heading === b.heading;
  return true;
}

/** Conservative, deterministic matching. Uncertain pairs remain explicit additions/deletions. */
export function alignBlocks(oldBlocks, newBlocks, deadline = Date.now() + 2000) {
  const pairs = [], oldUsed = new Set(), newUsed = new Set(), notices = new Set();
  const similarity = makeScorer([...oldBlocks, ...newBlocks]);
  const tableCount = (blocks) => new Set(blocks.filter((b) => b.kind === "table-row").map((b) => b.meta.table)).size;
  const allowTables = tableCount(oldBlocks) <= 1 && tableCount(newBlocks) <= 1;
  if (!allowTables) notices.add("Multiple tables require manual alignment in this draft; their rows are shown as deletions and additions.");
  const checkTime = () => { if (Date.now() > deadline) throw new Error("Document matching exceeded its time limit."); };
  const pair = (i, j, reason, extra = {}) => {
    oldUsed.add(i); newUsed.add(j);
    pairs.push({ oldIndexes: [i], newIndexes: [j], reason, ...extra });
  };
  // Anchor unique unchanged text first. Context resolves repeated boilerplate.
  for (let i = 0; i < oldBlocks.length; i++) {
    checkTime();
    const a = oldBlocks[i];
    const candidates = newBlocks.map((b, j) => ({ b, j })).filter(({ b, j }) => !newUsed.has(j) && compatible(a, b, allowTables) && a.text === b.text);
    if (!candidates.length) continue;
    candidates.sort((x, y) => {
      const context = (b) => (a.heading === b.heading ? 2 : 0) + (JSON.stringify(a.context) === JSON.stringify(b.context) ? 1 : 0);
      return context(y.b) - context(x.b) || Math.abs(i - x.j) - Math.abs(i - y.j) || x.j - y.j;
    });
    pair(i, candidates[0].j, "exact text");
    if (candidates.length > 1) notices.add("Repeated text was aligned using context and order; inspect the original positions.");
  }
  // Detect 1-to-2/3 splits and joins before fuzzy one-to-one matching.
  for (const reverse of [false, true]) {
    const aa = reverse ? newBlocks : oldBlocks, bb = reverse ? oldBlocks : newBlocks;
    const usedA = reverse ? newUsed : oldUsed, usedB = reverse ? oldUsed : newUsed;
    for (let i = 0; i < aa.length; i++) {
      checkTime();
      if (usedA.has(i) || aa[i].kind !== "paragraph") continue;
      const candidates = [];
      for (let j = 0; j < bb.length; j++) for (const length of [2, 3]) {
        const group = bb.slice(j, j + length);
        if (group.length !== length || group.some((b, k) => usedB.has(j + k) || b.kind !== "paragraph" || b.heading !== aa[i].heading)) continue;
        const score = similarity(aa[i].text, group.map((b) => b.text).join(" "));
        const bestSingle = Math.max(...group.map((b) => similarity(aa[i].text, b.text)));
        if (score >= 0.78 && score > bestSingle + 0.12) candidates.push({ j, length, score });
      }
      candidates.sort((a, b) => b.score - a.score);
      if (candidates[0] && (!candidates[1] || candidates[0].score - candidates[1].score >= 0.08)) {
        const { j, length } = candidates[0];
        const indexes = Array.from({ length }, (_, k) => j + k);
        usedA.add(i); indexes.forEach((k) => usedB.add(k));
        pairs.push({ oldIndexes: reverse ? indexes : [i], newIndexes: reverse ? [i] : indexes, reason: reverse ? "joined paragraphs" : "split paragraph", structural: true });
      }
    }
  }
  const candidates = [], byOld = new Map(), byNew = new Map();
  for (let i = 0; i < oldBlocks.length; i++) {
    if (Date.now() > deadline) throw new Error("Document matching exceeded its time limit.");
    if (oldUsed.has(i)) continue;
    for (let j = 0; j < newBlocks.length; j++) {
      if (newUsed.has(j) || !compatible(oldBlocks[i], newBlocks[j], allowTables)) continue;
      const a = oldBlocks[i], b = newBlocks[j];
      const score = a.kind === "table-row" ? 0.95 : similarity(a.text, b.text);
      if (score >= 0.58) {
        const c = { i, j, score: score + (a.heading === b.heading ? 0.03 : 0) };
        candidates.push(c);
        if (!byOld.has(i)) byOld.set(i, []);
        if (!byNew.has(j)) byNew.set(j, []);
        byOld.get(i).push(c); byNew.get(j).push(c);
      }
    }
  }
  const sort = (a, b) => b.score - a.score || a.i - b.i || a.j - b.j;
  for (const list of [...byOld.values(), ...byNew.values()]) list.sort(sort);
  candidates.sort(sort);
  for (const c of candidates) {
    checkTime();
    if (oldUsed.has(c.i) || newUsed.has(c.j)) continue;
    const row = byOld.get(c.i), col = byNew.get(c.j);
    if (row[0] !== c || col[0] !== c || row[1] && c.score - row[1].score < 0.08 || col[1] && c.score - col[1].score < 0.08) {
      notices.add("Some possible clause matches were ambiguous and are shown as deletions and additions.");
      continue;
    }
    pair(c.i, c.j, "similar wording");
  }
  // Weighted increasing subsequence: keep the strongest anchors in place and mark outliers as moves.
  const ordered = [...pairs].sort((a, b) => a.oldIndexes[0] - b.oldIndexes[0]);
  const scores = [], previous = [];
  for (let i = 0; i < ordered.length; i++) {
    checkTime();
    const weight = ordered[i].reason === "exact text" ? 2 : 1;
    scores[i] = weight; previous[i] = -1;
    for (let j = 0; j < i; j++) if (ordered[j].newIndexes.at(-1) < ordered[i].newIndexes[0] && scores[j] + weight > scores[i]) {
      scores[i] = scores[j] + weight; previous[i] = j;
    }
  }
  const stationary = new Set();
  let cursor = scores.length ? scores.indexOf(Math.max(...scores)) : -1;
  while (cursor >= 0) { stationary.add(ordered[cursor]); cursor = previous[cursor]; }
  pairs.forEach((p) => { p.moved = !stationary.has(p); });
  oldBlocks.forEach((_, i) => { if (!oldUsed.has(i)) pairs.push({ oldIndexes: [i], newIndexes: [], reason: "deleted" }); });
  newBlocks.forEach((_, j) => { if (!newUsed.has(j)) pairs.push({ oldIndexes: [], newIndexes: [j], reason: "inserted" }); });
  const matched = new Map(pairs.filter((p) => p.oldIndexes.length && p.newIndexes.length).map((p) => [p.oldIndexes[0], p.newIndexes[0]]));
  const nextPosition = new Map();
  let next = newBlocks.length;
  for (let i = oldBlocks.length - 1; i >= 0; i--) {
    nextPosition.set(i, next - 0.5);
    if (matched.has(i)) next = matched.get(i);
  }
  const position = (p) => p.newIndexes[0] ?? nextPosition.get(p.oldIndexes[0]);
  pairs.sort((a, b) => position(a) - position(b) || (a.oldIndexes[0] ?? Infinity) - (b.oldIndexes[0] ?? Infinity));
  return { pairs, notices: [...notices] };
}

export function compareSnapshots(oldSnapshot, newSnapshot, { timeoutMs = 4000, maxChars = 300000, maxBlocks = 600 } = {}) {
  const deadline = Date.now() + timeoutMs;
  for (const snapshot of [oldSnapshot, newSnapshot]) {
    if (typeof snapshot.raw !== "string" || typeof snapshot.cooked !== "string" || snapshot.raw.length > maxChars) throw new Error("Invalid or oversized snapshot.");
  }
  const oldDoc = parseDocument(oldSnapshot.cooked, { maxChars, maxBlocks });
  const newDoc = parseDocument(newSnapshot.cooked, { maxChars, maxBlocks });
  const { pairs, notices } = alignBlocks(oldDoc.blocks, newDoc.blocks, deadline);
  const operations = pairs.map((pair) => {
    const before = pair.oldIndexes.map((i) => oldDoc.blocks[i]);
    const after = pair.newIndexes.map((i) => newDoc.blocks[i]);
    const oldText = before.map((b) => b.text).join("\n\n"), newText = after.map((b) => b.text).join("\n\n");
    const structureChanged = before.length !== after.length || before.some((b, i) => signature(b) !== signature(after[i]));
    const result = { ...pair, before, after, parts: textDiff(oldText, newText, deadline), changed: !!pair.moved || structureChanged };
    if (before[0]?.kind === "table-row" && after[0]?.kind === "table-row" && before[0].cells.length === after[0].cells.length && JSON.stringify(before[0].meta.columns) === JSON.stringify(after[0].meta.columns)) {
      result.cells = Array.from({ length: Math.max(before[0].cells.length, after[0].cells.length) }, (_, i) => ({
        before: before[0].cells[i], after: after[0].cells[i], parts: textDiff(before[0].cells[i]?.text || "", after[0].cells[i]?.text || "", deadline),
      }));
    }
    result.tableFallback = before[0]?.kind === "table-row" && after[0]?.kind === "table-row" && !result.cells;
    result.presentationChanged = oldText === newText && structureChanged;
    return result;
  });
  return {
    engine: ENGINE_VERSION, operations,
    rawParts: textDiff(oldSnapshot.raw, newSnapshot.raw, deadline),
    warnings: [...new Set([...oldDoc.warnings, ...newDoc.warnings, ...notices, ...(operations.some((o) => o.tableFallback) ? ["Table columns changed. Compare the original rows; cells have not been paired across changed columns."] : [])])],
    summary: {
      changed: operations.filter((o) => o.changed).length,
      moved: operations.filter((o) => o.moved).length,
      inserted: operations.filter((o) => !o.before.length).length,
      deleted: operations.filter((o) => !o.after.length).length,
    },
  };
}
