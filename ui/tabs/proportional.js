// SPDX-License-Identifier: GPL-2.0-only
// Tab 5: proportional control of a DC motor's speed. More gain, less error, more overshoot, and
// past a critical gain the loop oscillates and grows.
import { h } from '../dom.js';
import { slider, toggle, readout, linePlot, fmt } from '../components.js';
import * as S from '../../engine/scenarios.js';
import { MOTOR, motorSpeedPoly, dcMotor } from '../../engine/plants.js';
import { stepInfo } from '../../engine/metrics.js';

const SET = 100; // rad/s
const GOAL = { err: 20, os: 25 };
const K = dcMotor(MOTOR).dcGain;

// Routh-Hurwitz for the cubic loop: den(s) + Kp num = a3 s^3 + a2 s^2 + a1 s + (a0 + Kp n0) is stable
// while a2 a1 > a3 (a0 + Kp n0). At the boundary it oscillates at sqrt(a1 / a3) rad/s.
const { num, den } = motorSpeedPoly(MOTOR);
const KCRIT = ((den[1] * den[2]) / den[0] - den[3]) / num[0];
const WCRIT = Math.sqrt(den[2] / den[0]);

let cache = { key: '', val: null };
function run(st) {
  const key = JSON.stringify([st.kp, st.limit, st.load, st.noise]);
  if (cache.key !== key) {
    const sim = S.motorSpeedRun({ Kp: st.kp, setpoint: SET, limit: st.limit, load: st.load, noise: st.noise });
    const k0 = sim.t.findIndex(t => t >= 0.02), kE = sim.t.findIndex(t => t >= 0.29);
    const grew = !sim.y.every(v => Number.isFinite(v) && Math.abs(v) < 50 * SET);
    const yEnd = sim.y[kE];
    const info = stepInfo(sim.t.slice(k0, kE).map(t => t - 0.02), sim.y.slice(k0, kE), { y0: 0, yf: yEnd });
    // still swinging at the end of the first part? then there is no steady state to speak of
    const tail = sim.y.slice(sim.t.findIndex(t => t >= 0.24), kE);
    const swinging = Math.max(...tail) - Math.min(...tail) > 0.02 * SET;
    cache = { key, val: { sim, grew, swinging, err: (1 - yEnd / SET) * 100, os: info.overshoot } };
  }
  return cache.val;
}

