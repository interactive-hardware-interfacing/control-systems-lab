// SPDX-License-Identifier: GPL-2.0-only
// Builds the folder that GitHub Pages serves:
//
//   node scripts/build-site.mjs <out dir> <version>
//
// It copies only what the page needs (tests, package files and docs/, which holds the instructor
// notes with challenge answers, stay out), then stamps every module URL with ?v=<version> (see
// stamp-version.mjs). CI runs the browser tests against this same folder before deploying, so what
// is tested is exactly what goes live.
import { cpSync, existsSync, mkdirSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';

export const SITE_FILES = ['index.html', 'topics.json', 'LICENSE', 'ui', 'engine'];

const [out, version] = process.argv.slice(2);
if (!out || !version) {
  console.error('usage: node scripts/build-site.mjs <out dir> <version>');
  process.exit(2);
}
if (existsSync(out) && readdirSync(out).length) {
  console.error(`${out} is not empty`);
  process.exit(2);
}
const root = join(dirname(fileURLToPath(import.meta.url)), '..');
mkdirSync(out, { recursive: true });
for (const f of SITE_FILES) cpSync(join(root, f), join(out, f), { recursive: true });
execFileSync(process.execPath, [join(root, 'scripts/stamp-version.mjs'), out, version], { stdio: 'inherit' });
console.log(`built ${out}: ${SITE_FILES.join(', ')}`);
