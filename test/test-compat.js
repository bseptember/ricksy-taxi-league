/* Old-TV compatibility lint. The owner's TV runs Chrome 63 (2017), which
   stops parsing a whole script at the first `?.`, `??` or `catch {`, and
   drops any CSS declaration that uses clamp(), min()/max(), aspect-ratio,
   inset or (in a flex box) gap. This scans what actually ships.

   Usage: node test/test-compat.js            (the working tree)
          node test/test-compat.js <dir>      (another copy, e.g. an old checkout) */
"use strict";
const fs = require("fs");
const path = require("path");
const ROOT = process.argv[2] ? path.resolve(process.argv[2]) : path.join(__dirname, "..");

let passed = 0, failed = 0;
const ok = (c, n) => { if (c) { passed++; console.log("  PASS " + n); } else { failed++; console.log("  FAIL " + n); } };

/* comments and string/template contents never reach the parser as syntax */
function stripJs(src) {
  let out = "", i = 0;
  const n = src.length;
  while (i < n) {
    const c = src[i], d = src[i + 1];
    if (c === "/" && d === "*") { const e = src.indexOf("*/", i + 2); i = e < 0 ? n : e + 2; out += " "; continue; }
    if (c === "/" && d === "/") { const e = src.indexOf("\n", i); i = e < 0 ? n : e; continue; }
    if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < n && src[j] !== c) { if (src[j] === "\\") j++; j++; }
      out += c + c; i = j + 1; continue;
    }
    out += c; i++;
  }
  return out;
}

