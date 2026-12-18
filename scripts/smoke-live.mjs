// SPDX-License-Identifier: GPL-2.0-only
// Checks the live site after a deploy:
//
//   node scripts/smoke-live.mjs <site url> <version>
//
// 1. index.html is the new one: it loads ui/app.js?v=<version>. Pages can take a minute to switch
//    over, so this retries for up to about 5 minutes.
// 2. Every module the page can import, followed from app.js through each import and every tab in
//    topics.json, answers 200 at its stamped URL. A file left out of the upload fails here.
// 3. Files that must not be published (instructor notes with challenge answers, tests) are not there.
const [base, version] = process.argv.slice(2);
if (!base || !version) {
  console.error('usage: node scripts/smoke-live.mjs <site url> <version>');
  process.exit(2);
}
const site = base.endsWith('/') ? base : `${base}/`;
const sleep = ms => new Promise(r => setTimeout(r, ms));

async function get(url) {
  // A fresh query string on every request gets past the Pages CDN cache.
  const u = new URL(url);
  u.searchParams.set('smoke', `${Date.now()}`);
  const res = await fetch(u, { redirect: 'follow' });
  return { status: res.status, text: res.ok ? await res.text() : '' };
}

let index;
for (let attempt = 1; ; attempt++) {
  index = await get(`${site}index.html`);
  if (index.status === 200 && index.text.includes(`ui/app.js?v=${version}`)) break;
  if (attempt === 20) {
    console.error(`index.html still does not load ui/app.js?v=${version} (status ${index.status})`);
    process.exit(1);
  }
  console.log(`waiting for the new index.html (attempt ${attempt}, status ${index.status})`);
  await sleep(15_000);
}
console.log('index.html is the new deploy');

const failures = [];
const seen = new Set();
const queue = [new URL(`ui/app.js?v=${version}`, site).href, new URL(`ui/style.css?v=${version}`, site).href];

const topics = await get(`${site}topics.json?v=${version}`);
if (topics.status !== 200) failures.push(`topics.json?v=${version}: ${topics.status}`);
else for (const t of JSON.parse(topics.text).tabs) if (t.status !== 'planned') queue.push(new URL(`ui/tabs/${t.id}.js?v=${version}`, site).href);

while (queue.length) {
  const url = queue.shift();
  if (seen.has(url)) continue;
  seen.add(url);
  const r = await get(url);
  if (r.status !== 200) { failures.push(`${url}: ${r.status}`); continue; }
  if (!url.split('?')[0].endsWith('.js')) continue;
  for (const m of r.text.matchAll(/\bfrom\s*['"](\.{1,2}\/[^'"]+)['"]/g)) {
    if (!m[1].endsWith(`?v=${version}`)) failures.push(`${url}: import ${m[1]} is not stamped with this version`);
    queue.push(new URL(m[1], url).href);
  }
}
console.log(`${seen.size} files checked`);

for (const path of ['docs/instructor.md', 'tests/engine.test.js', 'package.json']) {
  const r = await get(`${site}${path}`);
  if (r.status === 200) failures.push(`${path} is published but should not be`);
}

if (failures.length) {
  console.error(failures.join('\n'));
  process.exit(1);
}
console.log('live site OK');
