// SPDX-License-Identifier: GPL-2.0-only
// Tab 12: state space. A 2-by-2 phase portrait whose eigenvalues are the poles, then full state
// feedback on the cart-pole, placing all four poles at once.
import { h, s } from '../dom.js';
import { slider, segmented, readout, linePlot, fmt } from '../components.js';
import { sPlane } from '../splane.js';
import { eig, M } from '../../engine/linear.js';
import { rk4Step, sampleAt } from '../../engine/sim.js';
import * as S from '../../engine/scenarios.js';
import { CARTPOLE, cartPoleLinear } from '../../engine/plants.js';

const X0 = 0.5, T0 = 8; // challenge start: cart 0.5 m off centre, pole 8 degrees over
const GOAL = { by: 4, cart: 0.01, angle: 0.5 };

function classify(ev) {
  const [a, b] = ev;
  const tiny = 1e-9;
  if (Math.abs(a[1]) > tiny) {
    if (Math.abs(a[0]) < tiny) return 'centre: closed orbits, it circles for ever';
    return a[0] < 0 ? 'stable spiral: it circles inwards' : 'unstable spiral: it circles outwards';
  }
  if (a[0] < -tiny && b[0] < -tiny) return 'stable node: every path heads straight in';
  if (a[0] > tiny && b[0] > tiny) return 'unstable node: every path heads out';
  if (a[0] * b[0] < 0) return 'saddle: in along one direction, out along the other';
  return 'a zero eigenvalue: a whole line of resting points';
}

function portrait(A) {
  const W = 360, H = 360, R = 2;
  const X = x => ((x + R) / (2 * R)) * W, Y = y => H - ((y + R) / (2 * R)) * H;
  const els = [s('line', { x1: 0, x2: W, y1: Y(0), y2: Y(0), stroke: 'var(--muted)' }), s('line', { x1: X(0), x2: X(0), y1: 0, y2: H, stroke: 'var(--muted)' })];
  for (let i = -6; i <= 6; i++) for (let j = -6; j <= 6; j++) {
    const x = (i / 6) * R * 0.95, y = (j / 6) * R * 0.95;
    const [dx, dy] = M.vec(A, [x, y]);
    const n = Math.hypot(dx, dy);
    if (n < 1e-9) continue;
    const L = 0.11 * R;
    const ex = x + (dx / n) * L, ey = y + (dy / n) * L;
    els.push(s('line', { x1: X(x), y1: Y(y), x2: X(ex), y2: Y(ey), stroke: 'var(--line)', 'stroke-width': 1.3 }));
    els.push(s('circle', { cx: X(ex), cy: Y(ey), r: 1.6, fill: 'var(--muted)' }));
  }
  const f = (t, x) => M.vec(A, x);
  for (let k = 0; k < 10; k++) {
    const th = (2 * Math.PI * k) / 10 + 0.3;
    let x = [1.8 * Math.cos(th), 1.8 * Math.sin(th)];
    const pts = [x];
    for (let n = 0; n < 600; n++) {
      x = rk4Step(f, 0, x, 0, 0.01);
      if (!x.every(Number.isFinite) || Math.hypot(x[0], x[1]) > 4 * R) break;
      pts.push(x);
    }
    els.push(s('polyline', { points: pts.map(p => `${X(p[0]).toFixed(1)},${Y(p[1]).toFixed(1)}`).join(' '), fill: 'none', stroke: 'var(--s1)', 'stroke-width': 1.6 }));
    els.push(s('circle', { cx: X(pts[0][0]), cy: Y(pts[0][1]), r: 3, fill: 'var(--s1)' }));
  }
  return s('svg', { class: 'anim', viewBox: `0 0 ${W} ${H}`, style: 'max-height:360px', role: 'img', 'aria-label': 'Phase portrait: arrows show where each state moves; blue paths start at the dots' },
    s('defs', null, s('clipPath', { id: 'ss-clip' }, s('rect', { x: 0, y: 0, width: W, height: H }))), s('g', { 'clip-path': 'url(#ss-clip)' }, els),
    s('text', { x: W - 6, y: Y(0) - 6, 'text-anchor': 'end' }, 'x\u2081'), s('text', { x: X(0) + 6, y: 14 }, 'x\u2082'));
}

