// SPDX-License-Identifier: GPL-2.0-only
// Tab 4: on-off control with hysteresis. A thermostat heats a room through a radiator.
import { h } from '../dom.js';
import { slider, toggle, readout, linePlot, fmt } from '../components.js';
import * as S from '../../engine/scenarios.js';
import { countSwitches } from '../../engine/metrics.js';
import { sampleAt } from '../../engine/sim.js';

const GOAL = { tol: 0.6, perHour: 8 }; // the challenge: 21 +/- 0.6 deg C after the first hour, <= 8 switchings an hour
const WARMUP = 3600;                   // s

let cache = { key: '', val: null };
function run(st) {
  const key = JSON.stringify([st.band, st.noise, st.radiator]);
  if (cache.key !== key) {
    const sim = S.thermostat({ band: st.band, noise: st.noise, radiator: st.radiator });
    const hours = (sim.t.at(-1) - WARMUP) / 3600;
    // time the heater was on after the warm-up: each on-interval [a, b) clipped to start at WARMUP
    const onTime = sim.uChanges.reduce((acc, [a, u], i, ch) => {
      const b = ch[i + 1]?.[0] ?? sim.t.at(-1);
      return acc + (u ? Math.max(0, b - Math.max(a, WARMUP)) : 0);
    }, 0);
    cache = {
      key,
      val: {
        sim, range: S.tempRange(sim, WARMUP),
        perHour: countSwitches(sim.uChanges, WARMUP) / hours,
        duty: onTime / (sim.t.at(-1) - WARMUP),
      },
    };
  }
  return cache.val;
}

