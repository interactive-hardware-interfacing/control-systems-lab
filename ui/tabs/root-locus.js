// SPDX-License-Identifier: GPL-2.0-only
// Tab 10: root locus. Where the closed-loop poles go as the gain K rises.
import { h } from '../dom.js';
import { slider, segmented, toggle, readout, linePlot, fmt } from '../components.js';
import { sPlane } from '../splane.js';
import { roots, closeLoop, stepResponse, polyMul } from '../../engine/linear.js';
import { stepInfo } from '../../engine/metrics.js';
import { MOTOR, motorSpeedPoly } from '../../engine/plants.js';

export const LOOPS = {
  triple: { name: '1 / (s (s+2)(s+5))', tf: { num: [1], den: polyMul([1, 0], polyMul([1, 2], [1, 5])) }, K: [0.5, 500], view: [-9, 3, -7, 7] },
  zero: { name: '(s+1) / (s (s+3)(s+6))', tf: { num: [1, 1], den: polyMul([1, 0], polyMul([1, 3], [1, 6])) }, K: [0.5, 500], view: [-9, 3, -7, 7] },
  motor: { name: 'motor speed (tab 5)', tf: motorSpeedPoly(MOTOR), K: [0.005, 5], view: [-450, 60, -260, 260], unit: 'V per rad/s' },
};
const GOAL = { loop: 'triple', zeta: 0.5, tol: 0.02 };

const cache = new Map();
function locus(id) {
  if (!cache.has(id)) {
    const L = LOOPS[id], [k0, k1] = L.K, dots = [];
    for (let i = 0; i <= 500; i++) dots.push(...roots(closeLoop(L.tf, k0 * (k1 / k0) ** (i / 500)).den));
    // the gain where the locus crosses into the right half-plane, by bisection on stability
    const unstable = K => roots(closeLoop(L.tf, K).den).some(p => p[0] > 0);
    let kc = null;
    if (unstable(k1 * 10)) { let a = k0 / 10, b = k1 * 10; for (let i = 0; i < 100; i++) { const m = Math.sqrt(a * b); if (unstable(m)) b = m; else a = m; } kc = Math.sqrt(a * b); }
    cache.set(id, { dots, kc });
  }
  return cache.get(id);
}

/** The closed-loop poles at K, and the dominant complex pair (the one nearest the imaginary axis). */
export function closedLoop(id, K) {
  const p = roots(closeLoop(LOOPS[id].tf, K).den);
  const complex = p.filter(q => q[1] > 1e-9).sort((a, b) => b[0] - a[0]);
  const dom = complex[0] || null;
  return { poles: p, dominant: dom, zeta: dom ? -dom[0] / Math.hypot(dom[0], dom[1]) : null };
}

