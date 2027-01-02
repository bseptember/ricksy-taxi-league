// House rule (1 January 2027): never a coloured thick line down the left side of
// a box: a notice, message, card, tip, quote, error or selected row. Not as a
// border, not as an inner shadow, not as a thin strip, not drawn on a canvas.
// Use a plain tinted box, a thin even border all round, or a small icon.
// Reads this game's own style and code files:  node --test test/no-side-stripe.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..');
const READ = ['js_parts', 'public'];
// what may stay: [file, a piece of the finding, why it is no stripe on a box]
const ALLOW = [];

// a size in px; one that cannot be read (var, calc) counts as thick
const px = (v) => {
  const m = /^(-?[\d.]+)(px|r?em|v\w+|%)?$/.exec(v = String(v).trim());
  if (m) return parseFloat(m[1]) * (!m[2] || m[2] === 'px' ? 1 : /em/.test(m[2]) ? 16 : 10);
  if (v === 'thin') return 1;
  return /^calc\(-|\* *-/.test(v) ? -9 : 9;
};
// cut at a sign, but not inside brackets
const cut = (s, sign) => {
  const out = ['']; let deep = 0;
  for (const c of s) { if (c === '(') deep++; if (c === ')') deep--; if (!deep && sign.test(c)) out.push(''); else out[out.length - 1] += c; }
  return out.map((x) => x.trim()).filter(Boolean);
};
const clear = (v) => /^(0(px)?|none|hidden|transparent|inherit|initial|unset|rgba\([^)]*, *0?\.?0\))$/.test(v);
const sides = (v) => { const p = cut(v.replace(/!important/, ''), /\s/); return { top: p[0], right: p[1] || p[0], left: p[3] || p[1] || p[0] }; };

