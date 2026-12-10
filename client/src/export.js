import { ENGINE_VERSION } from "./compare.js";
import { escapeHTML, renderComparison, renderSource, STYLES } from "./render.js";

export async function sha256(text) {
  const bytes = new TextEncoder().encode(text);
  return [...new Uint8Array(await globalThis.crypto.subtle.digest("SHA-256", bytes))].map((n) => n.toString(16).padStart(2, "0")).join("");
}

export async function snapshotHash(snapshot) {
  // JSON field order is part of this draft's hash format and matches the Ruby service.
  return sha256(JSON.stringify([snapshot.raw, snapshot.cooked]));
}

export function comparisonURL(base, pair) {
  const url = new URL(base);
  url.search = ""; url.hash = "";
  url.searchParams.set("from", pair.before.version);
  url.searchParams.set("to", pair.after.version);
  // Hashes detect grace-period edits and history renumbering. They do not grant access.
  url.searchParams.set("from_hash", pair.before.sha256);
  url.searchParams.set("to_hash", pair.after.sha256);
  return url.href;
}

export function markdownReference(url, pair) {
  const encoded = String(url).replace(/[<>\s()]/g, (c) => encodeURIComponent(c));
  return `[Compare versions ${Number(pair.before.version)} and ${Number(pair.after.version)}](<${encoded}>)`;
}

export async function makeEvidence(pair, result, url, createdAt = new Date().toISOString()) {
  for (const snapshot of [pair.before, pair.after]) {
    if (await snapshotHash(snapshot) !== snapshot.sha256) throw new Error("Snapshot hash verification failed. Reload the comparison.");
  }
  return { format: "discourse-redline-evidence", format_version: 1, engine: ENGINE_VERSION, created_at: createdAt, source_url: url, pair, result };
}

export function exportHTML(evidence) {
  const { pair, result } = evidence;
  return `<!doctype html><html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1"><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; base-uri 'none'; form-action 'none'"><title>${escapeHTML(pair.title || "Document redline")}</title><style>${STYLES}</style></head><body><main><h1>${escapeHTML(pair.title || "Document redline")}</h1><p>Version ${escapeHTML(pair.before.version)} → ${escapeHTML(pair.after.version)}</p><p class="export-note">Exported snapshot. Access changes on the forum do not remove downloaded copies.</p><div class="metadata"><p>Source: ${escapeHTML(evidence.source_url)}</p><p>Generated ${escapeHTML(evidence.created_at)} · Engine ${escapeHTML(evidence.engine)}</p><p>Before SHA-256: ${escapeHTML(pair.before.sha256)}<br>After SHA-256: ${escapeHTML(pair.after.sha256)}</p></div>${result.warnings.length ? `<ul class="warnings">${result.warnings.map((w) => `<li>${escapeHTML(w)}</li>`).join("")}</ul>` : ""}${renderComparison(result)}<h2>Markdown source comparison</h2>${renderSource(result)}</main></body></html>`;
}
