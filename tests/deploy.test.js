// SPDX-License-Identifier: GPL-2.0-only
// The deploy step stamps every module URL with ?v=<version> (scripts/stamp-version.mjs).
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, cpSync, readFileSync, readdirSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { execFileSync } from 'node:child_process';

const root = new URL('..', import.meta.url).pathname;
const SITE_FILES = ['index.html', 'topics.json', 'LICENSE', 'ui', 'engine']; // as in scripts/build-site.mjs

// An unstamped copy of the site files, for testing the stamping on its own.
function copy() {
  const d = mkdtempSync(join(tmpdir(), 'dll-site-'));
  for (const f of SITE_FILES) cpSync(join(root, f), join(d, f), { recursive: true });
  return d;
}

test('the built site holds only what the page needs, already stamped', () => {
  const d = join(mkdtempSync(join(tmpdir(), 'dll-build-')), 'site');
  execFileSync(process.execPath, [join(root, 'scripts/build-site.mjs'), d, 'b1'], { encoding: 'utf8' });
  assert.deepEqual(readdirSync(d).sort(), [...SITE_FILES].sort());
  assert.ok(readFileSync(join(d, 'index.html'), 'utf8').includes('src="ui/app.js?v=b1"'));
});

const stamp = (d, v) => execFileSync(process.execPath, [join(root, 'scripts/stamp-version.mjs'), d, v], { encoding: 'utf8' });
const allFiles = d => readdirSync(d).flatMap(n => (statSync(join(d, n)).isDirectory() ? allFiles(join(d, n)) : [join(d, n)]));

test('every relative module import, the stylesheet and topics.json get the version stamp', () => {
  const d = copy();
  stamp(d, 'abc123');
  const js = allFiles(d).filter(f => f.endsWith('.js'));
  let imports = 0;
  for (const f of js) {
    const src = readFileSync(f, 'utf8');
    for (const m of src.matchAll(/\bfrom\s*['"](\.{1,2}\/[^'"]+)['"]/g)) { imports++; assert.ok(m[1].endsWith('.js?v=abc123'), `${f}: ${m[1]}`); }
  }
  assert.ok(imports > 20, `only ${imports} imports found`);
  const app = readFileSync(join(d, 'ui/app.js'), 'utf8');
  assert.ok(app.includes('import(`./tabs/${id}.js?v=abc123`)'));
  assert.ok(app.includes("fetch('topics.json?v=abc123')"));
  const html = readFileSync(join(d, 'index.html'), 'utf8');
  assert.ok(html.includes('src="ui/app.js?v=abc123"'));
  assert.ok(html.includes('href="ui/style.css?v=abc123"'));
  assert.ok(html.includes('href="https://github.com/'), 'outside links are left alone');
});

test('stamping twice does not stamp twice, and a bad version is refused', () => {
  const d = copy();
  stamp(d, 'v1');
  stamp(d, 'v1');
  assert.ok(!readFileSync(join(d, 'ui/app.js'), 'utf8').includes('?v=v1?v='));
  assert.throws(() => stamp(d, 'bad version'));
});
