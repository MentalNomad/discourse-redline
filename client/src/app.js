import { ComparisonWorker } from "./worker-client.js";
import { renderComparison, renderSource, escapeHTML } from "./render.js";
import { comparisonURL, markdownReference, makeEvidence, exportHTML, snapshotHash } from "./export.js";

const $ = (id) => document.getElementById(id);
const { apiBase, assetBase } = document.documentElement.dataset;
const worker = new ComparisonWorker(`${assetBase}/redline-worker.js`);
let pair, result, generation = 0, controller, nextBefore;
const knownVersions = new Map();

function status(message, error = false) {
  $("status").textContent = message;
  $("status").classList.toggle("error", error);
}

async function json(path, signal) {
  const response = await fetch(`${apiBase}/${path}`, { credentials: "same-origin", cache: "no-store", signal, headers: { Accept: "application/json" } });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) throw new Error(data.errors?.join(" ") || "The selected history is unavailable or you no longer have access.");
  return data;
}

function populate(from, to) {
  for (const value of [from, to]) if (value && !knownVersions.has(Number(value))) knownVersions.set(Number(value), { version: Number(value) });
  for (const id of ["from", "to"]) {
    $(id).replaceChildren();
    for (const version of [...knownVersions.values()].sort((a, b) => b.version - a.version)) {
      const option = document.createElement("option");
      option.value = version.version;
      option.textContent = `Version ${version.version}${version.created_at ? ` · ${new Date(version.created_at).toLocaleDateString()}` : ""}`;
      $(id).append(option);
    }
  }
  if (from) $("from").value = from;
  if (to) $("to").value = to;
}

async function loadVersions(before) {
  const data = await json(`versions${before ? `?before=${before}` : ""}`);
  for (const v of data.versions) knownVersions.set(v.version, v);
  nextBefore = data.next_before;
  $("more").hidden = !nextBefore;
  $("document-title").textContent = data.title;
  if (data.incomplete_history) status("Some older versions cannot be reconstructed from retained history.");
  return data;
}

function render() {
  $("comparison").innerHTML = renderComparison(result, { mode: $("mode").value, changesOnly: $("changes-only").checked });
  $("source-content").innerHTML = renderSource(result);
  const warnings = [...result.warnings];
  if (pair.before.rendering_fallback || pair.after.rendering_fallback) warnings.unshift("A historical rendering is unavailable. That version is displayed as literal Markdown.");
  $("warnings").innerHTML = warnings.map((w) => `<li>${escapeHTML(w)}</li>`).join("");
  $("warnings").hidden = !warnings.length;
  $("metadata").textContent = `Engine ${result.engine}\nBefore v${pair.before.version}: ${pair.before.sha256}\nAfter v${pair.after.version}: ${pair.after.sha256}`;
  for (const id of ["view-tools", "source", "provenance", "export-note"]) $(id).hidden = false;
}

async function compare({ preserveHashes = false } = {}) {
  const id = ++generation;
  controller?.abort(); controller = new AbortController(); worker.cancel();
  pair = null; result = null;
  for (const name of ["view-tools", "source", "provenance", "warnings", "refresh-pair", "export-note"]) $(name).hidden = true;
  $("comparison").replaceChildren();
  status("Loading selected versions…");
  try {
    const query = new URLSearchParams({ from: $("from").value, to: $("to").value });
    const loaded = await json(`compare?${query}`, controller.signal);
    if (id !== generation) return;
    const url = new URL(location.href);
    for (const [side, hashName] of [["before", "from_hash"], ["after", "to_hash"]]) {
      const computedHash = await snapshotHash(loaded[side]);
      if (id !== generation) return;
      if (computedHash !== loaded[side].sha256) throw new Error("Snapshot verification failed.");
      if (preserveHashes && url.searchParams.has(hashName) && loaded[side].sha256 !== url.searchParams.get(hashName)) {
        $("refresh-pair").hidden = false;
        throw new Error("The contents of a linked version have changed. This link no longer identifies the original comparison.");
      }
    }
    if (id !== generation) return;
    status("Comparing document structure and wording…");
    const compared = await worker.compare(loaded.before, loaded.after);
    if (id !== generation) return;
    pair = loaded; result = compared;
    history.replaceState(null, "", comparisonURL(location.href, pair));
    render();
    status(`Version ${pair.before.version} → ${pair.after.version} · ${result.summary.changed} changed blocks · ${result.summary.moved} moved`);
  } catch (error) {
    if (id === generation && error.name !== "AbortError") status(error.message, true);
  }
}

