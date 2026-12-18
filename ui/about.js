// SPDX-License-Identifier: GPL-2.0-only
// The About page: what each tab shows, how it is simulated, how the numbers are checked,
// what is simplified, and where the source is.
import { h } from './dom.js';
import { LAB } from './lab.js';

const REPO = LAB.repo;

// How each tab computes what it shows. Kept next to the code it describes: update both together.
const HOW = {
  'open-closed': 'The car is m v\u2032 = F \u2212 drag \u2212 rolling resistance \u2212 m g sin\u03b8, with aerodynamic drag \u00bd\u03c1CdA v\u00b2 and an engine that delivers a commanded force through a 0.5 s lag. It is integrated with RK4 in 10 ms steps; the controller reads the (optionally noisy) speed every 0.1 s and holds its command in between. Both cars drive the same road.',
  'first-order': 'Each system is integrated with RK4 at 1/6000 of the plot\u2019s length per step. The motor model neglects the coil\u2019s inductance and uses fixed viscous friction b = 10\u207b\u2075 N\u00b7m\u00b7s. The 63.2% time is found where the simulated curve crosses that level. The mystery box is a first-order system with one of 64 gain and time-constant pairs, picked at random.',
  'second-order': 'Integrated with RK4, with the step size kept well inside RK4\u2019s stability limit for the fastest pole. Overshoot, rise, peak and settling times are measured from the simulated curve, not from the formulas, which are shown beside them for comparison.',
  'on-off': 'Two heat stores (room and radiator) integrated with RK4 in 1 s steps over four hours. The thermostat reads the sensor every 10 s; with noise on, each reading gets Gaussian noise (seeded, so the same settings always give the same run). Figures exclude the first hour, while the room warms up.',
};

const GENERAL = [
  {
    id: 'conventions', title: 'Conventions used throughout',
    items: [
      'SI units inside the simulation; plots use everyday units where they read better (km/h, rpm, hours).',
      'Plot colours are the Okabe\u2013Ito palette, chosen to stay distinct with the common forms of colour blindness; lines also differ by dash pattern.',
      'Parameters are round, illustrative numbers, not those of any particular car, motor or building.',
      'Every setting is kept in the page\u2019s link, so a copied link reopens exactly that setup. A \u2713 in the sidebar marks a challenge passed in this browser. Ticks are kept only in this browser\u2019s storage, and a link that already holds the answer does not earn one. They are a self-check, not proof of work: anyone can edit their own browser storage.',
    ],
  },
  {
    id: 'checks', title: 'How the numbers are checked',
    items: [
      'Engine tests (npm test) compare the simulation with closed-form answers: RK4 against e^\u2212t and its fourth-order error, the RC and motor step responses against 1 \u2212 e^(\u2212t/\u03c4), second-order overshoot and peak time against their formulas for \u03b6 from 0.1 to 0.9, under-, critically and over-damped responses against the exact solution, the cruise car\u2019s steady speed against its force balance, and the thermostat\u2019s on and off times against the first-order formula.',
      'Reference checks in Python compare step responses of every plant with SciPy\u2019s solver, computed independently from the same physical parameters.',
      'Browser tests (Playwright) open every tab, fail on any console error, solve each challenge by clicking as a student would, drag sliders, and check the layout at phone width. They run on the source and on the exact copy that is published.',
      'All of these run on every change to the repository, and the site is only updated when they pass.',
    ],
  },
  {
    id: 'simplifications', title: 'Deliberate simplifications',
    items: [
      'Plants are low-order models: no gears or wheel slip for the car, no coil inductance for the motor speed tab, two lumped heat stores for the room.',
      'Sensor noise is white and Gaussian; real sensors also have offset, drift and quantization.',
      'Controllers are ideal apart from their sample time: no computation delay or quantized output.',
      'Hardware stays out of this lab: everything is simulated in the page.',
    ],
  },
];

export function renderAbout(topics, go) {
  const page = h('article', { class: 'about-page' });
  const ready = topics.tabs.filter(t => t.status === 'ready');
  const tabLink = (t, text) => h('a', { href: `#/${t.id}`, class: 'link', onclick: e => { e.preventDefault(); go(t.id); } }, text);
  page.append(
    h('p', null, 'Browser simulations for an introduction to feedback control: open and closed loops, first- and second-order systems and on-off control, with PID, stability analysis and model predictive control to follow. Every tab runs a physical system (a car, a circuit, a motor, a room) simulated in the page: no hardware, account or install is needed.'),
    h('p', null, 'Each tab has its controls, a live circuit or plot, a challenge that checks itself, and theory notes. Every setup can be shared as a link.'));

  const nav = h('nav', { class: 'about-nav', 'aria-label': 'On this page' });
  for (const unit of topics.units) {
    const ts = ready.filter(t => t.unit === unit.id);
    if (!ts.length) continue;
    nav.append(h('div', { class: 'about-nav-group' }, h('span', { class: 'about-nav-label' }, unit.title), ts.map(t => h('a', { href: `#about-${t.id}`, onclick: e => { e.preventDefault(); document.getElementById(`about-${t.id}`)?.scrollIntoView(); } }, `${t.num}. ${t.title}`))));
  }
  nav.append(h('div', { class: 'about-nav-group' }, h('span', { class: 'about-nav-label' }, 'Also'),
    [...GENERAL, { id: 'source', title: 'Source and licence' }].map(sec => h('a', { href: `#about-${sec.id}`, onclick: e => { e.preventDefault(); document.getElementById(`about-${sec.id}`)?.scrollIntoView(); } }, sec.title))));
  page.append(nav);

  for (const unit of topics.units) {
    for (const t of ready.filter(x => x.unit === unit.id)) {
      page.append(
        h('h2', { id: `about-${t.id}` }, h('span', null, h('span', { class: 'about-group' }, unit.title.replace(/^[A-Z]\. /, '')), `${t.num}. ${t.title}`), tabLink(t, 'Open tab →')),
        h('h3', null, 'What it shows'), h('p', null, t.summary),
        ...(HOW[t.id] ? [h('h3', null, 'How it is simulated'), h('p', null, HOW[t.id])] : []),
        ...(t.challenge ? [h('h3', null, 'Challenge'), h('p', null, t.challenge)] : []));
    }
  }
  for (const sec of GENERAL) page.append(h('h2', { id: `about-${sec.id}` }, sec.title), h('ul', null, sec.items.map(x => h('li', null, x))));
  page.append(
    h('h2', { id: 'about-source' }, 'Source and licence'),
    h('p', null, 'Plain HTML and JavaScript modules with no build step and no libraries or fonts fetched from elsewhere, licensed GPL-2.0, at ',
      h('a', { href: REPO, class: 'link', target: '_blank', rel: 'noopener' }, REPO.replace('https://', '')), '.'),
    h('p', null, 'Something wrong or unclear? Press Report at the top and choose what kind of problem it is (a typo, something broken, a result that looks wrong, a challenge that will not pass, or an idea). The GitHub form opens with the tab and this page\u2019s link filled in, so the exact setup can be reproduced. You can also ', h('a', { href: `${REPO}/issues`, class: 'link', target: '_blank', rel: 'noopener' }, 'browse the open issues'), '.'));
  return page;
}

export { HOW };