const JS_RULES = [
  [/\?\.(?!\d)/, "optional chaining ?."],
  [/\?\?/, "nullish coalescing ??"],
  [/\bcatch\s*\{/, "catch without a binding"],
  [/\.flat(Map)?\s*\(/, "Array.flat / flatMap"],
  [/Object\.fromEntries/, "Object.fromEntries"],
  [/\bglobalThis\b/, "globalThis"],
  [/\.replaceAll\s*\(/, "String.replaceAll"],
  [/\.matchAll\s*\(/, "String.matchAll"],
  [/\.at\s*\(\s*-?\d/, "Array.at"],
  [/\b\d+_\d+/, "numeric separator"],
  [/\bOffscreenCanvas\b/, "OffscreenCanvas"],
  [/\bResizeObserver\b/, "ResizeObserver"],
  [/\bBigInt\b|\b\d+n\b/, "BigInt"],
  [/\bfor\s+await\b/, "for await"],
  [/Promise\.(allSettled|any)\b/, "Promise.allSettled / any"],
  [/\bimport\s*\(|^\s*(import|export)\s/m, "module syntax (the game has no build step)"],
  [/(\|\||&&|\?\?)=/, "logical assignment"],
  [/^\s*(static\s+)?#?[A-Za-z_$][\w$]*\s*=\s*[^=>].*;\s*$/m, null],   // placeholder, see class check below
];

function lintJs(name, src) {
  const code = stripJs(src);
  const bad = [];
  for (const [re, what] of JS_RULES) {
    if (!what) continue;
    const mt = re.exec(code);
    if (mt) bad.push(what + " near `" + code.slice(Math.max(0, mt.index - 20), mt.index + 20).replace(/\s+/g, " ") + "`");
  }
  if (/\bclass\s+[A-Za-z_$]/.test(code)) bad.push("class syntax (keep to functions: class fields are easy to slip in)");
  return bad;
}

const CSS_RULES = [
  [/\bclamp\s*\(/, "clamp()"],
  [/[\s:,(](min|max)\s*\(/, "min() / max()"],
  [/aspect-ratio\s*:/, "aspect-ratio"],
  [/(^|[;{\s])inset\s*:/, "inset"],
  [/(^|[;{\s])(row-|column-)?gap\s*:/, "gap"],
  [/:focus-visible/, ":focus-visible"],
  [/var\(\s*--[\w-]+\s*\)[^;]*\)/, null],
];
function lintCss(css) {
  const bad = [];
  const body = css.replace(/\/\*[\s\S]*?\*\//g, " ");
  for (const [re, what] of CSS_RULES) { if (what && re.test(body)) bad.push(what); }
  /* env() only as a second declaration after a plain fallback for the same property */
  const blocks = body.split("}");
  for (const blk of blocks) {
    const decls = (blk.split("{")[1] || "").split(";").map((s) => s.trim()).filter(Boolean);
    const plain = {};
    for (const dcl of decls) {
      const k = dcl.split(":")[0].trim(), v = dcl.slice(dcl.indexOf(":") + 1);
      if (/^--/.test(k) && /env\s*\(/.test(v)) bad.push("env() hidden in custom property " + k + " (old browsers then drop every calc() that uses it)");
      else if (/env\s*\(/.test(v)) { if (!plain[k]) bad.push("env() for `" + k + "` without a plain fallback declared first"); }
      else plain[k] = true;
    }
  }
  return bad;
}

/* ---- scripts that ship ---- */
const dirs = ["js_parts", path.join("public", "js_parts")];
for (const dir of dirs) {
  const full = path.join(ROOT, dir);
  if (!fs.existsSync(full)) continue;
  for (const f of fs.readdirSync(full).filter((x) => /\.js$/.test(x)).sort()) {
    const bad = lintJs(f, fs.readFileSync(path.join(full, f), "utf8"));
    ok(bad.length === 0, dir + "/" + f + " parses on Chrome 63" + (bad.length ? " -> " + bad.join("; ") : ""));
  }
}

/* ---- the page ---- */
const html = fs.readFileSync(path.join(ROOT, "public", "index.html"), "utf8");
const css = (html.match(/<style[^>]*>([\s\S]*?)<\/style>/g) || []).join("\n").replace(/<\/?style[^>]*>/g, "");
const cssBad = lintCss(css);
ok(cssBad.length === 0, "index.html CSS has plain fallbacks only" + (cssBad.length ? " -> " + cssBad.join("; ") : ""));
const inline = (html.match(/<script>([\s\S]*?)<\/script>/g) || []).join("\n").replace(/<\/?script>/g, "");
const inBad = lintJs("inline", inline);
ok(inBad.length === 0, "index.html inline script parses on Chrome 63" + (inBad.length ? " -> " + inBad.join("; ") : ""));
ok(!/https?:\/\/[^"' )]+\.(js|css|woff2?)/.test(html.replace(/<meta[^>]*>/g, "")), "no scripts, styles or fonts from other hosts");
ok(/<a id="rtl-home" href="https:\/\/imidlalo\.co\.za\/"/.test(html), "the link back to iMidlalo is intact");
ok(/<button id="rtl-fs"/.test(html), "the phone full-screen button is intact");
ok(!/[\u{1F300}-\u{1FAFF}\u{2600}-\u{27BF}]/u.test(html), "no emoji used as art or icons");

/* ---- the shipped copy matches the source ---- */
{
  const a = path.join(ROOT, "js_parts"), b = path.join(ROOT, "public", "js_parts");
  const diff = fs.readdirSync(a).filter((f) => /\.js$/.test(f)).filter((f) =>
    !fs.existsSync(path.join(b, f)) || fs.readFileSync(path.join(a, f), "utf8") !== fs.readFileSync(path.join(b, f), "utf8"));
  ok(diff.length === 0, "public/js_parts is in step with js_parts" + (diff.length ? " -> " + diff.join(", ") : ""));
  const tags = (html.match(/js_parts\/[\w]+\.js/g) || []).map((t) => t.replace("js_parts/", ""));
  const want = fs.readdirSync(a).filter((f) => /\.js$/.test(f)).sort();
  ok(JSON.stringify(tags) === JSON.stringify(want), "index.html loads every module once, in numeric order");
}

console.log("\n==============================");
console.log(`PASSED: ${passed}  FAILED: ${failed}`);
if (failed) process.exit(1);
