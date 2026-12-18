// SPDX-License-Identifier: GPL-2.0-only
// Tab 6: PI and PID position control of the motor (a servo), with windup and derivative kick.
import { h } from '../dom.js';
import { slider, toggle, readout, linePlot, fmt } from '../components.js';
import * as S from '../../engine/scenarios.js';
import { MOTOR } from '../../engine/plants.js';

const TEND = 2.5;
let cache = { key: '', val: null };
function run(st) {
  const key = JSON.stringify([st.kp, st.ki, st.kd, st.antiWindup, st.dMeas, st.load, st.limit]);
  if (cache.key !== key) {
    const sim = S.servoRun({ Kp: st.kp, Ki: st.ki, Kd: st.kd, antiWindup: st.antiWindup ? 'clamp' : 'none', dOnMeasurement: st.dMeas, load: st.load, limit: st.limit, tEnd: TEND });
    const ok = sim.angle.every(v => Number.isFinite(v) && Math.abs(v) < 2000);
    cache = { key, val: { sim, ok, m: ok ? S.servoMetrics(sim) : null } };
  }
  return cache.val;
}

export default {
  limits: { kp: [0, 30], ki: [0, 100], kd: [0, 1] },

  defaults: () => ({ kp: 4, ki: 0, kd: 0, antiWindup: true, dMeas: true, load: true, limit: true }),

  render(root, st, api) {
    const { sim, ok, m } = run(st);
    const fin = v => Number.isFinite(v);
    const yHi = Math.min(250, Math.max(120, ...sim.angle.filter(fin)));
    const uMax = Math.min(80, Math.max(14, ...sim.u.map(Math.abs).filter(fin)));
    const partsMax = Math.min(80, Math.max(14, ...['P', 'I', 'D'].flatMap(k => sim.parts[k].map(p => Math.abs(p[1])))));
    const every = Math.max(1, Math.floor(sim.parts.P.length / 1500));
    const thin = arr => arr.filter((_, i) => i % every === 0);
    root.append(
      h('div', { class: 'row' },
        h('div', { class: 'panel grow' },
          h('h2', null, 'Controller: V = Kp e + Ki \u222be dt + Kd de/dt'),
          h('div', { class: 'sliders' },
            slider({ label: 'Kp', unit: 'V per rad', value: st.kp, min: 0, max: 30, step: 0.5, key: 'pi-kp', onChange: v => api.set({ kp: v }) }),
            slider({ label: 'Ki', unit: 'V per rad\u00b7s', value: st.ki, min: 0, max: 100, step: 1, key: 'pi-ki', onChange: v => api.set({ ki: v }) }),
            slider({ label: 'Kd', unit: 'V\u00b7s per rad', value: st.kd, min: 0, max: 1, step: 0.01, key: 'pi-kd', onChange: v => api.set({ kd: v }) })),
          h('div', { class: 'toggles', style: { marginTop: '10px' } },
            toggle(' Anti-windup (stop integrating at the voltage limit)', st.antiWindup, v => api.set({ antiWindup: v }), 'pi-aw'),
            toggle(' Derivative on measurement (no kick on a setpoint step)', st.dMeas, v => api.set({ dMeas: v }), 'pi-dm'),
            toggle(' Load torque from 0.8 s', st.load, v => api.set({ load: v }), 'pi-load'),
            toggle(` Voltage limit (\u00b1${MOTOR.Vmax} V)`, st.limit, v => api.set({ limit: v }), 'pi-limit')),
          h('p', { class: 'hint' }, 'The motor from tab 5, now turning to an angle: a 90\u00b0 step at 0.05 s, then a load on the shaft at 0.8 s. The controller runs every millisecond.')),
        h('div', { class: 'panel' },
          h('h2', null, 'Numbers'),
          ok ? readout([
            ['Overshoot', `${fmt(m.overshoot)}%`],
            ['Settling (2%)', `${fmt(m.settle, 3)} s`],
            ['Sag under load', `${fmt(m.sag)}\u00b0`],
            ['Error at the end', `${fmt(m.final - 90, 2)}\u00b0`],
          ]) : h('p', { class: 'err' }, 'Unstable: the angle runs away.'))),
      h('div', { class: 'panel' },
        h('h2', null, 'Angle'),
        linePlot([
          { pts: sim.t.map((t, i) => [t, sim.ref[i]]), color: 'var(--muted)', dash: '6 4', label: 'target' },
          { pts: sim.t.map((t, i) => [t, sim.angle[i]]).filter(p => fin(p[1])), color: 'var(--s1)', label: 'shaft angle' },
        ], { id: 'pi-a', x: [0, TEND], y: [Math.max(-90, Math.min(0, ...sim.angle.filter(fin))), yHi], height: 270, xLabel: 'time (s)', yLabel: 'degrees',
          bands: [{ y0: 88.2, y1: 91.8, color: 'var(--s3)' }], vlines: st.load ? [{ x: 0.8, label: 'load', color: 'var(--s4)' }] : [], aria: 'Shaft angle against time' }),
        h('p', { class: 'hint' }, 'The green strip is \u00b12% of the step.')),
      h('div', { class: 'panel' },
        h('h2', null, 'What each term contributes'),
        linePlot([
          { pts: thin(sim.parts.P), color: 'var(--s1)', label: 'P', width: 1.4 },
          { pts: thin(sim.parts.I), color: 'var(--s3)', label: 'I', width: 1.6 },
          { pts: thin(sim.parts.D), color: 'var(--s4)', label: 'D', width: 1.2 },
        ], { id: 'pi-parts', x: [0, TEND], y: [-partsMax, partsMax], height: 220, xLabel: 'time (s)', yLabel: 'V', aria: 'P, I and D contributions against time' }),
        linePlot([{ pts: sim.t.map((t, i) => [t, sim.u[i]]).filter(p => fin(p[1])), color: 'var(--s2)', label: 'voltage to the motor', width: 1.4 }], {
          id: 'pi-u', x: [0, TEND], y: [-uMax, uMax], height: 170, xLabel: 'time (s)', yLabel: 'V',
          hlines: st.limit ? [{ y: MOTOR.Vmax, color: 'var(--bad)', label: 'limit' }, { y: -MOTOR.Vmax, color: 'var(--bad)' }] : [], aria: 'Motor voltage against time',
        }),
        h('p', { class: 'hint' }, 'Windup: turn anti-windup off and use a large Ki. While the voltage is stuck at its limit the I term keeps growing, then takes a long overshoot to unwind. Kick: turn derivative on measurement off and add Kd: the D term spikes at the setpoint step.')));
  },

  check(st) {
    if (!st.load || !st.limit) return { pass: false, msg: 'Keep the load and the voltage limit on: that is the real job.' };
    const { ok, m } = run(st);
    if (!ok) return { pass: false, msg: 'Unstable. Lower Kp or Ki, or add Kd.' };
    const notes = [];
    if (m.overshoot > 10) notes.push(`overshoot ${fmt(m.overshoot)}% (max 10%)`);
    if (m.settle > 0.35) notes.push(`settling ${fmt(m.settle, 3)} s (max 0.35 s)`);
    if (Math.abs(m.final - 90) > 0.3) notes.push(`end error ${fmt(m.final - 90, 2)}\u00b0 (max 0.3\u00b0)`);
    if (!notes.length) return { pass: true, msg: `Kp ${st.kp}, Ki ${st.ki}, Kd ${st.kd}: all three terms earn their place. P drives, D damps, I removes the error the load leaves.` };
    return { pass: false, msg: `Still: ${notes.join('; ')}.` };
  },

  csv(st) {
    const { sim } = run(st);
    return 't_s,target_deg,angle_deg,voltage_V\n' + sim.t.map((t, i) => [t.toFixed(4), sim.ref[i], sim.angle[i], sim.u[i]].join(',')).join('\n') + '\n';
  },
};
