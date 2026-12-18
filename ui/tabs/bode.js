// SPDX-License-Identifier: GPL-2.0-only
// Tab 11: Bode plot and stability margins, with a loop delay.
import { h } from '../dom.js';
import { slider, segmented, readout, linePlot, fmt } from '../components.js';
import { bode, margins, closeLoop, series, pade1, stepResponse, polyScale } from '../../engine/linear.js';
import { stepInfo } from '../../engine/metrics.js';
import { LOOPS } from './root-locus.js';

const RANGE = { triple: [0.01, 100], zero: [0.01, 100], motor: [1, 10000] };
const DELAY_MAX = { triple: 1, zero: 1, motor: 0.01 }; // s
const GOAL = { loop: 'motor', pm: 45, tol: 3 };

function loopOf(id, K) { const L = LOOPS[id]; return { num: polyScale(L.tf.num, K), den: L.tf.den }; }

export default {
  limits: { loop: Object.keys(LOOPS) },
  // the gain's and the delay's ranges depend on the loop
  sanitize: st => ({ ...st, k: Math.min(LOOPS[st.loop].K[1], Math.max(LOOPS[st.loop].K[0], st.k)), delay: Math.min(DELAY_MAX[st.loop], Math.max(0, st.delay)) }),

  defaults: () => ({ loop: 'motor', k: 0.1, delay: 0 }),

  render(root, st, api) {
    const id = LOOPS[st.loop] ? st.loop : 'motor';
    const L = LOOPS[id], [w0, w1] = RANGE[id];
    const K = Math.min(L.K[1], Math.max(L.K[0], st.k));
    const delay = Math.min(DELAY_MAX[id], Math.max(0, st.delay));
    const tf = loopOf(id, K);
    const pts = bode(tf, { w0, w1, n: 400, delay });
    const m = margins(tf, { w0: w0 / 10, w1: w1 * 10, delay });
    const lg = Math.log10;
    const xr = [lg(w0), lg(w1)];
    const xFmt = v => { const p = Math.round(v); return Math.abs(v - p) < 1e-9 ? (p >= 4 ? `1e${p}` : p >= 0 ? String(10 ** p) : `0.${'0'.repeat(-p - 1)}1`) : ''; };
    const magLo = Math.max(-80, Math.min(-20, ...pts.map(p => p.mag))), magHi = Math.min(80, Math.max(20, ...pts.map(p => p.mag)));
    const phLo = Math.max(-540, Math.min(-200, ...pts.map(p => p.phase))), phHi = Math.max(0, ...pts.map(p => p.phase));
    // the closed loop's step response, with the delay approximated (first-order Pade) for the time plot
    const cl = closeLoop(delay > 0 ? series(tf, pade1(delay)) : tf, 1);
    const T = id === 'motor' ? 0.15 : 12;
    const resp = stepResponse(cl, T, 1500);
    const fin = resp.y.filter(Number.isFinite);
    const yf = cl.num.at(-1) / cl.den.at(-1);
    const growing = Math.abs(resp.y.at(-1) - yf) > 0.5 * Math.abs(yf) + 0.5;
    const info = growing ? null : stepInfo(resp.t, resp.y, { y0: 0, yf });
    const marks = [];
    if (m.wc) marks.push({ x: lg(m.wc), y: 0, label: `crossover ${fmt(m.wc)} rad/s`, color: 'var(--s2)' });
    root.append(
      h('div', { class: 'controls' }, h('span', null, 'Loop gain K times'),
        segmented(Object.entries(LOOPS).map(([k, v]) => [k, v.name]), id, v => api.set({ loop: v, k: v === 'motor' ? 0.1 : 5, delay: 0 }), 'bo-loop')),
      h('div', { class: 'row' },
        h('div', { class: 'panel grow' },
          h('h2', null, 'Loop gain L(j\u03c9) = K G(j\u03c9) e^(\u2212j\u03c9T)'),
          h('div', { class: 'sliders' },
            slider({ label: 'Gain K', unit: L.unit || '', value: K, min: L.K[0], max: L.K[1], step: L.K[0] / 50, log: true, key: 'bo-k', onChange: v => api.set({ k: v }) }),
            slider({ label: 'Delay T', unit: 's', value: delay, min: 0, max: DELAY_MAX[id], step: DELAY_MAX[id] / 200, key: 'bo-delay', onChange: v => api.set({ delay: v }) }))),
        h('div', { class: 'panel' },
          h('h2', null, 'Margins'),
          readout([
            ['Phase margin', m.pm === null ? 'no crossover (|L| < 1 everywhere)' : `${fmt(m.pm)}\u00b0 at ${fmt(m.wc)} rad/s`],
            ['Gain margin', m.gm === null ? 'infinite (phase never reaches \u2212180\u00b0)' : `${fmt(m.gm)}\u00d7 (${fmt(m.gmDb)} dB) at ${fmt(m.w180)} rad/s`],
            ['Rule of thumb \u03b6 \u2248 PM/100', m.pm === null ? '\u2014' : fmt(m.pm / 100)],
            ['Closed-loop overshoot', growing ? 'unstable' : `${fmt(info.overshoot)}%`],
          ]))),
      h('div', { class: 'panel' },
        h('h2', null, 'Bode plot'),
        linePlot([{ pts: pts.map(p => [lg(p.w), p.mag]), color: 'var(--s1)', label: '|L| (dB)' }], {
          id: 'bo-mag', x: xr, y: [magLo, magHi], height: 220, xLabel: 'frequency (rad/s)', yLabel: 'dB', xFmt,
          hlines: [{ y: 0, label: '0 dB (|L| = 1)', color: 'var(--muted)' }], vlines: [...(m.wc ? [{ x: lg(m.wc), color: 'var(--s2)' }] : []), ...(m.w180 ? [{ x: lg(m.w180), color: 'var(--s4)' }] : [])],
          marks: m.gm ? [{ x: lg(m.w180), y: -m.gmDb, label: `GM ${fmt(m.gmDb)} dB`, color: 'var(--s4)' }] : [], aria: 'Bode magnitude',
        }),
        linePlot([{ pts: pts.map(p => [lg(p.w), p.phase]), color: 'var(--s1)', label: 'phase of L (degrees)' }], {
          id: 'bo-ph', x: xr, y: [phLo, phHi + 10], height: 220, xLabel: 'frequency (rad/s)', yLabel: 'deg', xFmt,
          hlines: [{ y: -180, label: '\u2212180\u00b0', color: 'var(--bad)' }], vlines: [...(m.wc ? [{ x: lg(m.wc), color: 'var(--s2)' }] : []), ...(m.w180 ? [{ x: lg(m.w180), color: 'var(--s4)' }] : [])],
          marks: m.pm !== null ? [{ x: lg(m.wc), y: m.pm - 180, label: `PM ${fmt(m.pm)}\u00b0`, color: 'var(--s2)' }] : [], aria: 'Bode phase',
        }),
        h('p', { class: 'hint' }, 'Orange line: gain crossover (|L| = 1), where the phase margin is read. Purple line: phase crossover (\u2212180\u00b0), where the gain margin is read. A delay leaves the magnitude alone but bends the phase down by \u03c9T.')),
      h('div', { class: 'panel' },
        h('h2', null, 'Closed-loop step response'),
        linePlot([{ pts: resp.t.map((t, i) => [t, resp.y[i]]).filter(p => Number.isFinite(p[1])), color: 'var(--s1)', label: 'output' }], {
          id: 'bo-y', x: [0, T], y: [Math.max(-2, Math.min(0, ...fin)), Math.min(3, Math.max(1.3 * Math.max(yf, 0.1), ...fin))], height: 220, xLabel: 'time (s)',
          hlines: growing ? [] : [{ y: yf, label: 'final value' }], aria: 'Closed-loop step response',
        }),
        delay > 0 ? h('p', { class: 'hint' }, 'The step response models the delay with a first-order Pad\u00e9 approximation; the Bode plot uses the exact delay.') : null));
  },

  check(st) {
    if (st.loop !== GOAL.loop || st.delay !== 0) return { pass: false, msg: 'Choose the motor speed loop with no delay.' };
    const m = margins(loopOf(st.loop, st.k), { w0: 0.1, w1: 1e5 });
    if (m.pm === null) return { pass: false, msg: 'No gain crossover yet: raise K.' };
    if (Math.abs(m.pm - GOAL.pm) <= GOAL.tol) return { pass: true, msg: `K = ${fmt(st.k, 3)}: ${fmt(m.pm)}\u00b0 of phase margin and a gain margin of ${fmt(m.gm)}\u00d7. A common design target: enough margin to tolerate model errors and delay, with a lively response.` };
    return { pass: false, msg: `Phase margin ${fmt(m.pm)}\u00b0: ${m.pm > GOAL.pm ? 'raise' : 'lower'} K.` };
  },

  csv(st) {
    const id = LOOPS[st.loop] ? st.loop : 'motor';
    const pts = bode(loopOf(id, st.k), { w0: RANGE[id][0], w1: RANGE[id][1], n: 200, delay: st.delay });
    return 'w_rad_s,mag_dB,phase_deg\n' + pts.map(p => `${p.w},${p.mag},${p.phase}`).join('\n') + '\n';
  },
};
