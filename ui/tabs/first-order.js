// SPDX-License-Identifier: GPL-2.0-only
// Tab 2: first-order systems. An RC circuit, a DC motor's speed, and a mystery box whose gain and
// time constant the student measures from its step response.
import { h } from '../dom.js';
import { slider, segmented, toggle, readout, linePlot, fmt, fmtSI } from '../components.js';
import { simulate, sampleAt } from '../../engine/sim.js';
import * as P from '../../engine/plants.js';
import { stepInfo } from '../../engine/metrics.js';

// The mystery box: one of 8 gains and 8 time constants, picked at random per student. The pick is
// stored scrambled in the link so the answer is not readable there at a glance.
const TAUS = [0.15, 0.25, 0.4, 0.6, 0.8, 1.2, 1.6, 2.0];
const GAINS = [0.4, 0.6, 0.8, 1.2, 1.5, 2.0, 2.5, 3.0];
const STEP_V = 5;
const MYSTERY_END = 10;
const scramble = n => (n * 37 + 11) % 251;
const unscramble = c => { for (let n = 0; n < 64; n++) if (scramble(n) === c) return n; return 0; };
const randomCode = () => scramble(Math.floor(Math.random() * 64));
const mystery = code => { const n = unscramble(code); return { tau: TAUS[n >> 3], K: GAINS[n & 7] }; };

const MARKS = [[1, 0.632, '63.2%'], [2, 0.865, '86.5%'], [3, 0.950, '95.0%'], [5, 0.993, '99.3%']];

function plantOf(st) {
  if (st.plant === 'rc') return { p: P.rc({ R: st.R * 1e3, C: st.C * 1e-6 }), input: st.Vin, unit: 'V', name: 'capacitor voltage', inUnit: 'V' };
  if (st.plant === 'motor') {
    const p = P.motorSpeed({ R: st.Ra, Kt: st.Kt, Ke: st.Kt, J: st.J * 1e-7, b: 1e-5 });
    const rpm = 60 / (2 * Math.PI);
    return { p, input: st.Vm, unit: 'rpm', scale: rpm, name: 'motor speed', inUnit: 'V' };
  }
  const m = mystery(st.mk);
  return { p: P.firstOrder({ K: m.K, tau: m.tau }), input: STEP_V, unit: 'V', name: 'box output', inUnit: 'V', hidden: true };
}

