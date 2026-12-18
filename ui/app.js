// SPDX-License-Identifier: GPL-2.0-only
// Tab shell: sidebar, routing, URL-hash state, challenge checks and exports.
import { h, clear, download, morphChildren } from './dom.js';
import { renderAbout } from './about.js';
import { LAB } from './lab.js';
import { cleanState } from './state.js';

const REPO = LAB.repo;

const $ = id => document.getElementById(id);
const PASS_KEY = `${LAB.id}:passed`;

let topics = null;
let current = null; // { meta, mod, state }
const modCache = new Map();

function loadPassed() {
  try { return new Set(JSON.parse(localStorage.getItem(PASS_KEY) || '[]')); } catch { return new Set(); }
}
function savePassed(set) {
  try { localStorage.setItem(PASS_KEY, JSON.stringify([...set])); } catch { /* storage may be blocked */ }
}
const passed = loadPassed();

function toast(msg) {
  const t = $('toast');
  t.textContent = msg;
  t.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => t.classList.remove('show'), 1800);
}

// ---------- URL hash: #/<tab>?s=<json> ----------
function parseHash() {
  const m = location.hash.match(/^#\/([\w-]+)(?:\?s=(.*))?$/);
  if (!m) return { id: null, state: null };
  let state = null;
  if (m[2]) { try { state = JSON.parse(decodeURIComponent(m[2])); } catch { state = null; } }
  return { id: m[1], state };
}

function writeHash() {
  if (!current) return;
  const hash = `#/${current.meta.id}?s=${encodeURIComponent(JSON.stringify(current.state))}`;
  if (location.hash !== hash) history.replaceState(null, '', hash);
}

// ---------- Sidebar ----------
function buildSidebar() {
  const nav = clear($('sidebar'));
  for (const unit of topics.units) {
    nav.appendChild(h('h3', null, unit.title));
    for (const t of topics.tabs.filter(x => x.unit === unit.id)) {
      nav.appendChild(h('a', {
        href: `#/${t.id}`,
        class: t.status === 'planned' ? 'planned' : null,
        'data-tab': t.id,
      },
      h('span', { class: 'num' }, String(t.num)),
      h('span', null, t.title),
      t.status === 'planned' ? h('span', { class: 'soon' }, t.phase === 'stretch' ? 'later' : 'soon') : null,
      passed.has(t.id) ? h('span', { class: 'done', 'aria-label': 'challenge passed', title: 'Challenge passed in this browser' }, '✓') : null));
    }
  }
}

// Mark the tab on screen. A planned tab has no `current`, so open() passes its id.
function markSidebar(id = current?.meta.id) {
  for (const a of document.querySelectorAll('.sidebar a')) {
    if (a.dataset.tab === id) a.setAttribute('aria-current', 'page'); else a.removeAttribute('aria-current');
  }
}

// ---------- Rendering ----------
// A shared or bookmarked link carries the tab's settings. Old links (made before a tab changed),
// hand-edited and made-up ones can hold values the tab does not expect, so they are checked against
// the tab's own limits (see state.js), and a tab that still fails to draw is reset.
function mergeState(mod, base, state) {
  const out = cleanState(base, state, mod.limits);
  return mod.sanitize ? mod.sanitize(out, base) : out;
}

function render() {
  try {
    draw();
  } catch (e) {
    console.error(e);
    current.state = current.mod.defaults();
    current.givenPass = false;
    try {
      draw();
      toast('These settings did not work on this tab, so it was reset');
    } catch (e2) {
      console.error(e2);
      clear($('tabBody')).appendChild(h('p', { class: 'err' }, 'This tab failed to load. Please use the Report menu to tell us.'));
    }
  }
}

function draw() {
  const { meta, mod, state } = current;
  // Keep focus and caret across re-renders (elements carry data-key).
  const active = document.activeElement;
  const key = active?.dataset?.key;
  const sel = active && 'selectionStart' in active ? [active.selectionStart, active.selectionEnd] : null;

  // Draw the tab into a detached container, then copy it onto the page in place (see dom.js), so
  // a slider keeps its drag, and an input its focus and caret, across redraws.
  const body = $('tabBody');
  const fresh = document.createElement('section');
  mod.render(fresh, state, api);
  morphChildren(body, fresh);

  if (key) {
    const el = body.querySelector(`[data-key="${CSS.escape(key)}"]`);
    if (el) {
      el.focus({ preventScroll: true });
      if (sel && 'setSelectionRange' in el) { try { el.setSelectionRange(sel[0], sel[1]); } catch { /* not a text input */ } }
    }
  }
  runCheck();
  writeHash();
}

// A challenge counts only when it goes from not passed to passed on this page. A link that opens
// with the answer already in it (shared by someone else, or edited by hand) shows that, but does not
// tick the sidebar until the student resets and solves it. Ticks live in this browser's storage and
// can be edited there too: they are a self-check for students, not proof for grading.
function checkOf(cur) {
  try { return !!(cur.mod.check && cur.mod.check(cur.state).pass); } catch { return false; }
}

function runCheck() {
  const { meta, mod, state } = current;
  const res = mod.check ? mod.check(state) : { pass: false, msg: '' };
  if (!res.pass) current.givenPass = false; // once it stops passing, a new pass is the student's own
  const given = res.pass && current.givenPass && !passed.has(meta.id);
  const ok = res.pass && !given;
  const box = $('challenge');
  box.classList.toggle('pass', ok);
  const badge = $('challengeBadge');
  badge.textContent = ok ? 'Passed' : given ? 'Solved in link' : 'Not yet';
  badge.classList.toggle('pass', ok);
  $('challengeMsg').textContent = given
    ? 'This link opened with the challenge already solved, so it does not count here. Press Reset and solve it yourself.'
    : res.msg || '';
  if (ok && !passed.has(meta.id)) {
    passed.add(meta.id);
    savePassed(passed);
    buildSidebar();
    markSidebar();
    toast('Challenge passed');
  }
}

const api = {
  set(patch) {
    const next = typeof patch === 'function' ? patch(current.state) : { ...current.state, ...patch };
    current.state = next;
    render();
  },
  get state() { return current.state; },
  toast,
  go(id, state) { location.hash = `#/${id}${state ? `?s=${encodeURIComponent(JSON.stringify(state))}` : ''}`; },
};

async function loadModule(id) {
  if (!modCache.has(id)) modCache.set(id, (await import(`./tabs/${id}.js`)).default);
  return modCache.get(id);
}

// Buttons that only make sense on a tab (not on the About page).
function showTabTools(on) {
  $('exportJson').hidden = !on;
  $('resetTab').hidden = !on;
  if (!on) $('exportCsv').hidden = true;
  if (on) $('aboutBtn').removeAttribute('aria-current'); else $('aboutBtn').setAttribute('aria-current', 'page');
}

let opening = 0; // the latest open(): an older one still loading its module must not draw over it

function openAbout() {
  opening++; // a tab still loading must not draw over the About page
  current = null;
  showTabTools(false);
  $('tabKicker').textContent = 'About';
  $('tabTitle').textContent = `About the ${LAB.name}`;
  $('tabSummary').textContent = '';
  document.title = `About · ${LAB.name}`;
  $('challenge').hidden = true;
  $('theory').hidden = true;
  clear($('tabBody')).appendChild(renderAbout(topics, id => { location.hash = `#/${id}`; }));
  if (location.hash !== '#/about') history.replaceState(null, '', '#/about');
  markSidebar();
  $('sidebar').classList.remove('open');
  $('menuBtn').setAttribute('aria-expanded', 'false');
  window.scrollTo(0, 0);
}

async function open(id, state) {
  const mine = ++opening;
  showTabTools(true);
  const meta = topics.tabs.find(t => t.id === id) || topics.tabs[0];
  $('tabKicker').textContent = `${topics.units.find(u => u.id === meta.unit).title} · Tab ${meta.num}`;
  $('tabTitle').textContent = meta.title;
  $('tabSummary').textContent = meta.summary;
  document.title = `${meta.title} · ${LAB.name}`;

  if (meta.status !== 'planned') {
    $('challenge').hidden = false;
    $('theory').hidden = false;
    $('challengeText').textContent = meta.challenge || '';
    $('theoryBody').innerHTML = meta.theory || '';
    const mod = await loadModule(meta.id);
    if (mine !== opening) return;
    const base = mod.defaults();
    current = { meta, mod, state: state ? mergeState(mod, base, state) : base };
    current.givenPass = checkOf(current);
    $('exportCsv').hidden = !mod.csv;
    render();
  } else {
    current = null;
    $('challenge').hidden = true;
    $('theory').hidden = true;
    $('exportCsv').hidden = true;
    clear($('tabBody')).appendChild(h('div', { class: 'planned-note' },
      h('p', null, `This tab is planned for ${meta.phase === 'stretch' ? 'a later build phase' : `build phase ${meta.phase}`}.`),
      h('p', null, 'The other tabs in the list are ready now.')));
    history.replaceState(null, '', `#/${meta.id}`);
  }
  markSidebar(meta.id);
  $('sidebar').classList.remove('open');
  $('menuBtn').setAttribute('aria-expanded', 'false');
}

function onHash() {
  const { id, state } = parseHash();
  if (id === 'about') { openAbout(); return; }
  const target = id && topics.tabs.some(t => t.id === id) ? id : topics.tabs[0].id;
  if (current && current.meta.id === target && !state) return;
  if (current && current.meta.id === target && JSON.stringify(state) === JSON.stringify(current.state)) return;
  open(target, state);
}

// ---------- Light / dark theme ----------
// The page follows the system setting until the reader picks one; the pick is remembered in this browser.
const THEME_KEY = `${LAB.id}:theme`;
const darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
const currentTheme = () => document.documentElement.dataset.theme || (darkQuery.matches ? 'dark' : 'light');

function showThemeButton() {
  const dark = currentTheme() === 'dark';
  const btn = $('themeToggle');
  btn.textContent = dark ? '\u2600 Light' : '\u263E Dark';
  btn.setAttribute('aria-label', dark ? 'Switch to light mode' : 'Switch to dark mode');
  btn.title = btn.getAttribute('aria-label');
}

function wireTheme() {
  $('themeToggle').addEventListener('click', () => {
    const next = currentTheme() === 'dark' ? 'light' : 'dark';
    document.documentElement.dataset.theme = next;
    try { localStorage.setItem(THEME_KEY, next); } catch { /* storage may be blocked: the choice lasts until reload */ }
    showThemeButton();
  });
  darkQuery.addEventListener('change', showThemeButton);
  showThemeButton();
}

// ---------- Report menu ----------
// Each choice opens one of the issue forms in .github/ISSUE_TEMPLATE, with the tab and this page's
// link filled in through GitHub's URL prefill (field ids `tab` and `page_link`).
const REPORTS = [
  ['1-typo.yml', 'Typo or unclear wording'],
  ['2-bug.yml', 'Something is broken'],
  ['3-wrong-result.yml', 'A result looks wrong'],
  ['4-challenge.yml', 'A challenge won\u2019t pass'],
  ['5-idea.yml', 'Idea for the lab'],
];
const MAX_LINK = 6000; // GitHub refuses very long URLs; past this, the setup is left out of the link

export function reportUrl(template, tabName, pageLink) {
  const q = new URLSearchParams({ template, tab: tabName });
  if (pageLink) q.set('page_link', pageLink);
  return `${REPO}/issues/new?${q.toString()}`;
}

function currentReportFields() {
  const tabName = current ? `${current.meta.num}. ${current.meta.title}` : 'About page';
  let link = location.href;
  if (encodeURIComponent(link).length > MAX_LINK) link = `${location.origin}${location.pathname}${location.hash.split('?')[0]} (setup too long for this link: press Copy link in the lab and paste it here)`;
  return { tabName, link };
}

function wireReport() {
  const btn = $('reportBtn'), menu = $('reportMenu');
  const close = () => { menu.hidden = true; btn.setAttribute('aria-expanded', 'false'); };
  const openMenu = () => {
    const { tabName, link } = currentReportFields();
    clear(menu);
    for (const [file, label] of REPORTS) {
      menu.appendChild(h('a', { role: 'menuitem', href: reportUrl(file, tabName, link), target: '_blank', rel: 'noopener', onclick: close }, label));
    }
    menu.appendChild(h('a', { role: 'menuitem', class: 'report-all', href: `${REPO}/issues/new/choose`, target: '_blank', rel: 'noopener', onclick: close }, 'All report types on GitHub'));
    menu.hidden = false;
    btn.setAttribute('aria-expanded', 'true');
    menu.querySelector('a').focus();
  };
  btn.addEventListener('click', () => (menu.hidden ? openMenu() : close()));
  document.addEventListener('click', e => { if (!menu.hidden && !e.target.closest('.report-wrap')) close(); });
  menu.addEventListener('keydown', e => {
    const items = [...menu.querySelectorAll('a')];
    const i = items.indexOf(document.activeElement);
    if (e.key === 'Escape') { close(); btn.focus(); }
    else if (e.key === 'ArrowDown') { e.preventDefault(); items[(i + 1) % items.length].focus(); }
    else if (e.key === 'ArrowUp') { e.preventDefault(); items[(i - 1 + items.length) % items.length].focus(); }
  });
}

// ---------- Top bar actions ----------
function wireActions() {
  $('copyLink').addEventListener('click', async () => {
    try { await navigator.clipboard.writeText(location.href); toast('Link copied'); }
    catch { toast('Copy the address bar to share this setup'); }
  });
  $('exportJson').addEventListener('click', () => {
    if (!current) return;
    const payload = { lab: LAB.id, tab: current.meta.id, exported: new Date().toISOString(), state: current.state, challengePassed: passed.has(current.meta.id) };
    download(`${current.meta.id}-state.json`, JSON.stringify(payload, null, 2), 'application/json');
  });
  $('exportCsv').addEventListener('click', () => {
    if (current?.mod.csv) download(`${current.meta.id}.csv`, current.mod.csv(current.state), 'text/csv');
  });
  $('resetTab').addEventListener('click', () => {
    if (!current) return;
    current.state = current.mod.defaults();
    current.givenPass = false;
    render();
    toast('Tab reset');
  });
  $('menuBtn').addEventListener('click', () => {
    const open = $('sidebar').classList.toggle('open');
    $('menuBtn').setAttribute('aria-expanded', String(open));
  });
}

async function boot() {
  try {
    topics = await (await fetch('topics.json')).json();
  } catch (e) {
    clear($('tabBody')).appendChild(h('p', { class: 'err' }, 'Could not load topics.json. Serve this folder over HTTP (see README) rather than opening the file directly.'));
    return;
  }
  $('sourceBtn').href = REPO;
  buildSidebar();
  wireTheme();
  wireReport();
  wireActions();
  window.addEventListener('hashchange', onHash);
  onHash();
}

boot();
