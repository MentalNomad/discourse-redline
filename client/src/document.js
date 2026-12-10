import { parseFragment, serializeOuter } from "parse5";

const INLINE = new Set(["strong", "b", "em", "i", "s", "del", "ins", "u", "code", "sub", "sup", "a", "span"]);
const CONTAINERS = new Set(["div", "section", "article", "blockquote", "tbody", "thead", "tfoot"]);
const attr = (node, key) => node.attrs?.find((a) => a.name === key)?.value;
const children = (node) => node.childNodes || [];
export const normalize = (text) => text.replace(/\s+/gu, " ").trim();
function checkAttributes(node, warnings) {
  const allowed = { a: ["href", "title"], ol: ["start", "reversed"], li: ["value"], td: ["colspan", "rowspan"], th: ["colspan", "rowspan"] }[node.tagName] || [];
  if (node.attrs?.some((a) => !allowed.includes(a.name))) warnings.add("Some HTML attributes are represented only in the source comparison; review custom formatting there.");
}

function runsFor(nodes, warnings, marks = []) {
  const runs = [];
  for (const node of nodes) {
    checkAttributes(node, warnings);
    if (node.nodeName === "#text") {
      runs.push({ text: node.value, marks });
    } else if (node.tagName === "br") {
      runs.push({ text: "\n", marks });
    } else if (INLINE.has(node.tagName)) {
      const tag = ({ b: "strong", i: "em" })[node.tagName] || node.tagName;
      const mark = tag === "a" ? { tag, href: attr(node, "href") || "", title: attr(node, "title") || "" } : { tag };
      if (tag === "span" && node.attrs?.length) warnings.add("Some span attributes are shown only in the source comparison.");
      runs.push(...runsFor(children(node), warnings, tag === "span" ? marks : [...marks, mark]));
    } else if (node.nodeName !== "#comment") {
      warnings.add("Unsupported embedded content is represented literally. Review the source comparison.");
      runs.push({ text: `[${serializeOuter(node)}]`, marks: [] });
    }
  }
  return runs;
}

/** Inert HTML parsing. No input HTML is ever inserted into a live document. */
export function parseDocument(html, { maxBlocks = 600, maxChars = 300000 } = {}) {
  if (typeof html !== "string" || html.length > maxChars) throw new Error("Document exceeds the comparison size limit.");
  const blocks = [], warnings = new Set();
  let heading = "", tableNumber = 0;
  const emit = (kind, node, context, meta = {}, nodes = children(node)) => {
    const runs = runsFor(nodes, warnings);
    const block = { index: blocks.length, kind, heading, context, meta, runs, text: runs.map((r) => r.text).join("") };
    if (kind === "heading") heading = normalize(block.text);
    blocks.push(block);
    if (blocks.length > maxBlocks) throw new Error("Document has too many blocks to compare.");
    return block;
  };
  const walk = (nodes, context = []) => {
    for (const node of nodes) {
      checkAttributes(node, warnings);
      const tag = node.tagName;
      if (node.nodeName === "#comment") continue;
      if (node.nodeName === "#text") {
        if (node.value.trim()) emit("paragraph", node, context, {}, [node]);
      } else if (/^h[1-6]$/.test(tag)) {
        emit("heading", node, context, { level: Number(tag[1]) });
      } else if (tag === "p" || tag === "pre") {
        emit(tag === "pre" ? "code" : "paragraph", node, context);
      } else if (tag === "ol" || tag === "ul") {
        const items = children(node).filter((n) => n.tagName === "li");
        const reversed = attr(node, "reversed") !== undefined;
        let number = Number(attr(node, "start") || (reversed ? items.length : 1));
        for (const item of items) {
          if (attr(item, "value") !== undefined) number = Number(attr(item, "value"));
          const label = tag === "ol" ? `${number}.` : "•";
          const nested = children(item).filter((n) => ["ol", "ul"].includes(n.tagName));
          const own = children(item).filter((n) => !nested.includes(n));
          // Markdown's loose lists wrap their text in paragraphs.
          const flat = own.flatMap((n) => n.tagName === "p" ? [...children(n), { nodeName: "#text", value: "\n" }] : [n]);
          emit("list-item", item, context, { label, depth: context.filter((v) => v.startsWith("list:")).length, list: tag }, flat);
          walk(nested, [...context, `list:${tag}:${label}`]);
          number += reversed ? -1 : 1;
        }
      } else if (tag === "table") {
        const table = ++tableNumber;
        const rows = [];
        const collect = (n) => {
          if (n.tagName === "tr") rows.push(n);
          else for (const c of children(n)) collect(c);
        };
        collect(node);
        const firstCells = children(rows[0] || {}).filter((n) => ["th", "td"].includes(n.tagName));
        const columns = firstCells.some((n) => n.tagName === "th") ? firstCells.map((n) => normalize(runsFor(children(n), warnings).map((r) => r.text).join(""))) : [];
        for (const row of rows) {
          const cells = children(row).filter((n) => ["td", "th"].includes(n.tagName)).map((cell) => {
            const runs = runsFor(children(cell), warnings);
            const meta = { header: cell.tagName === "th", colspan: attr(cell, "colspan") || "1", rowspan: attr(cell, "rowspan") || "1" };
            if (meta.colspan !== "1" || meta.rowspan !== "1") warnings.add("Merged table cells require review against the original table.");
            return { text: runs.map((r) => r.text).join(""), runs, meta };
          });
          const block = emit("table-row", row, context, { table, columns }, []);
          block.cells = cells;
          block.text = cells.map((c) => c.text).join("\t");
          block.runs = [{ text: block.text, marks: [] }];
          block.rowKey = normalize(cells[0]?.text || "");
        }
        const captions = children(node).filter((n) => n.tagName === "caption");
        for (const caption of captions) emit("paragraph", caption, context, { caption: true });
      } else if (CONTAINERS.has(tag)) {
        walk(children(node), tag === "blockquote" ? [...context, "quote"] : context);
      } else if (tag === "hr") {
        emit("separator", node, context);
      } else {
        warnings.add("Unsupported block content is represented literally. Review the source comparison.");
        emit("unsupported", node, context, {}, [{ nodeName: "#text", value: serializeOuter(node) }]);
      }
    }
  };
  walk(children(parseFragment(html)));
  return { blocks, warnings: [...warnings] };
}