// one declaration: is it a stripe?
function stripe(prop, value) {
  const p = prop.replace(/[A-Z]/g, (c) => '-' + c.toLowerCase()).replace(/-(inline-)?start(?=-|$)/, '-left'), v = value.replace(/!important/, '').trim();
  if (p === 'border-left') {
    const parts = cut(v, /\s/);
    if (parts.some(clear)) return false;
    return px(parts.find((x) => /^([\d.]|calc|thin|thick|medium)/.test(x)) || 'medium') >= 2;
  }
  if (p === 'border-left-width') return px(v) >= 2;
  if (p === 'border-left-color') return !clear(v);
  if (p === 'border-width') { const s = sides(v); return px(s.left) >= 2 && px(s.left) > px(s.right); }
  if (p === 'border-style' || p === 'border-color') { const s = sides(v); return !clear(s.left) && clear(s.right) && clear(s.top); }
  if (p === 'box-shadow') return cut(v, /,/).some((one) => {
    const [x, y, blur = '0'] = cut(one, /\s/).filter((t) => /^(-?[\d.]|calc)/.test(t)), inner = /\binset\b/.test(one);
    return x && y && px(y) === 0 && (inner ? px(x) : -px(x)) >= 2 && px(blur) <= Math.abs(px(x));
  });
  if (/^background(-image)?$/.test(p)) return cut(v, /,/).some((one) => {
    const g = /^linear-gradient\((.*)\)/.exec(one), a = g ? cut(g[1], /,/) : [];
    const end = a.length > 2 && /^(90deg|to right)$/.test(a[0]) && /\s([\d.]+(px|r?em))$/.exec(a[1]);
    return !!end && px(end[1]) >= 2 && px(end[1]) <= 20 && !clear(a[1].slice(0, end.index).split(' ')[0]);
  });
  return false;
}
// a strip laid along the left edge: left 0, from top to bottom, 2 to 20 px wide
function strip(list) {
  const has = (k, ok) => list.some(([p, v]) => p === k && ok(v)), edge = (v) => Math.abs(px(v)) <= 6 && !/calc|var/.test(v);
  const thin = (v) => { const m = /^calc\(var\([\w-]+\) *\* *([\d.]+)\)$/.exec(v); return m ? m[1] <= 4 : !/calc|var|%|v[wh]/.test(v) && px(v) >= 2 && px(v) <= 20; };
  return has('left', edge) && has('width', thin) && has('top', edge) && (has('bottom', edge) || has('height', (v) => v === '100%'));
}
const pairs = (s) => cut(s, /;/).map((d) => /^([\w-]+)\s*:\s*([\s\S]+)$/.exec(d)).filter(Boolean).map((m) => [m[1], m[2].trim()]);
function rule(name, list) {
  const out = list.filter(([p, v]) => stripe(p, v)).map(([p, v]) => `${name} { ${p}: ${v} }`);
  if (strip(list)) out.push(`${name} { a strip along the left edge, ${list.filter(([p]) => p === 'width').map(([, v]) => v).join(' / ')} wide }`);
  return out;
}
function inStyle(css) {
  const out = [], blocks = /([^{};]*)\{([^{}]*)\}/g, text = css.replace(/\/\*[\s\S]*?\*\//g, ' ');
  for (let m; (m = blocks.exec(text));) out.push(...rule(m[1].trim().replace(/\s+/g, ' '), pairs(m[2])));
  return out;
}
// a thin filled rectangle at the left edge of a box that was just drawn
function inCanvas(code) {
  const out = [], calls = [], name = /\b(fillRect|fill|rect|roundRect|slab|box|panel|plate)\(/g, near = (s) => s.replace(/ *[+-] *[\d.]+$/, '');
  for (let m; (m = name.exec(code));) {
    let i = name.lastIndex, deep = 1;
    while (i < code.length && deep && i - m.index < 400) { if (code[i] === '(') deep++; if (code[i] === ')') deep--; i++; }
    calls.push({ at: m.index, text: code.slice(m.index, i), a: cut(code.slice(name.lastIndex, i - 1), /,/) });
  }
  calls.forEach((b, j) => calls.slice(Math.max(0, j - 5), j).forEach(({ at, a }) => [0, 1].forEach((k) => {
    const w = b.a[k + 2];
    if (b.at - at > 500 || a.length < k + 4 || b.a.length < k + 4 || !/^[\d.]+$/.test(w) || w < 2 || w > 12 || /^[\d.]+$/.test(a[k + 2])) return;
    if ([k, k + 1, k + 3].every((n) => near(a[n]) === near(b.a[n])) && /[a-z]/i.test(a[k])) out.push('drawn: ' + b.text);
  })));
  return Array.from(new Set(out));
}
function inCode(code) {
  const out = inCanvas(code), take = (re, say) => { for (let m; (m = re.exec(code));) { const f = say(m); if (f) out.push(f); } };
  take(/\bborder-[ls]-(2|4|8|\[[^\]]+\])(?![\w-])/g, (m) => 'class ' + m[0]);
  // css inside a string, a style object, element.style.x = ..., setProperty('x', ...)
  take(/\b(border-?(?:[Ll]eft|[Ii]nline-?[Ss]tart|[Ss]tart)?(?:-?[Ww]idth|-?[Cc]olor)?|box-?[Ss]hadow)["']?\s*[:=,]\s*["'`]?([^;"'`{}\n]+)/g, (m) => {
    const v = /^[\d.]+\s*,/.test(m[2]) ? m[2].split(',')[0] : m[2].trim().replace(/,$/, '');
    return stripe(m[1], v) && `in code { ${m[1]}: ${v} }`;
  });
  take(/\{([^{}]*\bleft\b[^{}]*)\}|["'`]([^"'`]*\bleft *:[^"'`]*)["'`]/g, (m) => {
    const list = m[1] ? cut(m[1], /[,;]/).join(';').replace(/["'`]/g, '') : m[2];
    return strip(pairs(list)) && `in code { a strip along the left edge: ${list.trim().replace(/\s+/g, ' ').slice(0, 120)} }`;
  });
  return out;
}
function look(file, text) {
  if (/\.css$/.test(file)) return inStyle(text).concat(inCode(text).filter((f) => /^class /.test(f)));
  if (!/\.html$/.test(file)) return inCode(text);
  const css = (text.match(/<style[^>]*>[\s\S]*?<\/style>/g) || []).join('\n').replace(/<\/?style[^>]*>/g, '');
  return inStyle(css).concat(inCode(text.replace(/<style[^>]*>[\s\S]*?<\/style>/g, '')));
}
const files = (p) => (fs.statSync(path.join(ROOT, p)).isDirectory()
  ? fs.readdirSync(path.join(ROOT, p)).flatMap((n) => (/^(node_modules|dist|vendor|tests?|__tests__|\..*)$/.test(n) ? [] : files(p + '/' + n)))
  : /\.(css|html|m?js|tsx?|jsx)$/.test(p) ? [p] : []);

