import { build } from "esbuild";
import { mkdir, readFile, writeFile, copyFile } from "node:fs/promises";
import { STYLES } from "../client/src/render.js";

await mkdir("public", { recursive: true });
// An IIFE wrapper permits top-level await while keeping the script compatible
// with same-origin classic-script CSP and Discourse's public plugin assets.
const source = await readFile("client/src/app.js", "utf8");
const imports = source.split("\n").filter((line) => line.startsWith("import ")).join("\n");
const body = source.split("\n").filter((line) => !line.startsWith("import ")).join("\n");
await build({ stdin: { contents: `${imports}\n(async()=>{${body}\n})().catch(console.error);`, resolveDir: "client/src", sourcefile: "app.js" }, outfile: "public/redline-app.js", bundle: true, format: "iife", target: "es2022", legalComments: "eof" });
await build({ entryPoints: ["client/src/worker.js"], outfile: "public/redline-worker.js", bundle: true, format: "iife", target: "es2022", legalComments: "eof" });
await writeFile("public/redline.css", STYLES);
await mkdir("app/views/discourse_redline/comparisons", { recursive: true });
let shell = await readFile("client/shell.html", "utf8");
for (const name of ["API_BASE", "ASSET_BASE", "TITLE", "POST_URL"]) shell = shell.replaceAll(`@${name}@`, `<%= @${name.toLowerCase()} %>`);
await writeFile("app/views/discourse_redline/comparisons/show.html.erb", shell);
await copyFile("node_modules/diff/LICENSE", "public/jsdiff-LICENSE.txt");
await copyFile("node_modules/parse5/LICENSE", "public/parse5-LICENSE.txt");
await copyFile("node_modules/entities/LICENSE", "public/entities-LICENSE.txt");
console.log("Built viewer, worker, CSS and Rails view.");
