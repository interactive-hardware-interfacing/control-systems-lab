// SPDX-License-Identifier: GPL-2.0-only
// Cache-busting for the deployed site. Run on the copy that goes to GitHub Pages, never on the source:
//
//   node scripts/stamp-version.mjs _site <version>
//
// GitHub Pages lets browsers cache every file for a few minutes. Right after a deploy, a browser can
// then mix a cached old module with a fresh new one, and a tab breaks until the cache expires. This
// adds ?v=<version> to every relative module import, the dynamic tab import, the stylesheet and
// script in index.html and the topics.json fetch, so each deploy is a fresh set of URLs that only
// ever load each other. The source needs no build step and keeps working as it is.
//
// It fails (exit 1) if any relative .js import, or one of the known asset references, is left
// without the stamp, so a new import style cannot slip through unnoticed.
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs';
import { join, extname } from 'node:path';

const [dir, version] = process.argv.slice(2);
if (!dir || !version || !/^[\w.-]+$/.test(version)) {
  console.error('usage: node scripts/stamp-version.mjs <site dir> <version: letters, digits, . _ ->');
  process.exit(2);
}
const q = `?v=${version}`;

const files = [];
(function walk(d) {
  for (const name of readdirSync(d)) {
    const p = join(d, name);
    if (statSync(p).isDirectory()) walk(p); else files.push(p);
  }
})(dir);

// Rules: [what it matches, how to stamp it]. Each matches a relative path that ends in .js / .css / .json.
const RULES = {
  '.js': [
    // static imports and re-exports:  from './x.js'
    [/(\bfrom\s*)(['"])(\.{1,2}\/[^'"?]+\.js)\2/g, (_, a, qt, p) => `${a}${qt}${p}${q}${qt}`],
    // dynamic imports:  import('./x.js')  or  import(`./tabs/${id}.js`)
    [/(\bimport\(\s*)([`'"])(\.{1,2}\/[^`'"?]+\.js)\2/g, (_, a, qt, p) => `${a}${qt}${p}${q}${qt}`],
    // the topics file
    [/(\bfetch\(\s*)(['"])(topics\.json)\2/g, (_, a, qt, p) => `${a}${qt}${p}${q}${qt}`],
  ],
  '.html': [
    [/(\s(?:src|href)=")((?!https?:|data:|#|\/\/)[^"?]+\.(?:js|css))"/g, (_, a, p) => `${a}${p}${q}"`],
  ],
};

// What must not be left unstamped afterwards.
const LEFTOVER = {
  '.js': [/\bfrom\s*['"]\.{1,2}\/[^'"?]+\.js['"]/, /\bimport\(\s*[`'"]\.{1,2}\/[^`'"?]+\.js[`'"]/, /\bfetch\(\s*['"]topics\.json['"]/],
  '.html': [/\s(?:src|href)="(?!https?:|data:|#|\/\/)[^"?]+\.(?:js|css)"/],
};

let changed = 0, stamps = 0;
const problems = [];
for (const f of files) {
  const ext = extname(f);
  if (!RULES[ext]) continue;
  const before = readFileSync(f, 'utf8');
  let after = before;
  for (const [re, fn] of RULES[ext]) after = after.replace(re, (...m) => { stamps++; return fn(...m); });
  for (const re of LEFTOVER[ext]) {
    const m = after.match(re);
    if (m) problems.push(`${f}: not stamped: ${m[0].trim()}`);
  }
  if (after !== before) { writeFileSync(f, after); changed++; }
}
if (problems.length) {
  console.error(problems.join('\n'));
  process.exit(1);
}
console.log(`stamped ${stamps} references in ${changed} files with ${q}`);
