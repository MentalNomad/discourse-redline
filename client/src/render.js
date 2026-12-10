export const escapeHTML = (value) => String(value ?? "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[c]);

export const STYLES = `
:root{color-scheme:light;font:17px/1.55 system-ui,sans-serif;color:#1c2932;background:#f3f5f7}
*{box-sizing:border-box}body{margin:0}main{max-width:1200px;margin:32px auto;padding:0 24px}h1{font-size:2rem;margin-bottom:.3em}
a{color:#125e9c}button,select,input{font:inherit;padding:8px 12px;border:1px solid #9aa8b3;border-radius:5px;background:white;color:inherit}
button{cursor:pointer}button:disabled{opacity:.5;cursor:default}button:focus-visible,select:focus-visible,a:focus-visible{outline:3px solid #2e6edb;outline-offset:3px}
.toolbar{display:flex;gap:12px;align-items:end;flex-wrap:wrap;margin:22px 0}.toolbar label{display:grid;gap:4px}.toolbar .check{display:block}
.status{padding:12px;background:#e9eff6;border-radius:4px}.error{background:#ffeded;color:#8a1320}.muted,small{color:#4c5d68}
.redline-block{background:white;border:1px solid #cdd5dc;border-radius:7px;margin:14px 0;padding:18px;break-inside:avoid}
.block-label{font-size:.8rem;color:#4c5d68;margin-bottom:8px}.redline-text{white-space:pre-wrap;overflow-wrap:anywhere}
ins{background:#d8f3e1;color:#084e2c;text-decoration:underline;text-decoration-thickness:2px}del{background:#fbe0df;color:#8b2028;text-decoration:line-through}del+ins{margin-left:.15em}
.move{color:#57419b;font-weight:600}.columns{display:grid;grid-template-columns:1fr 1fr;gap:20px}.columns>div{min-width:0}
.original{white-space:pre-wrap;overflow-wrap:anywhere}.original p{margin:.5em 0}.original blockquote{border-left:3px solid #bbb;padding-left:12px}
.link-target{font-size:.8em;color:#525b66;overflow-wrap:anywhere}.table-row{width:100%;table-layout:fixed;border-collapse:collapse}
.cell{padding:9px;border:1px solid #bec9d0;white-space:pre-wrap;overflow-wrap:anywhere}.table-row .cell:first-child{font-weight:600}.column-label{display:block;font-size:.75em;color:#4c5d68;font-weight:normal;margin-bottom:4px}
.warnings{background:#fff2d4;padding:12px 32px}.metadata{font-size:.8rem;overflow-wrap:anywhere;white-space:pre-wrap}summary{cursor:pointer}details{margin-top:12px}
.export-note{font-size:.9rem}.hidden,[hidden]{display:none!important}.number{font-weight:bold;margin-right:8px}
@media(max-width:650px){main{padding:0 12px;margin:20px auto}.columns{grid-template-columns:1fr}.toolbar{gap:8px}.redline-block{padding:12px}}
@media print{:root{background:white;font-size:11pt}main{max-width:none;margin:0;padding:0}.toolbar,.no-print{display:none!important}.redline-block{border-color:#ccc}ins,del{-webkit-print-color-adjust:exact;print-color-adjust:exact}details>summary{display:none}details>*{display:block}a{color:inherit}}
`;

function markText(text, marks, includeTargets = false) {
  let html = escapeHTML(text);
  for (const mark of [...marks].reverse()) {
    if (mark.tag === "a") html = `<span class="link-text"><u>${html}</u>${includeTargets ? `<span class="link-target"> [${escapeHTML(mark.href)}${mark.title ? `; ${escapeHTML(mark.title)}` : ""}]</span>` : ""}</span>`;
    else if (["strong", "em", "s", "del", "ins", "u", "code", "sub", "sup"].includes(mark.tag)) {
      // Source del/ins are shown as formatting, without adopting the redline classes.
      const tag = mark.tag === "del" ? "s" : mark.tag === "ins" ? "u" : mark.tag;
      html = `<${tag}>${html}</${tag}>`;
    }
  }
  return html;
}

function sliceRuns(runs, start, length) {
  let offset = 0, html = "";
  for (const run of runs) {
    const end = offset + run.text.length;
    if (end > start && offset < start + length) html += markText(run.text.slice(Math.max(0, start - offset), Math.min(run.text.length, start + length - offset)), run.marks);
    offset = end;
  }
  return html;
}

function joinedRuns(blocks) {
  return blocks.flatMap((b, i) => [...(i ? [{ text: "\n\n", marks: [] }] : []), ...b.runs]);
}

export function renderParts(parts, oldRuns, newRuns) {
  return parts.map((p) => {
    const runs = p.type === "delete" ? oldRuns : newRuns;
    const offset = p.type === "delete" ? p.oldOffset : p.newOffset;
    const html = runs ? sliceRuns(runs, offset, p.text.length) : escapeHTML(p.text);
    return p.type === "equal" ? html : `<${p.type === "delete" ? "del" : "ins"}>${html}</${p.type === "delete" ? "del" : "ins"}>`;
  }).join("");
}

const originalRuns = (runs) => runs.map((r) => markText(r.text, r.marks, true)).join("");
function renderOriginal(block) {
  if (block.kind === "table-row") return `<table class="table-row"><tbody><tr>${block.cells.map((cell, i) => `<td class="cell">${!cell.meta.header && block.meta.columns?.[i] ? `<span class="column-label">${escapeHTML(block.meta.columns[i])}</span>` : ""}${originalRuns(cell.runs)}${cell.meta.colspan !== "1" || cell.meta.rowspan !== "1" ? `<small> [span ${escapeHTML(cell.meta.colspan)} × ${escapeHTML(cell.meta.rowspan)}]</small>` : ""}</td>`).join("")}</tr></tbody></table>`;
  const text = originalRuns(block.runs);
  const label = block.meta.label ? `<span class="number">${escapeHTML(block.meta.label)}</span>` : "";
  const tag = block.kind === "heading" ? `h${block.meta.level}` : block.kind === "code" ? "pre" : "p";
  const nesting = block.context.filter((c) => c.startsWith("list:")).map((c) => c.split(":").at(-1));
  const body = `${nesting.length ? `<small>Within list item ${escapeHTML(nesting.join(" → "))}</small>` : ""}<${tag}>${label}${text}</${tag}>`;
  return block.context.includes("quote") ? `<blockquote>${body}</blockquote>` : body;
}

function presentationKey(blocks) {
  const annotations = (runs) => {
    let offset = 0;
    return runs.flatMap((r) => { const start = offset; offset += r.text.length; return r.marks.length ? [[start, offset, r.text, r.marks]] : []; });
  };
  return JSON.stringify(blocks.map((b) => [b.kind, b.context, b.meta, annotations(b.runs), b.cells?.map((c) => [c.meta, annotations(c.runs)])]));
}

export function renderComparison(result, { mode = "inline", changesOnly = false } = {}) {
  const blocks = result.operations.filter((o) => !changesOnly || o.changed).map((o) => {
    const pos = (ids) => ids.length ? ids.map((i) => i + 1).join(", ") : "—";
    const kind = o.before[0]?.kind || o.after[0]?.kind;
    const name = ({ paragraph: "Paragraph", heading: "Heading", "table-row": "Table row", "list-item": "List item", code: "Code or source", unsupported: "Embedded content", separator: "Divider" })[kind];
    const label = `${name} · Before position ${pos(o.oldIndexes)} → After position ${pos(o.newIndexes)}`;
    const originals = `<div class="columns"><div><strong>Before</strong><div class="original">${o.before.map(renderOriginal).join("") || "<em>Absent</em>"}</div></div><div><strong>After</strong><div class="original">${o.after.map(renderOriginal).join("") || "<em>Absent</em>"}</div></div></div>`;
    let diff;
    if (o.cells) diff = `<table class="table-row"><tbody><tr>${o.cells.map((cell, i) => `<td class="cell">${!cell.after?.meta.header && o.after[0].meta.columns?.[i] ? `<span class="column-label">${escapeHTML(o.after[0].meta.columns[i])}</span>` : ""}${renderParts(cell.parts, cell.before?.runs, cell.after?.runs)}</td>`).join("")}</tr></tbody></table>`;
    else if (o.tableFallback) diff = "<p>Table columns changed. Review the original rows below.</p>";
    else if (kind === "table-row") {
      const deleted = !!o.before.length, tag = deleted ? "del" : "ins";
      const cells = (o.before[0] || o.after[0]).cells;
      diff = `<table class="table-row"><tbody><tr>${cells.map((cell) => `<td class="cell"><${tag}>${originalRuns(cell.runs)}</${tag}></td>`).join("")}</tr></tbody></table>`;
    }
    else diff = `<div class="redline-text">${renderParts(o.parts, joinedRuns(o.before), joinedRuns(o.after))}</div>`;
    const presentation = o.before.length && o.after.length && (o.presentationChanged || presentationKey(o.before) !== presentationKey(o.after));
    return `<section class="redline-block" data-changed="${o.changed}"><div class="block-label">${escapeHTML(label)}${o.moved ? ' · <span class="move">Moved</span>' : ""}${o.structural ? ` · ${escapeHTML(o.reason)}` : ""}</div>${mode === "side-by-side" ? originals + `<details open><summary>Wording changes</summary>${diff}</details>` : diff + `<details${presentation ? " open" : ""}><summary>${presentation ? "Formatting, links, or structure changed — before and after" : "Original passages"}</summary>${originals}</details>`}</section>`;
  }).join("");
  return blocks || "<p>No changes in this view. The source comparison below includes Markdown changes.</p>";
}

export function renderSource(result) {
  return `<div class="redline-text">${renderParts(result.rawParts)}</div>`;
}
