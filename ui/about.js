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
  proportional: 'The motor with its coil inductance (L = 20 mH), rotor and flywheel inertia, viscous friction and a 5 ms speed-sensor filter: four states, integrated with RK4 in 0.1 ms steps. The controller runs every millisecond. The critical gain comes from the Routh\u2013Hurwitz condition on the loop\u2019s cubic characteristic polynomial.',
  pid: 'The same motor, measuring angle directly. The PID runs every millisecond as a microcontroller would: rectangle-rule integral, derivative by a filtered backward difference (filter constant N = 10), output clamped to \u00b112 V, and anti-windup by conditional integration.',
  'discrete-pid': 'The motor\u2019s speed as a first-order system (coil neglected), so the sampled loop can be compared with the exact discrete-time result. The plant is integrated in steps no longer than 0.5 ms while the controller updates only every Ts.',
  'plant-gallery': 'Motor as in tab 6. Pendulum: the standard nonlinear cart-pole equations (uniform rod, no friction), force limited to \u00b120 N. Drone: vertical motion only, thrust following its command with an 80 ms lag, quadratic air drag. Each PID runs every 2 ms.',
  poles: 'The transfer function is built from the poles (and zero) you place, scaled to a steady-state gain of 1, and its step response computed from its state-space form with RK4. Overshoot and settling are measured from that response.',
  'root-locus': 'Closed-loop poles are the roots of D(s) + K N(s), found by the Durand\u2013Kerner iteration and polished by Newton steps, for 500 gains spread evenly on a log scale. The critical gain is found by bisection on stability.',
  bode: 'L(j\u03c9) is evaluated exactly on a log grid, with the phase unwrapped; crossover frequencies are refined by bisection. The delay is exact in the Bode plot and a first-order Pad\u00e9 approximation in the step response.',
  'state-space': 'Eigenvalues are the roots of the characteristic polynomial (Faddeev\u2013LeVerrier). Gains come from Ackermann\u2019s formula on the cart-pole linearized about upright; the run is the nonlinear cart-pole, with the controller every 2 ms and the force clamped to \u00b120 N.',
  mpc: 'The cart is m v\u2032 = F \u2212 b v, discretized exactly over each 0.1 s sample. Every sample the controller solves a quadratic program over the N planned forces (interior point, Mehrotra predictor-corrector) with |F| \u2264 the limit and, if set, a soft position limit; the first force is held for the sample. The real cart is integrated with RK4 in 10 ms steps, with no noise.',
  'mpc-challenge': 'The same controller and cart. The aim point and the soft position limit are both the wall minus the safety margin. A plan is checked only at the sample instants; the run measures the cart every 10 ms.',
  cornering: 'A dynamic bicycle model (sideways and forward speed, yaw rate, a 0.15 s steering lag) with Pacejka magic-formula tyres and a friction circle, integrated with RK4 in 5 ms steps. Loads are static: no weight transfer or suspension. The driver steers with curvature feedforward plus Stanley feedback every 20 ms; traction control limits the engine force to the grip the rear tyres have spare. The run stops if the car is 4 m off the road or turned 45\u00b0 to its path.',
  lap: 'The same car and integrator. Pure pursuit and Stanley run every 20 ms on the measured position (no sensor noise); a speed controller holds the set speed. Line error is measured from the centre of the car to the nearest point of the centre line.',
  planning: 'The speed plan comes from the track\u2019s curvature by a backward sweep (braking) and a forward sweep (accelerating), over two laps so the end of the lap brakes for the start. The car follows it 0.6 s ahead with the speed controller, and the expert driver from tab 15 steers.',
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
      'Engine tests (npm test) compare the simulation with closed-form answers: RK4 against e^\u2212t and its fourth-order error, the RC and motor step responses against 1 \u2212 e^(\u2212t/\u03c4), second-order overshoot and peak time against their formulas for \u03b6 from 0.1 to 0.9, under-, critically and over-damped responses against the exact solution, the cruise car\u2019s steady speed against its force balance, the thermostat\u2019s on and off times against the first-order formula, and the track car\u2019s steady cornering against the yaw-rate gain v / (L + K v\u00b2).',
      'Reference checks in Python compare every plant, the track car included, with SciPy solving the same equations written out independently.',
      'Browser tests (Playwright) open every tab, fail on any console error, solve each challenge by clicking as a student would, drag sliders, and check the layout at phone width. They run on the source and on the exact copy that is published.',
      'All of these run on every change to the repository, and the site is only updated when they pass.',
    ],
  },
  {
    id: 'simplifications', title: 'Deliberate simplifications',
    items: [
      'Plants are low-order models: no gears or wheel slip for the cruise-control car, no coil inductance for the motor speed tab, two lumped heat stores for the room.',
      'The track car is a bicycle model: left and right wheels are lumped, there is no weight transfer between axles or sides, and the road is flat. Real cars lose a little grip to weight transfer, so their limits sit a bit below the model\u2019s.',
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
    h('p', null, 'Browser simulations for an introduction to feedback control: open and closed loops, first- and second-order systems, on-off control, and cars on a track (cornering, steering controllers, speed planning), with PID, stability analysis and model predictive control to follow. Every tab runs a physical system (a car, a circuit, a motor, a room) simulated in the page: no hardware, account or install is needed.'),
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