export default {
  limits: { plant: ['rc', 'motor', 'mystery'], R: [0.1, 100], C: [0.1, 1000], Vin: [1, 12], Ra: [0.5, 10], Kt: [0.01, 0.2], J: [20, 2000], Vm: [1, 24], t: [0, 1e6], mk: [0, 250, 'int'] },

  defaults: () => ({
    plant: 'rc', R: 10, C: 100, Vin: 5, Ra: 2, Kt: 0.05, J: 200, Vm: 12,
    showMarks: true, showTangent: false, t: 1, mk: randomCode(), guessTau: '', guessK: '',
  }),

  render(root, st, api) {
    const P0 = plantOf(st);
    const tEnd = P0.hidden ? MYSTERY_END : 6 * P0.p.tau;
    const sim = simulate(P0.p, () => P0.input, { tEnd, dt: tEnd / 6000, points: 1200 });
    const sc = P0.scale || 1;
    const pts = sim.t.map((t, i) => [t, sim.y[i] * sc]);
    const yf = P0.p.gain * P0.input * sc;
    const t = Math.min(tEnd, Math.max(0, st.t));
    const yAt = sampleAt(sim.t, sim.y, t) * sc;
    const info = stepInfo(sim.t, sim.y.map(v => v * sc), { y0: 0, yf });
    const tau = P0.p.tau;
    const tUnit = tau < 0.1 ? 'ms' : 's', tk = tUnit === 'ms' ? 1e3 : 1;
    const series = [{ pts: pts.map(([a, b]) => [a * tk, b]), color: 'var(--s1)', label: P0.name }];
    if (st.showTangent && !P0.hidden) series.push({ pts: [[0, 0], [tau * tk, yf]], color: 'var(--s2)', dash: '6 4', label: 'initial slope' });
    const marks = !P0.hidden && st.showMarks ? MARKS.map(([n, f, lab]) => ({ x: n * tau * tk, y: f * yf, label: `${n === 1 ? '' : n}\u03c4: ${lab}`, color: 'var(--s2)', below: true })) : [];

    const controls = st.plant === 'rc'
      ? [slider({ label: 'R', unit: 'k\u03a9', value: st.R, min: 0.1, max: 100, step: 0.1, log: true, key: 'fo-R', onChange: v => api.set({ R: v }) }),
        slider({ label: 'C', unit: '\u00b5F', value: st.C, min: 0.1, max: 1000, step: 0.1, log: true, key: 'fo-C', onChange: v => api.set({ C: v }) }),
        slider({ label: 'Input step', unit: 'V', value: st.Vin, min: 1, max: 12, step: 0.5, key: 'fo-Vin', onChange: v => api.set({ Vin: v }) })]
      : st.plant === 'motor'
        ? [slider({ label: 'Armature resistance', unit: '\u03a9', value: st.Ra, min: 0.5, max: 10, step: 0.1, key: 'fo-Ra', onChange: v => api.set({ Ra: v }) }),
          slider({ label: 'Motor constant Kt = Ke', unit: 'N\u00b7m/A', value: st.Kt, min: 0.01, max: 0.2, step: 0.005, key: 'fo-Kt', onChange: v => api.set({ Kt: v }) }),
          slider({ label: 'Inertia J', unit: 'g\u00b7cm\u00b2', value: st.J, min: 20, max: 2000, step: 1, log: true, key: 'fo-J', onChange: v => api.set({ J: v }) }),
          slider({ label: 'Voltage step', unit: 'V', value: st.Vm, min: 1, max: 24, step: 0.5, key: 'fo-Vm', onChange: v => api.set({ Vm: v }) })]
        : [h('p', { class: 'hint', style: { margin: 0 } }, `A sealed box: ${STEP_V} V goes in at t = 0. Find its gain K (output change divided by input change) and its time constant \u03c4 from the plot, using the time cursor to read values.`),
          h('div', { class: 'controls' },
            h('label', null, 'K = ', h('input', { type: 'text', value: st.guessK, 'data-key': 'fo-gK', style: { width: '80px' }, oninput: e => api.set({ guessK: e.target.value }) })),
            h('label', null, '\u03c4 = ', h('input', { type: 'text', value: st.guessTau, 'data-key': 'fo-gT', style: { width: '80px' }, oninput: e => api.set({ guessTau: e.target.value }) }), ' s'),
            h('button', { class: 'btn ghost small', 'data-key': 'fo-new', onclick: () => api.set({ mk: randomCode(), guessK: '', guessTau: '' }) }, 'New mystery box'))];

    const facts = P0.hidden ? [] : [
      ['Time constant \u03c4', st.plant === 'rc' ? `R \u00d7 C = ${fmtSI(tau, 's')}` : `J R / (b R + Kt Ke) = ${fmtSI(tau, 's')}`],
      ['Measured 63.2% time', info.t63 === null ? '\u2014' : fmtSI(info.t63, 's')],
      ['Final value', `${fmt(yf)} ${P0.unit}`],
      ['Gain', st.plant === 'rc' ? '1 V/V' : `${fmt(P0.p.gain * sc)} rpm/V`],
    ];

    root.append(
      h('div', { class: 'controls' }, h('span', null, 'System'),
        segmented([['rc', 'RC circuit'], ['motor', 'DC motor speed'], ['mystery', 'Mystery box']], st.plant, v => api.set({ plant: v, t: 1 }), 'fo-plant')),
      h('div', { class: 'row' },
        h('div', { class: 'panel grow' }, h('h2', null, 'Parameters'), h('div', { class: 'sliders' }, controls),
          P0.hidden ? null : h('div', { class: 'toggles', style: { marginTop: '10px' } },
            toggle(' Mark \u03c4, 2\u03c4, 3\u03c4, 5\u03c4', st.showMarks, v => api.set({ showMarks: v }), 'fo-marks'),
            toggle(' Show initial slope', st.showTangent, v => api.set({ showTangent: v }), 'fo-tan'))),
        P0.hidden ? null : h('div', { class: 'panel' }, h('h2', null, 'Numbers'), readout(facts))),
      h('div', { class: 'panel' },
        h('h2', null, `Step response: ${P0.name}`),
        linePlot(series, {
          id: 'fo-plot', x: [0, tEnd * tk], y: [0, Math.max(yf, 1e-9) * 1.12], height: 300,
          xLabel: `time (${tUnit})`, yLabel: `${P0.name} (${P0.unit})`,
          hlines: P0.hidden ? [] : [{ y: yf, label: 'final value' }],
          vlines: [{ x: t * tk, color: 'var(--muted)' }], marks,
          aria: `Step response of the ${P0.name}`,
        }),
        h('div', { class: 'controls' },
          slider({ label: 'Time cursor', unit: tUnit, value: Number((t * tk).toPrecision(6)), min: 0, max: Number((tEnd * tk).toPrecision(6)), step: P0.hidden ? 0.005 : Number((tEnd * tk / 600).toPrecision(2)), key: 'fo-t', onChange: v => api.set({ t: v / tk }) }),
          h('span', { class: 'mono' }, `${P0.name} = ${fmt(yAt, 4)} ${P0.unit}`))));
  },

  check(st) {
    if (st.plant !== 'mystery') return { pass: false, msg: 'Choose the Mystery box.' };
    const m = mystery(st.mk);
    const K = Number(st.guessK), tau = Number(st.guessTau);
    if (!st.guessK.trim() || !st.guessTau.trim()) return { pass: false, msg: 'Type your K and \u03c4.' };
    if (!Number.isFinite(K) || !Number.isFinite(tau)) return { pass: false, msg: 'K and \u03c4 must be numbers (use a decimal point).' };
    const kOk = Math.abs(K / m.K - 1) <= 0.05, tOk = Math.abs(tau / m.tau - 1) <= 0.05;
    if (kOk && tOk) return { pass: true, msg: `K = ${m.K}, \u03c4 = ${m.tau} s. The final value gives K; the time to reach 63.2% of the change gives \u03c4.` };
    const bad = [];
    if (!kOk) bad.push(Math.abs(K / (m.K * STEP_V) - 1) <= 0.05 ? `K looks like the final value itself: divide by the ${STEP_V} V step` : 'K is off by more than 5%');
    if (!tOk) bad.push('\u03c4 is off by more than 5%: find when the output reaches 63.2% of its final value');
    return { pass: false, msg: `${bad.join('. ')}.` };
  },

  csv(st) {
    const P0 = plantOf(st);
    const tEnd = P0.hidden ? MYSTERY_END : 6 * P0.p.tau;
    const sim = simulate(P0.p, () => P0.input, { tEnd, dt: tEnd / 6000, points: 600 });
    return `t_s,${P0.name.replace(/ /g, '_')}_${P0.unit}\n${sim.t.map((t, i) => `${t},${sim.y[i] * (P0.scale || 1)}`).join('\n')}\n`;
  },
};