async function copy(text) {
  try { await navigator.clipboard.writeText(text); status("Copied to clipboard."); }
  catch {
    const input = document.createElement("textarea"); input.value = text; input.readOnly = true;
    $("status").replaceChildren(document.createTextNode("Copy this reference: "), input); input.focus(); input.select();
  }
}

function download(name, data, type) {
  const url = URL.createObjectURL(new Blob([data], { type }));
  const a = document.createElement("a"); a.href = url; a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}

async function exportFile(kind) {
  if (!pair) return;
  const selected = pair, compared = result, id = generation;
  try {
    const fresh = await json(`compare?from=${selected.before.version}&to=${selected.after.version}`);
    if (id !== generation) return;
    if (fresh.before.sha256 !== selected.before.sha256 || fresh.after.sha256 !== selected.after.sha256) throw new Error("The selected versions changed. Reload before exporting.");
    const evidence = await makeEvidence(selected, compared, comparisonURL(location.href, selected));
    if (id !== generation) return;
    const name = `redline-post-${selected.post_id}-v${selected.before.version}-v${selected.after.version}`;
    if (kind === "html") download(`${name}.html`, exportHTML(evidence), "text/html;charset=utf-8");
    else if (kind === "json") download(`${name}.json`, JSON.stringify(evidence, null, 2), "application/json");
    else {
      const details = [...document.querySelectorAll("details")].map((el) => [el, el.open]);
      details.forEach(([el]) => { el.open = true; });
      window.print();
      details.forEach(([el, open]) => { el.open = open; });
    }
    status(kind === "print" ? "Print view prepared." : "Export downloaded.");
  } catch (error) { status(error.message, true); }
}

$("selection").addEventListener("submit", (event) => { event.preventDefault(); compare(); });
$("swap").addEventListener("click", () => { const old = $("from").value; $("from").value = $("to").value; $("to").value = old; compare(); });
$("refresh-pair").addEventListener("click", () => compare());
$("more").addEventListener("click", async () => {
  try { const from = $("from").value, to = $("to").value; await loadVersions(nextBefore); populate(from, to); }
  catch (error) { status(error.message, true); }
});
for (const id of ["mode", "changes-only"]) $(id).addEventListener("change", () => { if (result) render(); });
$("share").addEventListener("click", () => { if (pair) copy(comparisonURL(location.href, pair)); });
$("reference").addEventListener("click", () => { if (pair) copy(markdownReference(comparisonURL(location.href, pair), pair)); });
$("export-html").addEventListener("click", () => exportFile("html"));
$("export-json").addEventListener("click", () => exportFile("json"));
$("print").addEventListener("click", () => exportFile("print"));
window.addEventListener("pagehide", () => { controller?.abort(); worker.cancel(); });
window.addEventListener("popstate", () => { const params = new URL(location.href).searchParams; populate(params.get("from"), params.get("to")); compare({ preserveHashes: true }); });

try {
  await loadVersions();
  const params = new URL(location.href).searchParams;
  const sorted = [...knownVersions.keys()].sort((a, b) => b - a);
  const requested = (key, fallback) => /^[1-9]\d{0,8}$/.test(params.get(key) || "") ? params.get(key) : fallback;
  populate(requested("from", sorted[1] || sorted[0]), requested("to", sorted[0]));
  if (knownVersions.size) await compare({ preserveHashes: true });
  else status("No accessible revisions are available.");
} catch (error) { status(error.message, true); }
