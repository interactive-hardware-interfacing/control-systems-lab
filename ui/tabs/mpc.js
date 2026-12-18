// SPDX-License-Identifier: GPL-2.0-only
// Tab 13: basic MPC in closed loop. A cart is moved 1 m by a controller that plans N forces ahead, applies
// the first, measures and plans again; or, for comparison, plans once and plays the plan back.
import { h } from '../dom.js';
import { slider, segmented, toggle, readout, fmt } from '../components.js';
import { mpcRun, mpcMetrics, MOVE, CART } from '../../engine/mpc.js';
import { trackView, mpcPlots, mpcCsv, memo, note } from '../mpc-ui.js';

const Ts = 0.1, TARGET = MOVE.target, T_END = MOVE.tEnd;

const run = memo(({ N, R, qv, fmax, wall, mTrue, replan }) =>
  mpcRun({ N, R, qv, Ts, Fmax: fmax, wall, target: TARGET, mModel: CART.m, mTrue, replan, tEnd: T_END }));
const runOf = st => run({ N: st.N, R: st.R, qv: st.qv, fmax: st.fmax, wall: st.limitOn ? st.limit : null, mTrue: st.mTrue, replan: st.replan });

export default {
  limits: { N: [2, 30, 'int'], R: [1e-4, 1], qv: [0, 2], fmax: [1, 20], limit: [0.9, 1.5], mTrue: [1, 4], t: [0, T_END] },

  defaults: () => ({ replan: true, N: 20, R: 0.01, qv: 0, fmax: 6, limitOn: false, limit: 1.05, mTrue: 2, t: 0.5 }),

  render(root, st, api) {
    const r = runOf(st);
    const wall = st.limitOn ? st.limit : null;
    const m = mpcMetrics(r, { target: TARGET, wall, band: MOVE.band });
    const t = Math.min(T_END, Math.max(0, st.t));
    root.append(
      h('div', { class: 'controls' }, h('span', null, 'Controller'),
        segmented([['replan', 'Replan every step'], ['once', 'Plan once, play it back']], st.replan ? 'replan' : 'once', v => api.set({ replan: v === 'replan' }), 'mp-mode')),
      h('div', { class: 'row' },
        h('div', { class: 'panel grow' },
          h('h2', null, 'The plan'),
          h('div', { class: 'sliders' },
            slider({ label: 'Horizon N', unit: `steps of ${Ts} s`, value: st.N, min: 2, max: 30, step: 1, key: 'mp-n', onChange: v => api.set({ N: v }) }),
            slider({ label: 'Effort weight R', unit: 'per N\u00b2', value: st.R, min: 1e-4, max: 1, step: 1e-4, log: true, key: 'mp-r', onChange: v => api.set({ R: v }) }),
            slider({ label: 'Speed weight', unit: 'per (m/s)\u00b2', value: st.qv, min: 0, max: 2, step: 0.01, key: 'mp-qv', onChange: v => api.set({ qv: v }) }),
            slider({ label: 'Force limit', unit: 'N', value: st.fmax, min: 1, max: 20, step: 0.5, key: 'mp-f', onChange: v => api.set({ fmax: v }) })),
          h('div', { class: 'controls' }, toggle(' Position limit', st.limitOn, v => api.set({ limitOn: v }), 'mp-limit-on')),
          st.limitOn ? slider({ label: 'Position limit', unit: 'm', value: st.limit, min: 0.9, max: 1.5, step: 0.01, key: 'mp-limit', onChange: v => api.set({ limit: v }) }) : null,
          note(`Cost over the next N steps: (position \u2212 ${TARGET} m)\u00b2 + speed weight \u00d7 speed\u00b2 + R \u00d7 force\u00b2, each step. Position error is weighted 1 per m\u00b2.`)),
        h('div', { class: 'panel grow' },
          h('h2', null, 'The cart'),
          slider({ label: 'Actual mass', unit: 'kg', value: st.mTrue, min: 1, max: 4, step: 0.1, key: 'mp-m', onChange: v => api.set({ mTrue: v }) }),
          note(`The controller's model always says ${CART.m} kg, with ${CART.b} N of rolling resistance per m/s.`),
          readout([
            ['Horizon', `${st.N} \u00d7 ${Ts} s = ${fmt(st.N * Ts)} s`],
            ['Overshoot', `${fmt(m.overshoot * 100)} cm`],
            ['Settled within 1 cm', m.settled === null ? 'not by 5 s' : `at ${fmt(m.settled)} s`],
            ['Error at 5 s', `${fmt(m.finalError * 100)} cm`],
            ['Peak force', `${fmt(m.peakForce)} N`],
            wall !== null ? ['Past the limit', m.crossed > 0 ? `${fmt(m.crossed * 1000)} mm` : 'never'] : null,
            ['Optimizations', `${r.plans.length} (each one ${r.iterMax <= 1 ? 'step' : `\u2264 ${r.iterMax} interior-point steps`})`],
          ]),
          r.allConverged ? null : h('p', { class: 'err' }, 'At some step the optimizer stopped before it had fully converged, so that plan may be slightly off its best.'),
        )),
      h('div', { class: 'panel' },
        h('h2', null, 'On the track'),
        trackView(r, t, { x0: -0.1, x1: 1.6, target: TARGET, wall }),
        slider({ label: 'Show the plan made at', unit: 's', value: t, min: 0, max: T_END, step: Ts, key: 'mp-t', onChange: v => api.set({ t: v }) }),
        note(st.replan
          ? 'Dashed: what the controller planned at that moment. Only its first force is used; a tenth of a second later it measures again and makes a new plan.'
          : 'Planning once: the dashed plan, made at 0 s, is played back to the end with no measurement. After the horizon the force is zero.')),
      h('div', { class: 'panel' }, h('h2', null, 'What happened, and what was planned'), ...mpcPlots(r, t, { target: TARGET, wall, Fmax: st.fmax, tEnd: T_END, id: 'mp' })));
  },

  check(st) {
    if (Math.abs(st.mTrue - MOVE.mTrue) > 1e-9) return { pass: false, msg: `Set the cart's actual mass to ${MOVE.mTrue} kg: the model still says ${CART.m} kg.` };
    if (Math.abs(st.fmax - MOVE.Fmax) > 1e-9) return { pass: false, msg: `Keep the force limit at ${MOVE.Fmax} N.` };
    const m = mpcMetrics(runOf(st), { target: TARGET, wall: st.limitOn ? st.limit : null, band: MOVE.band });
    if (!st.replan) return { pass: false, msg: `Played back open loop, the plan is for a ${CART.m} kg cart: it ends ${fmt(Math.abs(m.finalError) * 100)} cm from the target with nothing to correct it. Switch to replanning.` };
    const osOk = m.overshoot <= MOVE.overshoot, stOk = m.settled !== null && m.settled <= MOVE.by;
    if (osOk && stOk) return { pass: true, msg: `Settled at ${fmt(m.settled)} s with ${fmt(m.overshoot * 100)} cm of overshoot, though the model is ${fmt((MOVE.mTrue - CART.m) / MOVE.mTrue * 100)}% light: measuring and replanning every step corrects it.` };
    if (!osOk) return { pass: false, msg: `${fmt(m.overshoot * 100)} cm of overshoot: the cart is heavier than planned and arrives too fast. Weight the speed so the plans brake earlier.` };
    return { pass: false, msg: m.settled === null ? 'It has not settled by 5 s: the plans are too cautious. Lower the speed weight or R.' : `Settled at ${fmt(m.settled)} s: too slow. Lower R or the speed weight.` };
  },

  csv: st => mpcCsv(runOf(st)),
};
