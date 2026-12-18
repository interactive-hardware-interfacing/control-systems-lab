// SPDX-License-Identifier: GPL-2.0-only
// The lab is written in American English. This catches the common British spellings creeping back in.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative } from 'node:path';

const ROOT = new URL('..', import.meta.url).pathname;
const SKIP = new Set(['node_modules', '.git', 'test-results', 'playwright-report', '_site', '.venv']);
const EXT = /\.(js|mjs|json|md|html|css|yml|yaml|py)$/;
// British form -> American form. Word starts only, so aria-labelledby (an HTML attribute) is not caught.
const WORDS = {
  tyre: 'tire', centre: 'center', metre: 'meter', colour: 'color', behaviour: 'behavior', neighbour: 'neighbor',
  grey: 'gray', labelled: 'labeled', modelled: 'modeled', travelled: 'traveled', licence: 'license', analyse: 'analyze',
  optimise: 'optimize', normalise: 'normalize', recognise: 'recognize', initialise: 'initialize', towards: 'toward', saloon: 'sedan',
};
const pattern = new RegExp(`\\b(${Object.keys(WORDS).join('|')})(?!by)`, 'i');

function* files(dir) {
  for (const name of readdirSync(dir)) {
    if (SKIP.has(name)) continue;
    const p = join(dir, name);
    if (statSync(p).isDirectory()) yield* files(p);
    else if (EXT.test(name) && !p.endsWith('spelling.test.js')) yield p;
  }
}

test('American spelling throughout', () => {
  const found = [];
  for (const p of files(ROOT)) {
    readFileSync(p, 'utf8').split('\n').forEach((line, i) => {
      const m = line.match(pattern);
      if (m) found.push(`${relative(ROOT, p)}:${i + 1}: "${m[1]}" (use "${WORDS[m[1].toLowerCase()]}")`);
    });
  }
  assert.deepEqual(found, []);
});
