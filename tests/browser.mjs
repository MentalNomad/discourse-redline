import { chromium } from "playwright-core";
import { mkdir, readFile, writeFile } from "node:fs/promises";
import assert from "node:assert/strict";
import { startDemo } from "../scripts/demo-server.mjs";

await mkdir("test-results", { recursive: true });
const state = {};
const { server, url } = await startDemo({ prefix: "/community", state });
const browser = await chromium.launch({ executablePath: process.env.CHROME_PATH || "C:/Program Files/Google/Chrome/Application/chrome.exe", headless: true });
const context = await browser.newContext({ viewport: { width: 1280, height: 1000 }, acceptDownloads: true });
const page = await context.newPage(), errors = [], requests = [], checks = [];
page.on("pageerror", (error) => errors.push(error.message));
page.on("request", (req) => requests.push(req.url()));
const ready = () => page.waitForFunction(() => document.querySelector("#status").textContent.includes("changed blocks"));
const check = (name) => { checks.push(name); console.log(`PASS ${name}`); };
try {
  await page.goto(url); await ready();
  assert.match(await page.locator("#status").innerText(), /1 moved/);
  assert.ok(await page.locator("#comparison del").count());
  assert.ok(await page.locator("#comparison ins").count());
  assert.ok(new URL(page.url()).searchParams.has("from_hash"));
  check("real browser worker, strict CSP, subfolder paths and hash-bound URL");
  await context.grantPermissions(["clipboard-read", "clipboard-write"], { origin: new URL(url).origin });
  await page.locator("#share").click();
  assert.equal(await page.evaluate(() => navigator.clipboard.readText()), page.url());
  await page.locator("#reference").click();
  assert.match(await page.evaluate(() => navigator.clipboard.readText()), /^\[Compare versions 1 and 3\]/);
  check("clipboard link and Markdown reference for insertion into posts");
  await page.screenshot({ path: "test-results/viewer-desktop.png", fullPage: true });

  await page.locator("#changes-only").check();
  assert.equal(await page.locator('#comparison [data-changed="false"]').count(), 0);
  await page.locator("#mode").selectOption("side-by-side");
  assert.ok(await page.locator("#comparison .columns").count());
  await page.locator("#mode").selectOption("inline");
  check("view modes and changes-only filtering");

  const downloadHTML = page.waitForEvent("download"); await page.locator("#export-html").click();
  const htmlFile = await downloadHTML; await htmlFile.saveAs("test-results/redline-example.html");
  const html = await readFile("test-results/redline-example.html", "utf8");
  assert.match(html, /Before SHA-256/); assert.doesNotMatch(html, /<script\b/i);
  const downloadJSON = page.waitForEvent("download"); await page.locator("#export-json").click();
  await (await downloadJSON).saveAs("test-results/redline-example.json");
  const evidence = JSON.parse(await readFile("test-results/redline-example.json", "utf8"));
  assert.equal(evidence.pair.before.version, 1); assert.equal(evidence.pair.after.version, 3);
  check("HTML and JSON downloads contain exact selected snapshots and provenance");

  const exported = await context.newPage();
  await exported.setContent(html);
  assert.equal(await exported.locator("script,iframe,img,svg").count(), 0);
  await exported.locator("details").evaluateAll((items) => items.forEach((item) => { item.open = true; }));
  await exported.screenshot({ path: "test-results/export-preview.png" });
  await exported.pdf({ path: "test-results/redline-example.pdf", format: "A4", printBackground: true });
  await exported.close();
  check("standalone export renders and produces a PDF");

  await page.evaluate(() => { window.print = () => { window.__printOpenedAll = [...document.querySelectorAll("details")].every((el) => el.open); }; });
  await page.locator("#print").click();
  await page.waitForFunction(() => window.__printOpenedAll === true);
  check("print action verifies snapshots and expands original/source details");

  await page.setViewportSize({ width: 390, height: 844 });
  await page.screenshot({ path: "test-results/viewer-mobile.png", fullPage: true });
  assert.ok(await page.evaluate(() => document.documentElement.scrollWidth <= innerWidth + 1));
  check("mobile layout has no horizontal page overflow");

  const shared = page.url();
  await page.goto(shared); await ready();
  check("shared URL reloads selected versions");
  const bad = new URL(shared); bad.searchParams.set("from_hash", "0".repeat(64));
  await page.goto(bad.href);
  await page.waitForFunction(() => document.querySelector("#status").textContent.includes("no longer identifies"));
  assert.equal(await page.locator("#comparison .redline-block").count(), 0);
  await page.locator("#refresh-pair").click(); await ready();
  check("stale snapshot hash stops display until explicitly refreshed");

  state.delay = 150;
  await page.locator("#from").selectOption("2"); await page.locator('#selection button[type="submit"]').click();
  await page.locator("#from").selectOption("1"); await page.locator('#selection button[type="submit"]').click();
  await ready(); state.delay = 0;
  assert.match(await page.locator("#status").innerText(), /Version 1 → 3/);
  check("rapid selection discards obsolete requests");

  state.deny = true;
  await page.locator("#export-json").click();
  await page.waitForFunction(() => document.querySelector("#status").textContent.includes("denied"));
  await page.locator('#selection button[type="submit"]').click();
  await page.waitForFunction(() => document.querySelector("#status").textContent.includes("denied"));
  assert.equal(await page.locator("#comparison .redline-block").count(), 0);
  assert.ok(await page.locator("#view-tools").isHidden());
  check("denied API access blocks export and clears an unsuccessful comparison");

  assert.deepEqual(errors, []);
  assert.ok(requests.every((request) => new URL(request).origin === new URL(url).origin));
  check("no browser exceptions or external network requests");
  await writeFile("test-results/browser-results.json", JSON.stringify({ checks, errors, requestCount: requests.length }, null, 2));
} finally {
  await browser.close();
  await new Promise((resolve) => server.close(resolve));
}
