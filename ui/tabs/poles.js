// SPDX-License-Identifier: GPL-2.0-only
// Tab 9: poles and step response. Drag the poles (and an optional zero) and watch the step response.
import { h } from '../dom.js';
import { slider, segmented, toggle, readout, linePlot, fmt } from '../components.js';
import { sPlane } from '../splane.js';
import { stepResponse, polyMul } from '../../engine/linear.js';
import { stepInfo, overshootFormula } from '../../engine/metrics.js';

const VIEW = [-10, 2, -8, 8];
const SPEC = { os: 5, settle: 1 }; // the challenge
const ZETA_SPEC = 0.69, SIGMA_SPEC = 4; // where the textbook formulas put that spec

const clampRe = v => Math.min(VIEW[1], Math.max(VIEW[0], Number(v.toFixed(2))));
const clampIm = v => Math.min(VIEW[3], Math.max(0, Number(Math.abs(v).toFixed(2))));

/** The system for the current poles and zero, scaled to a steady-state gain of 1 when it is stable. */
function system(st) {
  const den = st.mode === 'pair' ? [1, -2 * st.re, st.re * st.re + st.im * st.im] : polyMul([1, -st.r1], [1, -st.r2]);
  const d0 = den.at(-1);
  if (st.zero) {
    // (s - z) scaled so the steady-state gain is 1: num = (d0 / -z) (s - z)
    const k = st.z !== 0 ? d0 / -st.z : 1;
    return { num: [k, -k * st.z], den };
  }
  return { num: [d0 !== 0 ? d0 : 1], den };
}

function horizon(st) {
  const sigmas = (st.mode === 'pair' ? [st.re] : [st.r1, st.r2]).map(v => -v);
  const slowest = Math.min(...sigmas);
  if (slowest <= 0.05) return 8;
  return Math.min(8, Math.max(1.5, 6 / slowest));
}