export default {
  limits: { kp: [0, 1.5] },

  defaults: () => ({ kp: 0.1, limit: false, load: false, noise: false }),

  render(root, st, api) {
    const r = run(st);
    const { sim } = r;
    const formulaErr = 100 / (1 + K * st.kp);
    const yHi = Math.min(3 * SET, Math.max(1.3 * SET, ...sim.y.filter(Number.isFinite)));
    const yLo = Math.max(-SET, Math.min(0, ...sim.y.filter(Number.isFinite)));
    root.append(
      h('div', { class: 'row' },
        h('div', { class: 'panel grow' },
          h('h2', null, 'Controller: V = Kp \u00d7 (\u03c9* \u2212 \u03c9 measured)'),
          h('div', { class: 'sliders' },
            slider({ label: 'Gain Kp', unit: 'V per rad/s', value: st.kp, min: 0, max: 1.5, step: 0.01, key: 'pr-kp', onChange: v => api.set({ kp: v }) })),
          h('div', { class: 'toggles', style: { marginTop: '10px' } },
            toggle(` Voltage limit (\u00b1${MOTOR.Vmax} V)`, st.limit, v => api.set({ limit: v }), 'pr-limit'),
            toggle(' Load torque from 0.3 s', st.load, v => api.set({ load: v }), 'pr-load'),
            toggle(' Speed sensor noise (\u00b12 rad/s)', st.noise, v => api.set({ noise: v }), 'pr-noise')),
          h('p', { class: 'hint' }, `A small DC motor with a flywheel: setpoint ${SET} rad/s (${fmt(SET * 60 / (2 * Math.PI))} rpm) from t = 0.02 s. Its steady-state gain is ${fmt(K)} rad/s per volt, and the speed sensor smooths over ${MOTOR.tauS * 1000} ms.`)),
        h('div', { class: 'panel' },
          h('h2', null, 'Numbers'),
          readout([
            ['Steady-state error, formula', `100 / (1 + K Kp) = ${fmt(formulaErr)}%`],
            ['Steady-state error, measured', r.grew || r.swinging ? 'never settles' : `${fmt(r.err)}%`],
            ['Overshoot', r.grew ? '\u2014' : `${fmt(r.os)}%`],
            ['Critical gain (Routh)', `${fmt(KCRIT)} V per rad/s`],
            ['Oscillation there', `${fmt(WCRIT)} rad/s (${fmt(WCRIT / (2 * Math.PI))} Hz)`],
          ]),
          r.grew ? h('p', { class: 'err' }, 'Unstable: above the critical gain each swing is bigger than the last.') : null)),
      h('div', { class: 'panel' },
        h('h2', null, 'Speed'),
        linePlot([
          { pts: sim.t.map((t, i) => [t, sim.ref[i]]), color: 'var(--muted)', dash: '6 4', label: 'setpoint' },
          { pts: sim.t.map((t, i) => [t, sim.y[i]]).filter(p => Number.isFinite(p[1])), color: 'var(--s1)', label: 'measured speed' },
        ], { id: 'pr-w', x: [0, 0.6], y: [yLo, yHi], height: 270, xLabel: 'time (s)', yLabel: 'rad/s', vlines: st.load ? [{ x: 0.3, label: 'load', color: 'var(--s4)' }] : [], aria: 'Motor speed against time' })),
      h('div', { class: 'panel' },
        h('h2', null, 'Voltage'),
        linePlot([{ pts: sim.t.map((t, i) => [t, sim.u[i]]).filter(p => Number.isFinite(p[1])), color: 'var(--s2)', label: 'motor voltage', width: 1.4 }], {
          id: 'pr-v', x: [0, 0.6], y: [-Math.max(15, Math.min(60, Math.max(...sim.u.map(Math.abs).filter(Number.isFinite)))), Math.max(15, Math.min(60, Math.max(...sim.u.map(Math.abs).filter(Number.isFinite))))], height: 190, xLabel: 'time (s)', yLabel: 'V',
          hlines: st.limit ? [{ y: MOTOR.Vmax, label: 'limit', color: 'var(--bad)' }, { y: -MOTOR.Vmax, color: 'var(--bad)' }] : [], aria: 'Motor voltage against time',
        }),
        h('p', { class: 'hint' }, 'At the start the error is the whole setpoint, so the voltage jumps to Kp \u00d7 100. With the limit on, high gains just hit the limit, which hides some of the overshoot.')));
  },

  check(st) {
    if (st.limit || st.load || st.noise) return { pass: false, msg: 'Turn off the voltage limit, the load and the noise for the challenge.' };
    const r = run(st);
    if (r.grew || r.swinging) return { pass: false, msg: 'It never settles. Lower the gain.' };
    const ok1 = r.err <= GOAL.err, ok2 = r.os <= GOAL.os;
    if (ok1 && ok2) return { pass: true, msg: `Kp = ${st.kp}: ${fmt(r.err)}% error, ${fmt(r.os)}% overshoot. That window is narrow: with P alone you cannot have small error and a calm response. Integral action (tab 6) gets both.` };
    if (!ok1) return { pass: false, msg: `Error ${fmt(r.err)}% is more than ${GOAL.err}%. Raise the gain.` };
    return { pass: false, msg: `Overshoot ${fmt(r.os)}% is more than ${GOAL.os}%. Lower the gain.` };
  },

  csv(st) {
    const { sim } = run(st);
    return 't_s,setpoint_rad_s,speed_measured_rad_s,speed_true_rad_s,voltage_V\n' + sim.t.map((t, i) => [t.toFixed(5), sim.ref[i], sim.yMeas[i], sim.speed[i], sim.u[i]].join(',')).join('\n') + '\n';
  },
};