function cartPicture(sim, t) {
  const W = 300, H = 170, deg = Math.PI / 180;
  const th = sampleAt(sim.t, sim.angle, t) * deg, x = sampleAt(sim.t, sim.cart, t);
  const cx = W / 2 + Math.max(-130, Math.min(130, x * 120)), cy = 135, L = 95;
  return s('svg', { class: 'anim', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Cart at ${fmt(x)} m, pole at ${fmt(th / deg)} degrees` },
    s('line', { x1: 0, x2: W, y1: cy + 14, y2: cy + 14, stroke: 'var(--muted)' }),
    s('line', { x1: W / 2, x2: W / 2, y1: cy + 8, y2: cy + 22, stroke: 'var(--s3)', 'stroke-width': 2 }),
    s('rect', { x: cx - 24, y: cy - 6, width: 48, height: 18, rx: 3, fill: 'var(--s1)' }),
    s('line', { x1: cx, y1: cy, x2: cx + L * Math.sin(th), y2: cy - L * Math.cos(th), stroke: 'var(--s2)', 'stroke-width': 6, 'stroke-linecap': 'round' }),
    s('text', { x: 6, y: 16 }, `t = ${t.toFixed(2)} s`));
}

let fbCache = { key: '', val: null };
function feedback(w) {
  if (fbCache.key !== String(w)) {
    const sim = S.stateFeedbackRun({ w, x0: X0, theta0Deg: T0, tEnd: 6 });
    const up = sim.angle.every(v => Number.isFinite(v) && Math.abs(v) < 45);
    const late = i => sim.t[i] >= GOAL.by;
    const cartLate = Math.max(...sim.cart.map((v, i) => (late(i) ? Math.abs(v) : 0)));
    const angLate = Math.max(...sim.angle.map((v, i) => (late(i) ? Math.abs(v) : 0)));
    const peak = Math.max(...sim.force.map(Math.abs));
    fbCache = { key: String(w), val: { sim, up, cartLate, angLate, peak } };
  }
  return fbCache.val;
}

export default {
  limits: { part: ['portrait', 'feedback'], a: [-5, 5], b: [-5, 5], c: [-5, 5], d: [-5, 5], w: [1, 10], t: [0, 6] },

  defaults: () => ({ part: 'portrait', a: 0, b: 1, c: -2, d: -0.5, w: 2, t: 1 }),

  render(root, st, api) {
    const tabs = h('div', { class: 'controls' }, h('span', null, 'Part'),
      segmented([['portrait', 'Phase portrait'], ['feedback', 'State feedback on the cart-pole']], st.part, v => api.set({ part: v }), 'ss-part'));
    if (st.part !== 'feedback') {
      const A = [[st.a, st.b], [st.c, st.d]];
      const ev = eig(A);
      const tr = st.a + st.d, det = st.a * st.d - st.b * st.c;
      const sl = (k, label) => slider({ label, value: st[k], min: -5, max: 5, step: 0.1, key: `ss-${k}`, onChange: v => api.set({ [k]: v }) });
      root.append(tabs,
        h('div', { class: 'row' },
          h('div', { class: 'panel' }, h('h2', null, 'x\u2032 = A x'), portrait(A)),
          h('div', { class: 'panel grow' },
            h('h2', null, 'The matrix A'),
            h('div', { class: 'sliders' }, sl('a', 'a (row 1, col 1)'), sl('b', 'b (row 1, col 2)'), sl('c', 'c (row 2, col 1)'), sl('d', 'd (row 2, col 2)')),
            readout([
              ['A', `[[${fmt(st.a)}, ${fmt(st.b)}], [${fmt(st.c)}, ${fmt(st.d)}]]`],
              ['Eigenvalues (the poles)', ev.map(p => `${fmt(p[0])}${Math.abs(p[1]) > 1e-9 ? `${p[1] > 0 ? '+' : '\u2212'}${fmt(Math.abs(p[1]))}j` : ''}`).join(', ')],
              ['Trace, determinant', `${fmt(tr)}, ${fmt(det)}`],
              ['Behaviour', classify(ev)],
            ]),
            sPlane({ view: [-6, 6, -6, 6], width: 260, height: 220, poles: ev, label: 'Eigenvalues of A in the s-plane' }),
            h('p', { class: 'hint' }, 'Every second-order system from tab 3 is one of these: the mass-spring-damper is a = 0, b = 1, c = \u2212k/m, d = \u2212c/m. Stable exactly when both eigenvalues are left of the imaginary axis: trace < 0 and determinant > 0.'))));
      return;
    }
    const r = feedback(st.w);
    const { sim } = r;
    const t = Math.min(6, Math.max(0, st.t));
    const poles = S.butterworth4(st.w);
    const { A } = cartPoleLinear(CARTPOLE);
    const open = eig(A);
    root.append(tabs,
      h('div', { class: 'row' },
        h('div', { class: 'panel grow' },
          h('h2', null, 'F = \u2212K x, with x = [cart position, cart speed, pole angle, pole angular speed]'),
          slider({ label: 'Closed-loop pole radius', unit: 'rad/s', value: st.w, min: 1, max: 10, step: 0.1, key: 'ss-w', onChange: v => api.set({ w: v }) }),
          readout([
            ['Placed poles', poles.filter(p => p[1] > 0).map(p => `${fmt(p[0])} \u00b1 ${fmt(p[1])}j`).join(', ')],
            ['Gains K (Ackermann)', sim.K.map(k => fmt(k, 4)).join(', ')],
            ['Open-loop poles', open.map(p => fmt(Math.abs(p[0]) < 1e-9 ? 0 : p[0])).join(', ')],
            ['Peak force', `${fmt(r.peak)} N (limit ${CARTPOLE.Fmax} N)`],
          ]),
          h('p', { class: 'hint' }, `The four poles sit evenly on a circle of this radius (a Butterworth pattern), so one number sets how fast the whole loop is. Ackermann's formula turns them into gains for the model linearized about upright; the run uses the full nonlinear cart-pole from tab 8, starting ${X0} m off centre and ${T0}\u00b0 over.`)),
        h('div', { class: 'panel' },
          h('h2', null, 'Poles'),
          sPlane({ view: [-11, 6, -10, 10], width: 260, height: 240, poles: open, highlight: poles, label: 'Open-loop poles (crosses) and placed poles (squares)' }),
          h('p', { class: 'hint', style: { maxWidth: '30ch' } }, '\u00d7 open loop (one unstable, two at the origin); orange: placed.'))),
      h('div', { class: 'panel' }, h('h2', null, 'Now'), cartPicture(sim, t),
        slider({ label: 'Time', unit: 's', value: t, min: 0, max: 6, step: 0.01, key: 'ss-t', onChange: v => api.set({ t: v }) })),
      h('div', { class: 'panel' },
        h('h2', null, 'Response'),
        linePlot([{ pts: sim.t.map((tt, i) => [tt, sim.cart[i]]), color: 'var(--s1)', label: 'cart position (m)' }], {
          id: 'ss-x', x: [0, 6], y: [Math.min(-0.2, ...sim.cart.filter(Number.isFinite)) * 1.1, Math.max(0.6, ...sim.cart.filter(Number.isFinite)) * 1.1], height: 190, xLabel: 'time (s)',
          bands: [{ y0: -GOAL.cart, y1: GOAL.cart, color: 'var(--s3)' }], vlines: [{ x: GOAL.by, label: `${GOAL.by} s`, color: 'var(--line)' }, { x: t, color: 'var(--muted)' }], aria: 'Cart position' }),
        linePlot([{ pts: sim.t.map((tt, i) => [tt, sim.angle[i]]), color: 'var(--s2)', label: 'pole angle (\u00b0)' }], {
          id: 'ss-a', x: [0, 6], y: (s => [-s, s])(Math.min(45, 1.1 * Math.max(10, ...sim.angle.map(Math.abs).filter(Number.isFinite)))), height: 190, xLabel: 'time (s)',
          bands: [{ y0: -GOAL.angle, y1: GOAL.angle, color: 'var(--s3)' }], vlines: [{ x: GOAL.by, color: 'var(--line)' }, { x: t, color: 'var(--muted)' }], aria: 'Pole angle' }),
        linePlot([{ pts: sim.t.map((tt, i) => [tt, sim.force[i]]), color: 'var(--s4)', label: 'force (N)', width: 1.3 }], {
          id: 'ss-f', x: [0, 6], y: [-22, 22], height: 150, xLabel: 'time (s)', hlines: [{ y: CARTPOLE.Fmax, color: 'var(--bad)' }, { y: -CARTPOLE.Fmax, color: 'var(--bad)' }], aria: 'Force on the cart',
        })));
  },

  check(st) {
    if (st.part !== 'feedback') return { pass: false, msg: 'Open "State feedback on the cart-pole".' };
    const r = feedback(st.w);
    if (!r.up) return { pass: false, msg: 'The pole fell over.' };
    if (r.peak >= CARTPOLE.Fmax - 1e-9) return { pass: false, msg: `The force hits the ${CARTPOLE.Fmax} N limit: the poles are too fast for this motor. Lower the radius.` };
    if (r.cartLate > GOAL.cart || r.angLate > GOAL.angle) return { pass: false, msg: `After ${GOAL.by} s the cart is still up to ${fmt(r.cartLate * 100)} cm from centre: the poles are too slow. Raise the radius.` };
    return { pass: true, msg: `Radius ${st.w} rad/s: back to centre and upright by ${GOAL.by} s with at most ${fmt(r.peak)} N. Feedback on all four states does what angle-only PID in tab 8 could not: it holds the cart too.` };
  },

  csv(st) {
    if (st.part !== 'feedback') return 'x1,x2 (portrait only: nothing to export)\n';
    const { sim } = feedback(st.w);
    return 't_s,cart_m,angle_deg,force_N\n' + sim.t.map((t, i) => [t.toFixed(4), sim.cart[i], sim.angle[i], sim.force[i]].join(',')).join('\n') + '\n';
  },
};