export default {
  limits: { loop: Object.keys(LOOPS) },
  // the gain's range depends on the loop
  sanitize: st => ({ ...st, k: Math.min(LOOPS[st.loop].K[1], Math.max(LOOPS[st.loop].K[0], st.k)) }),

  defaults: () => ({ loop: 'triple', k: 5, zetaLine: true }),

  render(root, st, api) {
    const id = LOOPS[st.loop] ? st.loop : 'triple';
    const L = LOOPS[id];
    const K = Math.min(L.K[1], Math.max(L.K[0], st.k));
    const { dots, kc } = locus(id);
    const cl = closedLoop(id, K);
    const stable = cl.poles.every(p => p[0] < 0);
    const ol = roots(L.tf.den), zs = roots(L.tf.num);
    const cltf = closeLoop(L.tf, K);
    const slowest = Math.min(...cl.poles.map(p => -p[0]).filter(v => v > 1e-6));
    const T = stable ? Math.min(60, Math.max(0.02, 8 / slowest)) : 10 / Math.max(...ol.map(p => Math.hypot(p[0], p[1])), 1);
    const resp = stepResponse(cltf, T, 1500);
    const fin = resp.y.filter(Number.isFinite);
    const yf = cltf.num.at(-1) / cltf.den.at(-1);
    const info = stable ? stepInfo(resp.t, resp.y, { y0: 0, yf }) : null;
    root.append(
      h('div', { class: 'controls' }, h('span', null, 'Loop gain K times'),
        segmented(Object.entries(LOOPS).map(([k, v]) => [k, v.name]), id, v => api.set({ loop: v, k: v === 'motor' ? 0.2 : 5 }), 'rl-loop'),
        toggle(' Show \u03b6 = 0.5 lines', st.zetaLine, v => api.set({ zetaLine: v }), 'rl-zeta')),
      h('div', { class: 'row' },
        h('div', { class: 'panel' },
          h('h2', null, 'Root locus'),
          sPlane({ view: L.view, poles: ol, zeros: zs, dots, highlight: cl.poles, zetaLines: st.zetaLine ? [0.5] : [], label: `Root locus; closed-loop poles at K = ${fmt(K)}` }),
          slider({ label: 'Gain K', unit: L.unit || '', value: K, min: L.K[0], max: L.K[1], step: L.K[0] / 50, log: true, key: 'rl-k', onChange: v => api.set({ k: v }) }),
          h('p', { class: 'hint', style: { maxWidth: '52ch' } }, 'Blue dots: every closed-loop pole for every gain. \u00d7 open-loop poles, \u25cb zeros, orange squares: the closed-loop poles at this K. The locus starts at the poles (K small) and ends at the zeros or runs off to infinity.')),
        h('div', { class: 'panel grow' },
          h('h2', null, 'At this gain'),
          readout([
            ['Closed-loop poles', cl.poles.map(p => `${fmt(p[0])}${Math.abs(p[1]) > 1e-9 ? `${p[1] > 0 ? '+' : '\u2212'}${fmt(Math.abs(p[1]))}j` : ''}`).join(', ')],
            ['Dominant pair damping \u03b6', cl.zeta === null ? 'no complex pair' : fmt(cl.zeta)],
            ['Overshoot', stable ? `${fmt(info.overshoot)}%` : '\u2014'],
            ['Unstable above', kc === null ? 'never, for any gain' : `K = ${fmt(kc, 4)}`],
          ]),
          stable ? null : h('p', { class: 'err' }, 'Closed-loop poles in the right half-plane: unstable.'),
          id === 'motor' ? h('p', { class: 'hint' }, 'The same loop as tab 5: the crossing gain here is the Routh critical gain there.') : null)),
      h('div', { class: 'panel' },
        h('h2', null, 'Closed-loop step response'),
        linePlot([{ pts: resp.t.map((t, i) => [t, resp.y[i]]).filter(p => Number.isFinite(p[1])), color: 'var(--s1)', label: 'output' }], {
          id: 'rl-y', x: [0, T], y: [Math.max(-2, Math.min(0, ...fin)), Math.min(3, Math.max(1.3 * Math.max(yf, 0.1), ...fin))], height: 240, xLabel: 'time (s)',
          hlines: stable ? [{ y: yf, label: 'final value' }] : [], aria: 'Closed-loop step response',
        })));
  },

  check(st) {
    if (st.loop !== GOAL.loop) return { pass: false, msg: 'Choose 1 / (s (s+2)(s+5)).' };
    const { zeta } = closedLoop(st.loop, st.k);
    if (zeta === null) return { pass: false, msg: 'No complex pair yet: the poles are still on the real axis. Raise K.' };
    if (Math.abs(zeta - GOAL.zeta) <= GOAL.tol) return { pass: true, msg: `K = ${fmt(st.k, 4)}: the dominant pair has \u03b6 = ${fmt(zeta)}, on the 0.5 line. A pure second-order pair with that damping overshoots 16%; the third pole changes it a little.` };
    return { pass: false, msg: `\u03b6 = ${fmt(zeta)}: ${zeta > GOAL.zeta ? 'raise' : 'lower'} K to reach the \u03b6 = 0.5 line.` };
  },

  csv(st) {
    const { poles } = closedLoop(st.loop, st.k);
    return 're,im\n' + poles.map(p => `${p[0]},${p[1]}`).join('\n') + '\n';
  },
};
