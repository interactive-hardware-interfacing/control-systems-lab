// SPDX-License-Identifier: GPL-2.0-only
// Tab 7: discrete-time PID. The same PI speed loop, sampled ever more slowly: it rings, then goes unstable.
import { h } from '../dom.js';
import { slider, toggle, readout, linePlot, fmt } from '../components.js';
import * as S from '../../engine/scenarios.js';
import { stepInfo } from '../../engine/metrics.js';

const GOAL = { Kp: 0.2, Ki: 3, os: 10, minTs: 18 };
const TEND = 1;

const cache = new Map();
function run(Kp, Ki, Ts) {
  const key = JSON.stringify([Kp, Ki, Ts]);
  if (!cache.has(key)) {
    if (cache.size > 40) cache.clear();
    const sim = S.sampledRun({ Kp, Ki, Ts, tEnd: TEND });
    const fin = sim.y.at(-1);
    const ok = sim.y.every(v => Number.isFinite(v) && Math.abs(v) < 1e4) && Math.abs(fin - 100) < 2;
    const info = stepInfo(sim.t, sim.y, { y0: 0, yf: 100 });
    cache.set(key, { sim, ok, info });
  }
  return cache.get(key);
}

export default {
  limits: { kp: [0, 1], ki: [0, 20], ts: [1, 100] },

  defaults: () => ({ kp: 0.2, ki: 3, ts: 5, cont: true }),

  render(root, st, api) {
    const Ts = st.ts / 1000;
    const r = run(st.kp, st.ki, Ts);
    const ref = st.cont ? run(st.kp, st.ki, 1e-4) : null;
    const { sim } = r;
    const fin = v => Number.isFinite(v);
    const { tau, K } = S.SPEED1;
    const pOnly = S.sampledPole(K, tau, st.kp, Ts);
    const samples = sim.uChanges.length > 400 ? [] : sim.uChanges.map(([t]) => [t, sim.yMeas[Math.min(sim.t.length - 1, sim.t.findIndex(tt => tt >= t - 1e-12))]]);
    // the voltage as the hold actually outputs it: a staircase between controller ticks
    const stairs = [];
    sim.uChanges.forEach(([t, u], i) => { const next = sim.uChanges[i + 1]?.[0] ?? TEND; stairs.push([t, u], [next, u]); });
    // when every sample changes u, uChanges has one entry per tick; keep the plot light
    const stairsShown = stairs.length > 4000 ? sim.t.map((t, i) => [t, sim.u[i]]) : stairs;
    const yHi = Math.min(400, Math.max(130, ...sim.y.filter(fin))), yLo = Math.max(-200, Math.min(0, ...sim.y.filter(fin)));
    const uAbs = Math.min(100, Math.max(12, ...sim.u.map(Math.abs).filter(fin)));
    root.append(
      h('div', { class: 'row' },
        h('div', { class: 'panel grow' },
          h('h2', null, 'Sampled PI controller'),
          h('div', { class: 'sliders' },
            slider({ label: 'Sample time Ts', unit: 'ms', value: st.ts, min: 1, max: 100, step: 1, key: 'dp-ts', onChange: v => api.set({ ts: v }) }),
            slider({ label: 'Kp', unit: 'V per rad/s', value: st.kp, min: 0, max: 1, step: 0.01, key: 'dp-kp', onChange: v => api.set({ kp: v }) }),
            slider({ label: 'Ki', unit: 'V per rad', value: st.ki, min: 0, max: 20, step: 0.1, key: 'dp-ki', onChange: v => api.set({ ki: v }) })),
          h('div', { class: 'toggles', style: { marginTop: '10px' } },
            toggle(' Show the same controller run continuously (Ts \u2192 0)', st.cont, v => api.set({ cont: v }), 'dp-cont')),
          h('p', { class: 'hint' }, `The motor's speed (coil neglected): a first-order system with gain ${fmt(K)} rad/s per volt and time constant ${fmt(tau * 1000)} ms. The controller reads the speed once every Ts and holds its voltage until the next reading.`)),
        h('div', { class: 'panel' },
          h('h2', null, 'Numbers'),
          readout([
            ['Samples per time constant', fmt(tau / Ts)],
            ['Hold delay, on average', `Ts / 2 = ${fmt(Ts * 500)} ms`],
            ['Overshoot', r.ok ? `${fmt(r.info.overshoot)}%` : '\u2014'],
            ['P alone would go unstable above', `Kp = ${fmt(pOnly.criticalGain)}`],
          ]),
          r.ok ? null : h('p', { class: 'err' }, 'Unstable at this sample time.'))),
      h('div', { class: 'panel' },
        h('h2', null, 'Speed'),
        linePlot([
          ...(ref ? [{ pts: ref.sim.t.map((t, i) => [t, ref.sim.y[i]]), color: 'var(--s3)', dash: '6 4', label: 'continuous' }] : []),
          { pts: sim.t.map((t, i) => [t, sim.y[i]]).filter(p => fin(p[1])), color: 'var(--s1)', label: 'sampled every Ts' },
          { pts: samples, color: 'var(--s1)', dotsOnly: true, dots: true, r: 2.5 },
        ], { id: 'dp-w', x: [0, TEND], y: [yLo, yHi], height: 270, xLabel: 'time (s)', yLabel: 'rad/s', hlines: [{ y: 100, label: 'setpoint' }], aria: 'Speed against time' }),
        h('p', { class: 'hint' }, samples.length ? 'Dots: the moments the controller reads the speed. Between them it is blind.' : 'At this sample time the readings are too close together to mark.')),
      h('div', { class: 'panel' },
        h('h2', null, 'Voltage (zero-order hold)'),
        linePlot([{ pts: stairsShown.filter(p => fin(p[1])), color: 'var(--s2)', label: 'held voltage', width: 1.4 }], {
          id: 'dp-u', x: [0, TEND], y: [-uAbs, uAbs], height: 190, xLabel: 'time (s)', yLabel: 'V', aria: 'Held voltage against time',
        }),
        h('p', { class: 'hint' }, 'A slow controller reacts to old news: it keeps pushing for a whole sample after the speed has already passed the setpoint.')));
  },

  check(st) {
    if (st.kp !== GOAL.Kp || st.ki !== GOAL.Ki) return { pass: false, msg: `Set Kp = ${GOAL.Kp} and Ki = ${GOAL.Ki}, then find the longest sample time.` };
    const r = run(st.kp, st.ki, st.ts / 1000);
    if (!r.ok) return { pass: false, msg: `Unstable at ${st.ts} ms. Sample faster.` };
    if (r.info.overshoot > GOAL.os) return { pass: false, msg: `${fmt(r.info.overshoot)}% overshoot at ${st.ts} ms: more than ${GOAL.os}%.` };
    if (st.ts < GOAL.minTs) return { pass: false, msg: `${st.ts} ms is fine (${fmt(r.info.overshoot)}% overshoot). How slow can it go?` };
    return { pass: true, msg: `${st.ts} ms, ${fmt(r.info.overshoot)}% overshoot: about ${fmt(S.SPEED1.tau / (st.ts / 1000))} samples per time constant. A little slower and the overshoot climbs fast; by 40 ms the loop is unstable.` };
  },

  csv(st) {
    const { sim } = run(st.kp, st.ki, st.ts / 1000);
    return 't_s,speed_rad_s,voltage_V\n' + sim.t.map((t, i) => [t.toFixed(5), sim.y[i], sim.u[i]].join(',')).join('\n') + '\n';
  },
};
