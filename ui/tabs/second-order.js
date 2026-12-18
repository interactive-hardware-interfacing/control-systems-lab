// SPDX-License-Identifier: GPL-2.0-only
// Tab 3: second-order systems. A mass-spring-damper and a series RLC circuit: the same equation,
// characterized by the natural frequency wn and the damping ratio zeta.
import { h, s } from '../dom.js';
import { slider, segmented, toggle, readout, linePlot, fmt, fmtSI } from '../components.js';
import { simulate } from '../../engine/sim.js';
import * as P from '../../engine/plants.js';
import { stepInfo, overshootFormula } from '../../engine/metrics.js';

const SPEC = { m: 1, k: 25, overshoot: 5, settling: 1.0 }; // the challenge

function build(st) {
  if (st.plant === 'msd') {
    const p = P.massSpringDamper({ m: st.m, c: st.c, k: st.k });
    return { p, input: st.F, name: 'position', unit: 'm', inName: `${st.F} N force step` };
  }
  const p = P.seriesRLC({ R: st.R, L: st.L * 1e-3, C: st.C * 1e-6 });
  return { p, input: st.V, name: 'capacitor voltage', unit: 'V', inName: `${st.V} V step` };
}

// How long to simulate: long enough to settle (or to show several cycles if it barely decays).
function horizon(p) {
  const { wn, zeta } = p;
  if (zeta >= 1) { const slow = wn * (zeta - Math.sqrt(zeta * zeta - 1)); return Math.min(8 / slow, 400 / wn); }
  const decay = zeta > 0 ? 6 / (zeta * wn) : Infinity;
  return Math.min(Math.max(decay, 4 * Math.PI / wn), 16 * Math.PI / wn);
}

// RK4 is only stable for steps shorter than about 2.8 / |fastest pole|: keep well inside that.
function stepFor(p, tEnd) {
  const fast = p.zeta >= 1 ? p.wn * (p.zeta + Math.sqrt(p.zeta * p.zeta - 1)) : p.wn;
  return Math.min(tEnd / 8000, 0.5 / fast);
}

