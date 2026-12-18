// SPDX-License-Identifier: GPL-2.0-only
// Tab 14: the MPC challenge. Park a cart rolling at 2 m/s against a wall 2 m away, under a 6 N force
// limit, without touching the wall: the horizon must see far enough to brake in time.
import { h } from '../dom.js';
import { slider, readout, linePlot, fmt } from '../components.js';
import { parkRun, parkMetrics, stoppingFrom, PARK, CART } from '../../engine/mpc.js';
import { trackView, mpcPlots, mpcCsv, memo, note, planAt } from '../mpc-ui.js';

const Ts = 0.1;
const run = memo(({ N, R, margin }) => parkRun({ N, R, margin, Ts }));
const runOf = st => run({ N: st.N, R: st.R, margin: st.margin / 100 });
const STOP = stoppingFrom(PARK.v0, { m: CART.m, b: CART.b, F: PARK.Fmax });

export default {
  limits: { N: [2, 30, 'int'], R: [1e-4, 1], margin: [0, 5], t: [0, PARK.tEnd] },

  defaults: () => ({ N: 4, R: 0.01, margin: 0, t: 0.3 }),

  render(root, st, api) {
    const r = runOf(st);
    const m = parkMetrics(r);
    const t = Math.min(PARK.tEnd, Math.max(0, st.t));
    const aim = PARK.wall - st.margin / 100;
    const plan = planAt(r, t);
    const sees = Math.max(...plan.pos) >= aim - 1e-6 || plan.slack > 0;
    root.append(
      h('div', { class: 'row' },
        h('div', { class: 'panel' },
          h('h2', null, 'Controller'),
          h('div', { class: 'sliders' },
            slider({ label: 'Horizon N', unit: `steps of ${Ts} s`, value: st.N, min: 2, max: 30, step: 1, key: 'mc-n', onChange: v => api.set({ N: v }) }),
            slider({ label: 'Effort weight R', unit: 'per N\u00b2', value: st.R, min: 1e-4, max: 1, step: 1e-4, log: true, key: 'mc-r', onChange: v => api.set({ R: v }) }),
            slider({ label: 'Safety margin', unit: 'cm', value: st.margin, min: 0, max: 5, step: 0.1, key: 'mc-margin', onChange: v => api.set({ margin: v }) })),
          note(`The controller aims for, and may not plan past, a point the safety margin short of the wall. Its model is exact here: ${CART.m} kg, ${CART.b} N per m/s of rolling resistance, at most ${PARK.Fmax} N either way.`)),
        h('div', { class: 'panel grow' },
          h('h2', null, 'Result'),
          readout([
            ['Horizon', `${st.N} \u00d7 ${Ts} s = ${fmt(st.N * Ts)} s`],
            [`Full-force stop from ${PARK.v0} m/s`, `${fmt(STOP.T)} s over ${fmt(STOP.d * 100)} cm`],
            ['Closest to the wall', m.past > 0 ? `${fmt(m.past * 1000)} mm past it` : `${fmt(-m.past * 1000)} mm short`],
            ['Parked (within 2 cm, stopped)', m.parked === null ? 'not by 5 s' : `from ${fmt(m.parked)} s`],
            ['Peak force', `${fmt(m.peakForce)} N`],
          ]),
          r.allConverged ? null : h('p', { class: 'err' }, 'At some step the optimizer stopped before it had fully converged, so that plan may be slightly off its best.'),
          m.past > 0 ? h('p', { class: 'err' }, `It hit the wall. ${st.N * Ts < STOP.T ? `The horizon (${fmt(st.N * Ts)} s) is shorter than the time it takes to stop (${fmt(STOP.T)} s): by the time the wall is in a plan, it is too late to brake.` : st.margin === 0 ? 'With no margin the plan aims to touch the wall exactly, and checks it only every 0.1 s: any error at all puts the cart past it.' : 'The plans could not keep it off the wall.'}`) : null)),
      h('div', { class: 'panel' },
        h('h2', null, 'On the track'),
        trackView(r, t, { x0: -0.1, x1: 2.3, target: PARK.wall, wall: PARK.wall, aim }),
        slider({ label: 'Show the plan made at', unit: 's', value: t, min: 0, max: PARK.tEnd, step: Ts, key: 'mc-t', onChange: v => api.set({ t: v }) }),
        note(`${sees ? 'At this moment the plan reaches the wall.' : 'At this moment the plan does not reach the wall: as far as the controller can see, there is nothing to brake for.'} Dashed outlines: the cart's planned positions (positions are the front of the cart); dashed line before the wall: where the controller aims.`)),
      h('div', { class: 'panel' }, h('h2', null, 'What happened, and what was planned'),
        ...mpcPlots(r, t, { target: aim, wall: PARK.wall, limitLabel: 'wall', Fmax: PARK.Fmax, tEnd: PARK.tEnd, id: 'mc', yMax: PARK.wall + 0.3 }),
        linePlot([{ pts: r.t.map((tt, i) => [tt, (PARK.wall - r.pos[i]) * 100]), color: 'var(--s1)', label: 'gap to the wall (cm)' }], {
          id: 'mc-gap', x: [0, PARK.tEnd], y: [-4, 8], height: 200, xLabel: 'time (s)',
          hlines: [{ y: 0, label: 'touching', color: 'var(--bad)' }], bands: [{ y0: 0, y1: PARK.band * 100, color: 'var(--s3)' }],
          vlines: [{ x: PARK.by, label: `${PARK.by} s`, color: 'var(--line)' }, { x: t, color: 'var(--muted)' }], aria: 'Gap between the cart and the wall, close up' }),
        note('Close up: the shaded band is the parking zone, 0 to 2 cm from the wall. Below zero, the cart is past the wall.')));
  },

  check(st) {
    const m = parkMetrics(runOf(st));
    if (m.past > 0) return { pass: false, msg: `It reached ${fmt(m.past * 1000)} mm past the wall.${st.N * Ts < STOP.T ? ' Look further ahead.' : st.margin === 0 ? ' Leave a margin.' : ''}` };
    if (m.parked === null || m.parked > PARK.by) return { pass: false, msg: m.parked === null ? `It never parked within ${PARK.band * 100} cm of the wall: ${fmt(m.finalGap * 100)} cm short at the end.${st.margin / 100 >= PARK.band ? ' The margin is too big.' : ''}` : `Parked at ${fmt(m.parked)} s: too slow. Lower R.` };
    return { pass: true, msg: `Parked ${fmt(m.finalGap * 100)} cm from the wall at ${fmt(m.parked)} s, never touching it. A horizon of ${fmt(st.N * Ts)} s covers the ${fmt(STOP.T)} s it needs to stop, and the margin absorbs what the samples miss.` };
  },

  csv: st => mpcCsv(runOf(st)),
};