export default {
  limits: { band: [0, 3], t: [0, 4] },

  defaults: () => ({ band: 1, noise: false, radiator: true, t: 2 }),

  render(root, st, api) {
    const r = run(st);
    const R = S.ROOM, sim = r.sim;
    const hrs = sim.t.map(t => t / 3600);
    const lo = R.setpoint - st.band / 2, hi = R.setpoint + st.band / 2;
    const tH = Math.min(R.hours, Math.max(0, st.t));
    const heaterOn = sampleAt(sim.t, sim.u, tH * 3600) > 0.5;
    const tempSeries = [{ pts: hrs.map((t, i) => [t, sim.y[i]]), color: 'var(--s1)', label: 'room', width: 1.6 }];
    if (st.noise) tempSeries.unshift({ pts: hrs.map((t, i) => [t, sim.yMeas[i]]).filter((_, i) => i % 2 === 0), color: 'var(--muted)', label: 'sensor reading', width: 0.8 });

    root.append(
      h('div', { class: 'row' },
        h('div', { class: 'panel grow' },
          h('h2', null, 'Thermostat'),
          h('div', { class: 'sliders' },
            slider({ label: 'Hysteresis band', unit: '\u00b0C wide', value: st.band, min: 0, max: 3, step: 0.1, key: 'oo-band', onChange: v => api.set({ band: v }) })),
          h('p', { class: 'hint' }, `Heater on below ${fmt(lo, 4)} \u00b0C, off above ${fmt(hi, 4)} \u00b0C, and in between it keeps doing what it was doing. The thermostat reads the sensor every ${R.Ts} s.`),
          h('div', { class: 'toggles' },
            toggle(` Sensor noise (\u00b1${R.noise} \u00b0C)`, st.noise, v => api.set({ noise: v }), 'oo-noise'),
            toggle(' Radiator stores heat (off: the heater warms the air directly)', st.radiator, v => api.set({ radiator: v }), 'oo-rad'))),
        h('div', { class: 'panel' },
          h('h2', null, 'After the first hour'),
          readout([
            ['Room temperature', `${fmt(r.range[0], 4)} to ${fmt(r.range[1], 4)} \u00b0C`],
            ['Switchings per hour', fmt(r.perHour)],
            ['Heater on', `${fmt(r.duty * 100)}% of the time`],
            ['At the cursor', `${fmt(sampleAt(sim.t, sim.y, tH * 3600), 4)} \u00b0C, heater ${heaterOn ? 'on' : 'off'}`],
          ]))),
      h('div', { class: 'panel' },
        h('h2', null, 'Temperatures'),
        linePlot(tempSeries, {
          id: 'oo-temp', x: [0, R.hours], y: [18, 23], height: 300, xLabel: 'time (hours)', yLabel: 'temperature (\u00b0C)',
          hlines: [{ y: hi, label: 'off above', color: 'var(--s4)' }, { y: lo, label: 'on below', color: 'var(--s4)' }],
          bands: [{ y0: R.setpoint - GOAL.tol, y1: R.setpoint + GOAL.tol, color: 'var(--s3)' }],
          vlines: [{ x: 1, label: 'first hour', color: 'var(--line)' }, { x: tH, color: 'var(--muted)' }],
          aria: 'Room and radiator temperature against time',
        }),
        sim.radiatorTemp ? linePlot([{ pts: hrs.map((t, i) => [t, sim.radiatorTemp[i]]), color: 'var(--s4)', label: 'radiator' }], {
          id: 'oo-rad', x: [0, R.hours], y: [15, 35], height: 150, xLabel: 'time (hours)', yLabel: '\u00b0C',
          vlines: [{ x: tH, color: 'var(--muted)' }], aria: 'Radiator temperature against time',
        }) : null,
        linePlot([{ pts: hrs.map((t, i) => [t, sim.u[i]]), color: 'var(--s2)', step: true, width: 1.4, label: 'heater' }], {
          id: 'oo-heat', x: [0, R.hours], y: [-0.15, 1.3], height: 120, xLabel: 'time (hours)', yFmt: v => (v === 0 ? 'off' : v === 1 ? 'on' : ''),
          vlines: [{ x: tH, color: 'var(--muted)' }], aria: 'Heater on and off against time',
        }),
        h('div', { class: 'controls' },
          slider({ label: 'Time cursor', unit: 'h', value: tH, min: 0, max: R.hours, step: 0.01, key: 'oo-t', onChange: v => api.set({ t: v }) })),
        h('p', { class: 'hint' }, `The green strip is ${R.setpoint} \u00b1 ${GOAL.tol} \u00b0C. Outside is ${R.Tout} \u00b0C; the heater gives ${R.P / 1000} kW.`)));
  },

  check(st) {
    if (!st.noise || !st.radiator) return { pass: false, msg: 'Tick Sensor noise and keep the radiator on: that is the realistic case.' };
    const r = run(st);
    const inBand = r.range[0] >= S.ROOM.setpoint - GOAL.tol && r.range[1] <= S.ROOM.setpoint + GOAL.tol;
    const calm = r.perHour <= GOAL.perHour;
    if (inBand && calm) return { pass: true, msg: `Band ${st.band} \u00b0C: ${fmt(r.range[0], 4)} to ${fmt(r.range[1], 4)} \u00b0C with ${fmt(r.perHour)} switchings an hour. Too narrow a band chatters on noise; too wide a band lets the stored heat carry the room out of range.` };
    if (!calm) return { pass: false, msg: `${fmt(r.perHour)} switchings an hour: the noise is flipping the heater. Widen the band.` };
    return { pass: false, msg: `The room goes from ${fmt(r.range[0], 4)} to ${fmt(r.range[1], 4)} \u00b0C, outside ${S.ROOM.setpoint} \u00b1 ${GOAL.tol} \u00b0C. Narrow the band.` };
  },

  csv(st) {
    const { sim } = run(st);
    const rows = ['t_s,room_C,sensor_C,radiator_C,heater'];
    sim.t.forEach((t, i) => rows.push([t, sim.y[i].toFixed(4), sim.yMeas[i].toFixed(4), sim.radiatorTemp ? sim.radiatorTemp[i].toFixed(4) : '', sim.u[i]].join(',')));
    return rows.join('\n') + '\n';
  },
};
