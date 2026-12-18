// SPDX-License-Identifier: GPL-2.0-only
// Tab 8: plant gallery. One PID structure, three very different plants, each needing its own tuning.
import { h, s } from '../dom.js';
import { slider, segmented, readout, linePlot, fmt } from '../components.js';
import * as S from '../../engine/scenarios.js';
import { sampleAt } from '../../engine/sim.js';
import { CARTPOLE } from '../../engine/plants.js';
import { cleanState } from '../state.js';

const PLANTS = ['motor', 'pendulum', 'drone'];
const RANGES = {
  motor: { kp: [0, 30, 0.5, 'V per rad'], ki: [0, 100, 1, 'V per rad\u00b7s'], kd: [0, 1, 0.01, 'V\u00b7s per rad'] },
  pendulum: { kp: [0, 200, 1, 'N per rad'], ki: [0, 100, 1, 'N per rad\u00b7s'], kd: [0, 20, 0.1, 'N\u00b7s per rad'] },
  drone: { kp: [0, 30, 0.5, 'N per m'], ki: [0, 10, 0.1, 'N per m\u00b7s'], kd: [0, 20, 0.1, 'N\u00b7s per m'] },
};
const GOALS = {
  motor: '90\u00b0 step: at most 10% overshoot, settled (2%) within 0.35 s, and within 0.3\u00b0 at the end despite the load.',
  pendulum: 'Starting 8\u00b0 from upright: never past 45\u00b0, and within 1\u00b0 of upright from 2 s on.',
  drone: 'Climb from 1 m to 5 m: at most 10% overshoot, within 5% of 5 m by 3 s after the command, never touching the ground.',
};
const DEFAULT_GAINS = { motor: { kp: 4, ki: 0, kd: 0 }, pendulum: { kp: 30, ki: 0, kd: 0 }, drone: { kp: 4, ki: 0, kd: 0 } };

const cache = new Map();
function run(id, g) {
  const key = JSON.stringify([id, g]);
  if (!cache.has(key)) {
    if (cache.size > 30) cache.clear();
    const sim = S.galleryRun(id, { Kp: g.kp, Ki: g.ki, Kd: g.kd });
    cache.set(key, { sim, goal: S.galleryGoal(id, sim) });
  }
  return cache.get(key);
}