test('no coloured stripe down the left side of a box', () => {
  const all = READ.flatMap(files), found = [];
  assert.ok(all.length > 0, 'nothing to read: has the folder moved?');
  for (const f of all) for (const what of look(f, fs.readFileSync(path.join(ROOT, f), 'utf8'))) {
    if (!ALLOW.some(([file, piece]) => file === f && what.includes(piece))) found.push(f + ': ' + what);
  }
  assert.deepEqual(found, [], 'a stripe on the left side of a box:\n' + found.join('\n'));
});

test('the check knows a stripe when it sees one', () => {
  const bad = [
    ['a.css', '.t{border-left:4px solid gold}'], ['a.css', '.t{border-inline-start:.2rem solid var(--gold)}'], ['a.css', '.t{border-left-width:3px}'],
    ['a.css', '.t{box-shadow:4px 4px 0 #000,inset 4px 0 0 gold}'], ['a.css', '.t{box-shadow:inset calc(var(--u) * 2) 0 0 var(--gold)}'], ['a.css', '.t{box-shadow:-4px 0 0 gold}'],
    ['a.css', '.t{border-width:1px 1px 1px 5px}'], ['a.css', '.t{border:3px solid;border-color:transparent transparent transparent red}'], ['a.css', '.t{background:linear-gradient(90deg,gold 4px,#111 4px)}'],
    ['a.css', '@media (min-width:1px){.t:before{content:"";position:absolute;left:0;top:0;bottom:0;width:.5rem}}'], ['a.html', '<style>.t{border-left:5px solid red}</style>'], ['a.html', '<p style="border-left:5px solid red">'],
    ['a.tsx', '<div className="p-2 border-l-4 border-red-500">'], ['a.js', 'el.style.borderLeft = "4px solid gold"'], ['a.tsx', 'const s = { borderLeftWidth: 4, borderColor: c }'], ['a.js', 'el.style.boxShadow = "inset 4px 0 0 gold"'],
    ['a.js', 'x.style.cssText = "position:absolute;left:0;top:0;bottom:0;width:4px;background:red"'], ['a.js', 'fill(ctx, x, y + 2, w, h, ink); fill(ctx, x, y + 2, 3, h, team);'], ['a.js', 'g.fillRect(b.x, b.y, b.w, b.h); g.fillStyle = c; g.fillRect(b.x, b.y, 4, b.h);'],
  ];
  const good = [
    ['a.css', '.t{border:2px solid gold;border-left:0}'], ['a.css', '.t{border-left:1px solid #333}'], ['a.css', '.t{box-shadow:inset 0 0 0 4px gold,inset 0 2px 0 #fff}'], ['a.css', '.t{border-width:2px}'],
    ['a.css', '.t i{position:absolute;left:0;top:0;bottom:0;width:100%}'], ['a.css', '.t{background:linear-gradient(90deg,#111,#222)}'], ['a.js', 'fill(ctx, x, y, w, h, ink); fill(ctx, x, y, w, 1, steel);'], ['a.tsx', 'const s = { borderWidth: 2, left: 0 }'],
  ];
  for (const [f, text] of bad) assert.ok(look(f, text).length, 'missed: ' + text);
  for (const [f, text] of good) assert.deepEqual(look(f, text), [], 'wrongly called a stripe: ' + text);
});