function poleView(p) {
  const { wn, zeta } = p;
  const W = 260, H = 200, cx = 150, cy = 100;
  const poles = zeta < 1 ? [[-zeta * wn, wn * Math.sqrt(1 - zeta * zeta)], [-zeta * wn, -wn * Math.sqrt(1 - zeta * zeta)]]
    : [[-wn * (zeta - Math.sqrt(zeta * zeta - 1)), 0], [-wn * (zeta + Math.sqrt(zeta * zeta - 1)), 0]];
  const reach = Math.max(wn * 1.15, ...poles.map(q => Math.abs(q[0]) * 1.1));
  const k = 85 / reach; // the farthest pole or the wn circle is 85 px from the origin
  return s('svg', { class: 'anim', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Poles at ${poles.map(q => `${fmt(q[0])} ${q[1] < 0 ? '\u2212' : '+'} ${fmt(Math.abs(q[1]))}j`).join(' and ')}` },
    s('line', { x1: 10, x2: W - 10, y1: cy, y2: cy, stroke: 'var(--line)' }),
    s('line', { x1: cx, x2: cx, y1: 10, y2: H - 10, stroke: 'var(--line)' }),
    s('circle', { cx, cy, r: wn * k, fill: 'none', stroke: 'var(--line)', 'stroke-dasharray': '4 3' }),
    s('text', { x: W - 14, y: cy - 6, 'text-anchor': 'end' }, 'Re'), s('text', { x: cx + 6, y: 20 }, 'Im'),
    poles.map(([re, im]) => s('g', { transform: `translate(${cx + re * k} ${cy - im * k})` },
      s('line', { x1: -6, x2: 6, y1: -6, y2: 6, stroke: 'var(--s2)', 'stroke-width': 2.5 }),
      s('line', { x1: -6, x2: 6, y1: 6, y2: -6, stroke: 'var(--s2)', 'stroke-width': 2.5 }))),
    s('text', { x: 10, y: H - 8 }, `|s| = \u03c9n circle`));
}

export default {
  limits: { plant: ['msd', 'rlc'], m: [0.1, 10], c: [0, 40], k: [1, 200], F: [1, 100], R: [0, 200], L: [1, 1000], C: [1, 1000], V: [0.5, 12] },

  defaults: () => ({ plant: 'msd', m: 1, c: 2, k: 25, F: 25, R: 20, L: 100, C: 100, V: 1, envelope: false }),

  render(root, st, api) {
    const B = build(st);
    const { wn, zeta } = B.p;
    const tEnd = horizon(B.p);
    const sim = simulate(B.p, () => B.input, { tEnd, dt: stepFor(B.p, tEnd), points: 1600 });
    const yf = B.p.gain * B.input;
    const info = stepInfo(sim.t, sim.y, { y0: 0, yf });
    const kind = zeta === 0 ? 'undamped' : zeta < 1 ? 'underdamped' : zeta === 1 ? 'critically damped' : 'overdamped';
    const ms = tEnd < 0.2;
    const tk = ms ? 1e3 : 1, tUnit = ms ? 'ms' : 's';
    const yMax = Math.max(yf * 1.1, ...sim.y) * 1.05;
    const yMin = Math.min(0, ...sim.y);
    const series = [{ pts: sim.t.map((t, i) => [t * tk, sim.y[i]]), color: 'var(--s1)', label: B.name }];
    if (st.envelope && zeta > 0 && zeta < 1) {
      const env = sign => sim.t.filter((_, i) => i % 8 === 0).map(t => [t * tk, yf * (1 + sign * Math.exp(-zeta * wn * t) / Math.sqrt(1 - zeta * zeta))]);
      series.push({ pts: env(1), color: 'var(--s4)', dash: '5 4', label: 'decay envelope' }, { pts: env(-1), color: 'var(--s4)', dash: '5 4' });
    }
    const marks = [];
    if (info.overshoot > 0.01) marks.push({ x: info.peakTime * tk, y: info.peak, label: `peak ${fmt(info.overshoot)}% over`, color: 'var(--s2)' });

    const sliders = st.plant === 'msd'
      ? [slider({ label: 'Mass m', unit: 'kg', value: st.m, min: 0.1, max: 10, step: 0.1, log: true, key: 'so-m', onChange: v => api.set({ m: v }) }),
        slider({ label: 'Damping c', unit: 'N\u00b7s/m', value: st.c, min: 0, max: 40, step: 0.1, key: 'so-c', onChange: v => api.set({ c: v }) }),
        slider({ label: 'Spring k', unit: 'N/m', value: st.k, min: 1, max: 200, step: 1, key: 'so-k', onChange: v => api.set({ k: v }) }),
        slider({ label: 'Force step F', unit: 'N', value: st.F, min: 1, max: 100, step: 1, key: 'so-F', onChange: v => api.set({ F: v }) })]
      : [slider({ label: 'Resistance R', unit: '\u03a9', value: st.R, min: 0, max: 200, step: 0.5, key: 'so-R', onChange: v => api.set({ R: v }) }),
        slider({ label: 'Inductance L', unit: 'mH', value: st.L, min: 1, max: 1000, step: 1, log: true, key: 'so-L', onChange: v => api.set({ L: v }) }),
        slider({ label: 'Capacitance C', unit: '\u00b5F', value: st.C, min: 1, max: 1000, step: 1, log: true, key: 'so-C', onChange: v => api.set({ C: v }) }),
        slider({ label: 'Voltage step', unit: 'V', value: st.V, min: 0.5, max: 12, step: 0.5, key: 'so-V', onChange: v => api.set({ V: v }) })];

    const formula = st.plant === 'msd'
      ? ['\u03c9n = \u221a(k/m)', '\u03b6 = c / (2\u221a(k m))']
      : ['\u03c9n = 1/\u221a(L C)', '\u03b6 = (R/2)\u221a(C/L)'];

    root.append(
      h('div', { class: 'controls' }, h('span', null, 'System'),
        segmented([['msd', 'Mass-spring-damper'], ['rlc', 'Series RLC']], st.plant, v => api.set({ plant: v }), 'so-plant')),
      h('div', { class: 'row' },
        h('div', { class: 'panel grow' }, h('h2', null, 'Parameters'), h('div', { class: 'sliders' }, sliders),
          h('div', { class: 'toggles', style: { marginTop: '10px' } }, toggle(' Show the decay envelope', st.envelope, v => api.set({ envelope: v }), 'so-env'))),
        h('div', { class: 'panel' }, h('h2', null, 'Poles'), poleView(B.p),
          h('p', { class: 'hint', style: { maxWidth: '26ch' } }, 'Left of the axis is stable. Height is the ringing frequency; distance left is the decay rate.'))),
      h('div', { class: 'panel' },
        h('h2', null, `Step response: ${B.name}, ${B.inName}`),
        linePlot(series, {
          id: 'so-plot', x: [0, tEnd * tk], y: [yMin, yMax], height: 300, xLabel: `time (${tUnit})`, yLabel: `${B.name} (${B.unit})`,
          hlines: [{ y: yf, label: 'final value' }],
          bands: [{ y0: yf * 0.98, y1: yf * 1.02, color: 'var(--s3)' }],
          vlines: info.settling ? [{ x: info.settling * tk, label: 'settled (2%)', color: 'var(--s3)' }] : [],
          marks, aria: `Step response, ${kind}`,
        })),
      h('div', { class: 'panel' },
        h('h2', null, 'Numbers'),
        h('div', { class: 'row' },
          readout([
            ['Natural frequency \u03c9n', `${formula[0]} = ${fmt(wn)} rad/s`],
            ['Damping ratio \u03b6', `${formula[1]} = ${fmt(zeta)} (${kind})`],
            ['Overshoot, formula', zeta < 1 ? `100 e^(\u2212\u03b6\u03c0/\u221a(1\u2212\u03b6\u00b2)) = ${fmt(overshootFormula(zeta))}%` : '0% (\u03b6 \u2265 1)'],
          ]),
          readout([
            ['Overshoot, measured', `${fmt(info.overshoot)}%`],
            ['Rise time (10\u201390%)', info.rise === null ? '\u2014' : fmtSI(info.rise, 's')],
            ['Peak time', info.overshoot > 0.01 ? fmtSI(info.peakTime, 's') : '\u2014'],
            ['Settling time (2%)', info.settling === null ? 'not within the plot' : fmtSI(info.settling, 's')],
          ]))));
  },

  check(st) {
    if (st.plant !== 'msd' || st.m !== SPEC.m || st.k !== SPEC.k) return { pass: false, msg: `Use the mass-spring-damper with m = ${SPEC.m} kg and k = ${SPEC.k} N/m, then choose c.` };
    const B = build(st);
    const tEnd = horizon(B.p);
    const sim = simulate(B.p, () => B.input, { tEnd, dt: stepFor(B.p, tEnd), points: 1600 });
    const info = stepInfo(sim.t, sim.y, { y0: 0, yf: B.p.gain * B.input });
    const osOk = info.overshoot <= SPEC.overshoot, stOk = info.settling !== null && info.settling <= SPEC.settling;
    if (osOk && stOk) return { pass: true, msg: `c = ${st.c} N\u00b7s/m (\u03b6 = ${fmt(B.p.zeta)}): ${fmt(info.overshoot)}% overshoot, settled in ${fmt(info.settling)} s. A little overshoot settles faster than none at all.` };
    if (!osOk) return { pass: false, msg: `Overshoot ${fmt(info.overshoot)}% is more than ${SPEC.overshoot}%: add damping.` };
    return { pass: false, msg: `Settling takes ${info.settling === null ? 'too long' : `${fmt(info.settling)} s`}, more than ${SPEC.settling} s.${B.p.zeta >= 1 ? ' It is overdamped: try less damping.' : ''}` };
  },

  csv(st) {
    const B = build(st);
    const tEnd = horizon(B.p);
    const sim = simulate(B.p, () => B.input, { tEnd, dt: stepFor(B.p, tEnd), points: 1000 });
    return `t_s,${B.name.replace(/ /g, '_')}_${B.unit}\n${sim.t.map((t, i) => `${t},${sim.y[i]}`).join('\n')}\n`;
  },
};