// A small picture of the plant at time t: the pole on its cart, the drone at its height, or the motor's pointer.
function picture(id, sim, t) {
  const W = 260, H = 200;
  const at = arr => sampleAt(sim.t, arr, t);
  if (id === 'pendulum') {
    const th = (at(sim.out) * Math.PI) / 180, x = at(sim.cart);
    const cx = W / 2 + Math.max(-110, Math.min(110, x * 60)), cy = 160, L = 100;
    return s('svg', { class: 'anim', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Pole at ${fmt(at(sim.out))} degrees, cart at ${fmt(x)} m` },
      s('line', { x1: 0, x2: W, y1: cy + 14, y2: cy + 14, stroke: 'var(--muted)' }),
      s('rect', { x: cx - 24, y: cy - 6, width: 48, height: 18, rx: 3, fill: 'var(--s1)' }),
      s('line', { x1: cx, y1: cy, x2: cx + L * Math.sin(th), y2: cy - L * Math.cos(th), stroke: 'var(--s2)', 'stroke-width': 6, 'stroke-linecap': 'round' }),
      s('text', { x: 6, y: 16 }, `cart ${fmt(x)} m`));
  }
  if (id === 'drone') {
    const z = at(sim.out), y = 180 - Math.max(0, Math.min(8, z)) * 20;
    return s('svg', { class: 'anim', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Drone at ${fmt(z)} m` },
      s('line', { x1: 0, x2: W, y1: 180, y2: 180, stroke: 'var(--muted)' }),
      s('line', { x1: 40, x2: W - 10, y1: 80, y2: 80, stroke: 'var(--s3)', 'stroke-dasharray': '4 3' }), s('text', { x: W - 12, y: 74, 'text-anchor': 'end' }, '5 m'),
      s('rect', { x: W / 2 - 22, y: y - 6, width: 44, height: 8, rx: 3, fill: 'var(--s1)' }),
      s('line', { x1: W / 2 - 30, x2: W / 2 - 14, y1: y - 9, y2: y - 9, stroke: 'var(--ink)', 'stroke-width': 2 }),
      s('line', { x1: W / 2 + 14, x2: W / 2 + 30, y1: y - 9, y2: y - 9, stroke: 'var(--ink)', 'stroke-width': 2 }),
      s('text', { x: 6, y: 16 }, `${fmt(z)} m`));
  }
  const a = (at(sim.out) * Math.PI) / 180;
  return s('svg', { class: 'anim', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Motor shaft at ${fmt(at(sim.out))} degrees` },
    s('circle', { cx: W / 2, cy: 105, r: 70, fill: 'none', stroke: 'var(--line)', 'stroke-width': 2 }),
    s('line', { x1: W / 2, y1: 105, x2: W / 2, y2: 35, stroke: 'var(--s3)', 'stroke-dasharray': '4 3' }),
    s('line', { x1: W / 2, y1: 105, x2: W / 2 + 66 * Math.sin(a), y2: 105 - 66 * Math.cos(a), stroke: 'var(--s1)', 'stroke-width': 5, 'stroke-linecap': 'round' }),
    s('text', { x: 6, y: 16 }, `${fmt(at(sim.out))}\u00b0`));
}

export default {
  limits: { plant: PLANTS, t: [0, 6] },
  // gains are kept per plant, each within that plant's slider ranges
  sanitize: st => ({
    ...st,
    gains: Object.fromEntries(PLANTS.map(p => [p, cleanState(DEFAULT_GAINS[p], st.gains[p], Object.fromEntries(Object.entries(RANGES[p]).map(([k, r]) => [k, [r[0], r[1]]])))])),
  }),

  defaults: () => ({ plant: 'motor', gains: JSON.parse(JSON.stringify(DEFAULT_GAINS)), t: 1 }),

  render(root, st, api) {
    const id = PLANTS.includes(st.plant) ? st.plant : 'motor';
    const g = { ...DEFAULT_GAINS[id], ...(st.gains[id] || {}) };
    const { sim, goal } = run(id, g);
    const G = S.GALLERY[id], R = RANGES[id];
    const setGain = (k, v) => api.set({ gains: { ...st.gains, [id]: { ...g, [k]: v } } });
    const fin = v => Number.isFinite(v);
    const t = Math.min(G.tEnd, Math.max(0, st.t));
    const outs = sim.out.filter(fin);
    const yRange = id === 'motor' ? [Math.min(0, ...outs), Math.max(120, ...outs)] : id === 'pendulum' ? [-Math.min(60, Math.max(12, ...outs.map(Math.abs))), Math.min(60, Math.max(12, ...outs.map(Math.abs)))] : [0, Math.max(7, Math.min(12, ...outs))];
    const status = PLANTS.map(p => {
      const gp = { ...DEFAULT_GAINS[p], ...(st.gains[p] || {}) };
      return [S.GALLERY[p].name, run(p, gp).goal.pass ? '\u2713 meets its goal' : 'not yet'];
    });
    root.append(
      h('div', { class: 'controls' }, h('span', null, 'Plant'),
        segmented(PLANTS.map(p => [p, S.GALLERY[p].name]), id, v => api.set({ plant: v }), 'pg-plant')),
      h('div', { class: 'row' },
        h('div', { class: 'panel grow' },
          h('h2', null, `PID on the ${G.name.toLowerCase()}`),
          h('div', { class: 'sliders' },
            slider({ label: 'Kp', unit: R.kp[3], value: g.kp, min: R.kp[0], max: R.kp[1], step: R.kp[2], key: `pg-kp-${id}`, onChange: v => setGain('kp', v) }),
            slider({ label: 'Ki', unit: R.ki[3], value: g.ki, min: R.ki[0], max: R.ki[1], step: R.ki[2], key: `pg-ki-${id}`, onChange: v => setGain('ki', v) }),
            slider({ label: 'Kd', unit: R.kd[3], value: g.kd, min: R.kd[0], max: R.kd[1], step: R.kd[2], key: `pg-kd-${id}`, onChange: v => setGain('kd', v) })),
          h('p', { class: 'hint' }, `Goal: ${GOALS[id]}`),
          h('p', { class: goal.pass ? 'ok' : 'err' }, `${goal.pass ? 'Meets the goal' : 'Not yet'}: ${goal.note}.`),
          id === 'pendulum' ? h('p', { class: 'hint' }, `The controller only sees the pole's angle, so nothing stops the cart drifting away; state feedback (tab 12) can hold both. Force limit \u00b1${CARTPOLE.Fmax} N.`) : null,
          id === 'drone' ? h('p', { class: 'hint' }, 'The controller adds to the hover thrust m g. Thrust can only push up, and at most 2.2 times the weight.') : null),
        h('div', { class: 'panel' },
          h('h2', null, 'Now'),
          picture(id, sim, t),
          slider({ label: 'Time', unit: 's', value: t, min: 0, max: G.tEnd, step: 0.01, key: 'pg-t', onChange: v => api.set({ t: v }) }))),
      h('div', { class: 'panel' },
        h('h2', null, 'Response'),
        linePlot([
          { pts: sim.t.map((tt, i) => [tt, sim.ref[i]]), color: 'var(--muted)', dash: '6 4', label: 'target' },
          { pts: sim.t.map((tt, i) => [tt, sim.out[i]]).filter(p => fin(p[1])), color: 'var(--s1)', label: G.name.toLowerCase() },
        ], { id: 'pg-y', x: [0, G.tEnd], y: yRange, height: 260, xLabel: 'time (s)', yLabel: G.unit, vlines: [{ x: t, color: 'var(--muted)' }], aria: `${G.name} against time` }),
        linePlot([{ pts: sim.t.map((tt, i) => [tt, sim.u[i]]).filter(p => fin(p[1])), color: 'var(--s2)', label: id === 'motor' ? 'voltage (V)' : id === 'pendulum' ? 'force on the cart (N)' : 'thrust (N)', width: 1.4 }], {
          id: 'pg-u', x: [0, G.tEnd], y: [Math.min(sim.limit[0], 0) * 1.1, sim.limit[1] * 1.1], height: 170, xLabel: 'time (s)', hlines: sim.limit.map(v => ({ y: v, color: 'var(--bad)' })), aria: 'Controller output against time',
        })),
      h('div', { class: 'panel' }, h('h2', null, 'All three'), readout(status),
        h('p', { class: 'hint' }, 'The gains are kept for each plant. Try copying good motor gains to the pendulum and the drone: their units and their physics are different, so the numbers do not carry over.')));
  },

  check(st) {
    const done = PLANTS.filter(p => run(p, { ...DEFAULT_GAINS[p], ...(st.gains[p] || {}) }).goal.pass);
    if (done.length === 3) return { pass: true, msg: 'All three tuned. The motor needed all three terms, the pendulum mostly P and D (it falls without them), the drone D above all (with no damping of its own it bounces).' };
    return { pass: false, msg: `${done.length} of 3 meet their goals${done.length ? `: ${done.map(p => S.GALLERY[p].name).join(', ')}` : ''}.` };
  },

  csv(st) {
    const id = PLANTS.includes(st.plant) ? st.plant : 'motor';
    const { sim } = run(id, { ...DEFAULT_GAINS[id], ...(st.gains[id] || {}) });
    return `t_s,target,output,controller_output\n${sim.t.map((t, i) => [t.toFixed(4), sim.ref[i], sim.out[i], sim.u[i]].join(',')).join('\n')}\n`;
  },
};
