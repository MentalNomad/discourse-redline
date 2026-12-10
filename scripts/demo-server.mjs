import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { pathToFileURL } from "node:url";
import { escapeHTML } from "../client/src/render.js";
import { demoSnapshots } from "./demo-data.mjs";

/** Synthetic API only. This deliberately does not emulate Rails authorization. */
export async function startDemo({ port = 0, prefix = "", state = {} } = {}) {
  const snapshots = await demoSnapshots();
  const assets = new Set(["redline-app.js", "redline-worker.js", "redline.css"]);
  const server = createServer(async (req, res) => {
    try {
      const url = new URL(req.url, "http://localhost");
      const path = url.pathname;
      res.setHeader("Cache-Control", "no-store");
      res.setHeader("Content-Security-Policy", "default-src 'none'; script-src 'self'; worker-src 'self'; style-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'");
      if (req.method !== "GET") { res.writeHead(405).end(); return; }
      if (path.startsWith(`${prefix}/plugins/discourse-redline/`)) {
        const name = path.split("/").at(-1);
        if (!assets.has(name)) { res.writeHead(404).end(); return; }
        res.setHeader("Content-Type", name.endsWith(".css") ? "text/css" : "text/javascript");
        res.end(await readFile(new URL(`../public/${name}`, import.meta.url))); return;
      }
      if (path === `${prefix}/redline/42` || path === "/") {
        let shell = await readFile(new URL("../client/shell.html", import.meta.url), "utf8");
        for (const [key, value] of Object.entries({ API_BASE: `${prefix}/redline/posts/42`, ASSET_BASE: `${prefix}/plugins/discourse-redline`, TITLE: "Governance policy — synthetic example", POST_URL: `${prefix}/redline/42?from=1&to=3` })) shell = shell.replaceAll(`@${key}@`, escapeHTML(value));
        res.setHeader("Content-Type", "text/html;charset=utf-8"); res.end(shell); return;
      }
      if (path.startsWith(`${prefix}/redline/posts/42/`)) {
        res.setHeader("Content-Type", "application/json");
        if (state.deny) { res.writeHead(403).end(JSON.stringify({ errors: ["History access denied."] })); return; }
        if (path.endsWith("/versions")) {
          res.end(JSON.stringify({ title: "Governance policy — synthetic example", versions: snapshots.map((s) => ({ version: s.version, created_at: `2026-11-${10 + s.version}T12:00:00Z` })).reverse(), next_before: null, incomplete_history: false })); return;
        }
        if (path.endsWith("/compare")) {
          const before = snapshots[Number(url.searchParams.get("from")) - 1], after = snapshots[Number(url.searchParams.get("to")) - 1];
          if (!before || !after) { res.writeHead(404).end(JSON.stringify({ errors: ["Version unavailable."] })); return; }
          if (state.delay) await new Promise((resolve) => setTimeout(resolve, state.delay));
          res.end(JSON.stringify({ post_id: 42, topic_id: 12, title: "Governance policy", post_url: `${prefix}/t/governance/12/1`, before, after })); return;
        }
      }
      res.writeHead(404).end("Not found");
    } catch (error) { res.writeHead(500).end(String(error)); }
  });
  await new Promise((resolve) => server.listen(port, "127.0.0.1", resolve));
  return { server, url: `http://127.0.0.1:${server.address().port}${prefix}/redline/42?from=1&to=3`, snapshots };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const { url } = await startDemo({ port: Number(process.env.REDLINE_PORT || 4317) });
  console.log(`Synthetic redline demo: ${url}\nPress Ctrl+C to stop.`);
}