export default {
  limits: { mode: ['pair', 'real'], re: [VIEW[0], VIEW[1]], im: [0, VIEW[3]], r1: [VIEW[0], VIEW[1]], r2: [VIEW[0], VIEW[1]], z: [VIEW[0], VIEW[1]] },

  defaults: () => ({ mode: 'pair', re: -1, im: 4, r1: -1, r2: -4, zero: false, z: -3, region: true }),

  render(root, st, api) {
    const tf = system(st);
    const T = horizon(st);
    const resp = stepResponse(tf, T, 1500);
    const stable = st.mode === 'pair' ? st.re < 0 : st.r1 < 0 && st.r2 < 0;
    const info = stable ? stepInfo(resp.t, resp.y, { y0: 0, yf: 1 }) : null;
    const poles = st.mode === 'pair' ? [[st.re, st.im], [st.re, -st.im]] : [[st.r1, 0], [st.r2, 0]];
    const wn = st.mode === 'pair' ? Math.hypot(st.re, st.im) : null;
    const zeta = st.mode === 'pair' && wn > 0 ? -st.re / wn : null;
    const handles = st.mode === 'pair' ? [{ id: 'p', re: st.re, im: st.im, kind: 'pole' }] : [{ id: 'r1', re: st.r1, im: 0, kind: 'pole' }, { id: 'r2', re: st.r2, im: 0, kind: 'pole' }];
    if (st.zero) handles.push({ id: 'z', re: st.z, im: 0, kind: 'zero' });
    const onDrag = (id, re, im) => {
      if (id === 'p') api.set({ re: clampRe(re), im: clampIm(im) });
      else if (id === 'z') api.set({ z: clampRe(re) });
      else api.set({ [id]: clampRe(re) });
    };
    const fin = resp.y.filter(Number.isFinite);
    const yHi = Math.min(4, Math.max(1.3, 1.08 * Math.max(...fin))), yLo = Math.max(-2, Math.min(0, 1.08 * Math.min(...fin)));

    root.append(
      h('div', { class: 'controls' }, h('span', null, 'Poles'),
        segmented([['pair', 'Complex pair'], ['real', 'Two real poles']], st.mode, v => api.set({ mode: v }), 'po-mode'),
        toggle(' Add a zero', st.zero, v => api.set({ zero: v }), 'po-zero'),
        toggle(' Shade the challenge region', st.region, v => api.set({ region: v }), 'po-region')),
      h('div', { class: 'row' },
        h('div', { class: 'panel' },
          h('h2', null, 's-plane: drag the orange markers'),
          sPlane({ view: VIEW, poles, zeros: st.zero ? [[st.z, 0]] : [], handles, onDrag, region: st.region ? { zetaMin: ZETA_SPEC, sigmaMin: SIGMA_SPEC } : null, label: `Poles at ${poles.map(p => `${fmt(p[0])}${p[1] ? ` \u00b1 ${fmt(Math.abs(p[1]))}j` : ''}`).filter((v, i, a) => a.indexOf(v) === i).join(' and ')}` }),
          h('div', { class: 'sliders' }, st.mode === 'pair'
            ? [slider({ label: 'Real part \u03c3', value: st.re, min: VIEW[0], max: VIEW[1], step: 0.05, key: 'po-re', onChange: v => api.set({ re: v }) }),
              slider({ label: 'Imaginary part \u03c9d', value: st.im, min: 0, max: VIEW[3], step: 0.05, key: 'po-im', onChange: v => api.set({ im: v }) })]
            : [slider({ label: 'Pole 1', value: st.r1, min: VIEW[0], max: VIEW[1], step: 0.05, key: 'po-r1', onChange: v => api.set({ r1: v }) }),
              slider({ label: 'Pole 2', value: st.r2, min: VIEW[0], max: VIEW[1], step: 0.05, key: 'po-r2', onChange: v => api.set({ r2: v }) })],
          st.zero ? slider({ label: 'Zero', value: st.z, min: VIEW[0], max: VIEW[1], step: 0.05, key: 'po-z', onChange: v => api.set({ z: v }) }) : null)),
        h('div', { class: 'panel grow' },
          h('h2', null, 'Numbers'),
          readout([
            ['Poles', poles.filter((p, i) => st.mode === 'real' || i === 0).map(p => `${fmt(p[0])}${p[1] ? ` \u00b1 ${fmt(Math.abs(p[1]))}j` : ''}`).join(', ')],
            ...(zeta !== null ? [['\u03c9n = |p|, \u03b6 = \u2212\u03c3/|p|', `${fmt(wn)} rad/s, ${fmt(zeta)}`], ['Overshoot, formula', `${fmt(overshootFormula(Math.max(0, zeta)))}%`]] : []),
            ['Overshoot, measured', stable ? `${fmt(info.overshoot)}%` : '\u2014 (unstable)'],
            ['Settling (2%), measured', stable ? (info.settling === null ? 'beyond the plot' : `${fmt(info.settling)} s`) : '\u2014'],
            ['Settling, estimate 4/\u03c3', stable ? `${fmt(4 / Math.min(...poles.map(p => -p[0])))} s` : '\u2014'],
          ]),
          stable ? null : h('p', { class: 'err' }, 'A pole on or right of the imaginary axis: the response never settles.'))),
      h('div', { class: 'panel' },
        h('h2', null, 'Step response'),
        linePlot([{ pts: resp.t.map((t, i) => [t, resp.y[i]]).filter(p => Number.isFinite(p[1])), color: 'var(--s1)', label: 'output' }], {
          id: 'po-y', x: [0, T], y: [yLo, yHi], height: 260, xLabel: 'time (s)', hlines: [{ y: 1, label: 'final value' }],
          bands: [{ y0: 0.98, y1: 1.02, color: 'var(--s3)' }], vlines: info?.settling ? [{ x: info.settling, label: 'settled', color: 'var(--s3)' }] : [], aria: 'Step response',
        })));
  },

  check(st) {
    if (st.mode !== 'pair' || st.zero) return { pass: false, msg: 'Use a complex pair, with no zero.' };
    if (st.re >= 0) return { pass: false, msg: 'Unstable: move the poles to the left half-plane.' };
    const tf = system(st);
    const r = stepResponse(tf, horizon(st), 1500);
    const info = stepInfo(r.t, r.y, { y0: 0, yf: 1 });
    const osOk = info.overshoot <= SPEC.os, stOk = info.settling !== null && info.settling <= SPEC.settle;
    if (osOk && stOk) return { pass: true, msg: `${fmt(info.overshoot)}% overshoot, settled in ${fmt(info.settling)} s. Damping (the angle) sets the overshoot; distance left of the axis sets the settling time.` };
    if (!osOk) return { pass: false, msg: `${fmt(info.overshoot)}% overshoot: turn the poles towards the real axis (more damping).` };
    return { pass: false, msg: `Settling takes ${info.settling === null ? 'too long' : `${fmt(info.settling)} s`}: move the poles further left.` };
  },

  csv(st) {
    const r = stepResponse(system(st), horizon(st), 600);
    return 't_s,output\n' + r.t.map((t, i) => `${t},${r.y[i]}`).join('\n') + '\n';
  },
};
