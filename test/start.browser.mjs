/* In a real browser: the very first tap on PLAY MATCH, made in the same frame
   the button appears, must open the next screen.

   Not part of npm test (it needs a browser; see fit.browser.mjs for the install):
     node test/start.browser.mjs
   It serves public/ itself on a free port and closes it at the end. About 10 seconds. */
import http from "node:http";
import fs from "node:fs";
import path from "node:path";
import { createRequire } from "node:module";
import { fileURLToPath } from "node:url";

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");
const { chromium } = createRequire(path.join(ROOT, ".tmp", "x.js"))("playwright");
const TYPES = { ".html": "text/html", ".js": "text/javascript" };
const server = http.createServer((q, s) => {
  const p = path.join(ROOT, "public", path.normalize(decodeURIComponent(q.url.split("?")[0])).replace(/\/$/, "/index.html"));
  fs.readFile(p, (e, d) => { s.writeHead(e ? 404 : 200, { "content-type": TYPES[path.extname(p)] || "text/plain" }); s.end(e ? "" : d); });
});
await new Promise((r) => server.listen(0, "127.0.0.1", r));
const browser = await chromium.launch();
let failed = 0;
for (const [name, width, height] of [["360x740", 360, 740], ["740x360 sideways", 740, 360], ["320x568", 320, 568]]) {
  const ctx = await browser.newContext({ viewport: { width, height }, isMobile: true, hasTouch: true, deviceScaleFactor: 2 });
  const page = await ctx.newPage();
  const errors = [];
  page.on("pageerror", (e) => errors.push(e.message));
  await page.addInitScript(() => {
    /* what lies under the finger the moment the button can be seen */
    const look = () => {
      const Q = typeof RTL === "undefined" || !RTL.main ? null : RTL.main.QA;
      const h = Q && (Q.hits || []).find((x) => x.id === "playMatch");
      if (!h) { requestAnimationFrame(look); return; }
      const up = Q.layout.artCss * Q.layout.u, x = (h.x + h.w / 2) * up, y = (h.y + h.h / 2) * up;
      const el = document.elementFromPoint(x, y);
      const o = { bubbles: true, clientX: x, clientY: y, pointerType: "touch", pointerId: 1 };
      const cover = !!document.getElementById("splash");
      el.dispatchEvent(new PointerEvent("pointerdown", o));
      el.dispatchEvent(new PointerEvent("pointerup", o));
      window.__first = { under: el.id || el.tagName, cover, screen: Q.ui.screen };
    };
    requestAnimationFrame(look);
  });
  await page.goto("http://127.0.0.1:" + server.address().port + "/");
  await page.waitForFunction(() => window.__first, null, { timeout: 10000 });
  const r = await page.evaluate(() => window.__first);
  await page.waitForTimeout(500);
  const gone = await page.evaluate(() => !document.getElementById("splash"));
  const good = r.cover && r.screen === "arena" && gone && !errors.length;
  if (!good) failed++;
  console.log("  " + (good ? "PASS " : "FAIL ") + name + ": first tap landed on " + r.under + ", screen " + r.screen + (errors.length ? " ERRORS " + errors.join("; ") : ""));
  await ctx.close();
}
await browser.close();
server.close();
process.exit(failed ? 1 : 0);
