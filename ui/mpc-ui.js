// SPDX-License-Identifier: GPL-2.0-only
// Shared view for the MPC tabs: the cart on its track with the plan ahead of it, and plots of what
// happened next to what was planned at a chosen moment.
import { h, s } from './dom.js';
import { linePlot, fmt } from './components.js';
import { sampleAt } from '../engine/sim.js';

/** The plan in force at time t: the last one made at or before t (only one when planning once). */
export function planAt(run, t) {
  let p = run.plans[0];
  for (const q of run.plans) if (q.t <= t + 1e-9) p = q; else break;
  return p;
}

/**
 * Top view of the track from x0 to x1 metres: the cart at time t, the plan made then (faint copies of
 * the cart at each planned position), the target flag and, if given, a wall.
 */
export function trackView(run, t, { x0 = -0.2, x1 = 2.3, target, wall = null, aim = null }) {
  const W = 720, H = 130, L = 20, R = 20, y = 78;
  const X = x => L + ((x - x0) / (x1 - x0)) * (W - L - R);
  const pos = sampleAt(run.t, run.pos, t);
  const plan = planAt(run, t);
  const ticks = [];
  for (let v = Math.ceil(x0 * 2) / 2; v <= x1 + 1e-9; v += 0.5) {
    ticks.push(s('line', { x1: X(v), x2: X(v), y1: y + 18, y2: y + 24, stroke: 'var(--muted)' }));
    ticks.push(s('text', { x: X(v), y: y + 38, 'text-anchor': 'middle' }, `${fmt(v)} m`));
  }
  const cw = 34, ch = 20;
  // positions are the cart's front bumper, so the cart is drawn behind its position
  const ghosts = plan.pos.slice(1).map((p, i) => s('rect', { x: X(p) - cw, y: y - ch / 2, width: cw, height: ch, rx: 3, fill: 'none', stroke: 'var(--s2)', 'stroke-opacity': Math.max(0.15, 0.7 - (0.5 * i) / plan.pos.length), 'stroke-dasharray': '3 2' }));
  return s('svg', { class: 'anim', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Cart at ${fmt(pos)} m at ${t.toFixed(1)} s; the plan made then ends at ${fmt(plan.pos.at(-1))} m${wall !== null ? `; wall at ${fmt(wall)} m` : ''}` },
    s('line', { x1: L, x2: W - R, y1: y + 18, y2: y + 18, stroke: 'var(--muted)' }),
    ...ticks,
    s('line', { x1: X(target), x2: X(target), y1: y - 34, y2: y + 18, stroke: 'var(--s3)', 'stroke-width': 2 }),
    s('path', { d: `M${X(target)} ${y - 34} l16 6 l-16 6 z`, fill: 'var(--s3)' }),
    aim !== null && Math.abs(aim - target) > 1e-9 ? s('line', { x1: X(aim), x2: X(aim), y1: y - 20, y2: y + 18, stroke: 'var(--s5)', 'stroke-dasharray': '3 3' }) : null,
    wall !== null ? s('rect', { x: X(wall), y: y - 40, width: 12, height: 58, fill: 'var(--bad)', 'fill-opacity': 0.75 }) : null,
    ...ghosts,
    s('rect', { x: X(pos) - cw, y: y - ch / 2, width: cw, height: ch, rx: 3, fill: 'var(--s1)' }),
    s('circle', { cx: X(pos) - cw + 7, cy: y + 12, r: 5, fill: 'var(--ink)' }), s('circle', { cx: X(pos) - 7, cy: y + 12, r: 5, fill: 'var(--ink)' }),
    s('text', { x: L, y: 16 }, `t = ${t.toFixed(1)} s, speed ${fmt(sampleAt(run.t, run.vel, t))} m/s`));
}

/** Position and force against time, with the plan made at time t drawn dashed from t onwards. */
export function mpcPlots(run, t, { target, wall = null, limitLabel = 'limit', Fmax, tEnd, id, yMax }) {
  const plan = planAt(run, t);
  const Ts = run.horizon / plan.U.length;
  const planPos = plan.pos.map((p, k) => [plan.t + k * Ts, p]);
  const planU = plan.U.map((u, k) => [plan.t + k * Ts, u]);
  planU.push([plan.t + plan.U.length * Ts, plan.U.at(-1)]);
  const fin = run.pos.filter(Number.isFinite);
  const hi = yMax ?? Math.max(1.2 * target, ...fin.map(v => v + 0.05), wall !== null ? wall + 0.1 : -Infinity);
  const lo = Math.min(0, ...fin) - 0.05;
  return [
    linePlot([
      { pts: run.t.map((tt, i) => [tt, run.pos[i]]), color: 'var(--s1)', label: 'position (m)' },
      { pts: planPos, color: 'var(--s2)', label: `plan made at ${plan.t.toFixed(1)} s`, dash: '6 4', width: 2 },
    ], {
      id: `${id}-x`, x: [0, tEnd], y: [lo, hi], height: 240, xLabel: 'time (s)',
      // a target next to the wall would print its label over the wall's
      hlines: [{ y: target, label: wall !== null && Math.abs(wall - target) < 0.08 * (hi - lo) ? null : 'target', color: 'var(--s3)' }, ...(wall !== null ? [{ y: wall, label: limitLabel, color: 'var(--bad)' }] : [])],
      vlines: [{ x: t, color: 'var(--muted)' }], aria: 'Cart position, with the plan made at the chosen time',
    }),
    linePlot([
      { pts: run.t.map((tt, i) => [tt, run.force[i]]), color: 'var(--s4)', label: 'force (N)', step: true },
      { pts: planU, color: 'var(--s2)', label: 'planned force', step: true, dash: '6 4', width: 1.6 },
    ], {
      id: `${id}-f`, x: [0, tEnd], y: [-Fmax * 1.15, Fmax * 1.15], height: 170, xLabel: 'time (s)',
      hlines: [{ y: Fmax, color: 'var(--bad)' }, { y: -Fmax, color: 'var(--bad)' }], vlines: [{ x: t, color: 'var(--muted)' }], aria: 'Force on the cart, with the planned forces',
    }),
  ];
}

export function mpcCsv(run) {
  return 't_s,position_m,speed_m_per_s,force_N\n' + run.t.map((t, i) => `${t},${run.pos[i]},${run.vel[i]},${run.force[i]}`).join('\n') + '\n';
}

/** Keeps the last few runs, so moving the time slider does not rerun the controller. */
export function memo(fn, size = 8) {
  const cache = new Map();
  return args => {
    const key = JSON.stringify(args);
    if (cache.has(key)) return cache.get(key);
    const v = fn(args);
    cache.set(key, v);
    if (cache.size > size) cache.delete(cache.keys().next().value);
    return v;
  };
}

export const note = text => h('p', { class: 'hint' }, text);
