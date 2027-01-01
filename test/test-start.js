/* The start of the page: the loading cover must not swallow a tap once the
   menu is there, and the pictures are made while the last scripts still load.
   Runs the page's own inline scripts with a stand-in page. run: node test/test-start.js */
"use strict";
const fs = require("fs");
const path = require("path");
const vm = require("vm");
const ROOT = path.join(__dirname, "..");

let passed = 0, failed = 0;
const ok = (c, n) => { if (c) { passed++; console.log("  PASS " + n); } else { failed++; console.log("  FAIL " + n); } };

const html = fs.readFileSync(path.join(ROOT, "public", "index.html"), "utf8");
const tags = [];
html.replace(/<script(?: src="([^"]+)")?>([\s\S]*?)<\/script>/g, (all, src, code) => { tags.push(src ? { src } : { code }); return all; });
const at = (name) => tags.findIndex((t) => t.src && t.src.indexOf(name) >= 0);

/* ---- the loading cover ---- */
{
  const removed = [], later = [], heard = {};
  const splash = { style: {}, parentNode: { removeChild: (el) => removed.push(el) } };
  const box = {
    window: { addEventListener: (n, f) => { heard[n] = f; } },
    document: { getElementById: (id) => (id === "splash" ? splash : null) },
    setTimeout: (f) => later.push(f),
    requestAnimationFrame() {},
  };
  tags.filter((t) => t.code).forEach((t) => vm.runInNewContext(t.code, box));
  ok(typeof heard["rtl:booted"] === "function", "the page waits for the game to boot");
  ok(splash.style.pointerEvents !== "none", "before that, the cover still takes every tap");
  heard["rtl:booted"]();
  ok(splash.style.pointerEvents === "none", "from that moment a tap goes through the fading cover to the menu");
  ok(splash.style.opacity === "0" && removed.length === 0, "the cover still fades as before");
  later.forEach((f) => f());
  ok(removed[0] === splash, "and is taken away at the end");
}

/* ---- the pictures ---- */
{
  const i = tags.findIndex((t) => t.code && /RTL\.art\.bake\(\)/.test(t.code));
  ok(i > at("03b_art.js") && i < at("03c_arenas.js"), "the pictures are made as soon as their own script is there");

  /* the early call changes nothing but the moment: boot's own call finds the work done */
  let made = 0;
  const frames = [], later = [];
  const g = new Proxy({}, { get: (o, k) => (k === "createImageData" ? (w, h) => ({ data: new Uint8ClampedArray(w * h * 4) }) : k in o ? o[k] : () => {}), set: (o, k, v) => { o[k] = v; return true; } });
  const box = { document: { createElement: () => { made++; return { width: 0, height: 0, getContext: () => g }; } }, console,
    requestAnimationFrame: (f) => frames.push(f), setTimeout: (f) => later.push(f) };
  box.window = box;
  vm.createContext(box);
  tags.slice(0, i < 0 ? at("03b_art.js") + 1 : i + 1).forEach((t) => vm.runInContext(t.src ? fs.readFileSync(path.join(ROOT, "public", t.src), "utf8") : t.code, box));
  ok(made === 0, "not before the loading cover has been painted");
  frames.forEach((f) => f());
  ok(made === 0, "and not inside that first frame");
  later.forEach((f) => f());
  const first = made;
  ok(first > 0, "they are made with only the first four scripts loaded (" + first + " canvases)");
  vm.runInContext("RTL.spr.bake(); RTL.art.bake();", box);
  ok(made === first, "boot does not make them a second time");
}

console.log("==============================\nPASSED: " + passed + "  FAILED: " + failed);
process.exit(failed ? 1 : 0);
