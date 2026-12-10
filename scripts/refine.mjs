import { mkdir, writeFile } from "node:fs/promises";
import { performance } from "node:perf_hooks";
import { compareSnapshots } from "../client/src/compare.js";

const results = [];
for (const count of [50, 200, 550]) {
  for (const edited of [false, true]) {
    const old = Array.from({ length: count }, (_, i) => `<p>Clause ${i}: the committee shall review application ${i} within 30 days and record its reasons.</p>`);
    const next = old.map((p) => edited ? p.replace("30 days", "45 days") : p);
    if (!edited) next.push(next.shift().replace("30 days", "45 days"));
    const start = performance.now();
    try {
      const result = compareSnapshots({ raw: old.join("\n"), cooked: old.join("") }, { raw: next.join("\n"), cooked: next.join("") });
      results.push({ paragraphs: count, edited, elapsedMs: Math.round(performance.now() - start), ...result.summary, warnings: result.warnings });
    } catch (error) { results.push({ paragraphs: count, edited, elapsedMs: Math.round(performance.now() - start), error: error.message }); }
  }
}
await mkdir("test-results", { recursive: true });
await writeFile("test-results/refinement.json", JSON.stringify(results, null, 2));
console.log(JSON.stringify(results, null, 2));
