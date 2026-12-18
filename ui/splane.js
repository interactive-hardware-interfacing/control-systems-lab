// SPDX-License-Identifier: GPL-2.0-only
// The complex s-plane, drawn as SVG: axes, poles (x), zeros (o), extra dots (a root locus), damping
// lines, a shaded target region, and optional dragging.
//
// Dragging is written so it survives the shell's in-place redraws: the handlers read the SVG from the
// event (e.currentTarget), never from a variable, and the drag state lives in this module.
import { s } from './dom.js';
import { fmt } from './components.js';

let drag = null; // { id } while a marker is being dragged

/**
 * opts: {
 *   view: [reMin, reMax, imMin, imMax], width, height,
 *   poles: [[re, im]], zeros: [[re, im]], dots: [[re, im]], highlight: [[re, im]] (current closed-loop poles),
 *   zetaLines: [zeta, ...], region: { zetaMin, sigmaMin } (shade where damping >= zetaMin and decay >= sigmaMin),
 *   handles: [{ id, re, im, kind: 'pole' | 'zero' }] (draggable), onDrag(id, re, im), label
 * }
 */
export function sPlane(opts) {
  const [r0, r1, i0, i1] = opts.view;
  const W = opts.width || 420, H = opts.height || 340, pad = 26;
  const X = re => pad + ((re - r0) / (r1 - r0)) * (W - 2 * pad);
  const Y = im => H - pad - ((im - i0) / (i1 - i0)) * (H - 2 * pad);
  const toS = (svg, ev) => {
    const pt = svg.createSVGPoint(); pt.x = ev.clientX; pt.y = ev.clientY;
    const p = pt.matrixTransform(svg.getScreenCTM().inverse());
    return [r0 + ((p.x - pad) / (W - 2 * pad)) * (r1 - r0), i0 + ((H - pad - p.y) / (H - 2 * pad)) * (i1 - i0)];
  };
  const els = [];
  // stable half-plane tint and the target region
  els.push(s('rect', { x: X(r0), y: pad, width: Math.max(0, X(0) - X(r0)), height: H - 2 * pad, fill: 'var(--s3)', 'fill-opacity': 0.05 }));
  if (opts.region) {
    const { zetaMin, sigmaMin } = opts.region;
    const ang = Math.acos(zetaMin); // angle from the negative real axis
    const reEdge = -sigmaMin, far = r0;
    const slope = Math.tan(ang);
    const pts = [[reEdge, Math.min(i1, -reEdge * slope)], [far, Math.min(i1, -far * slope)], [far, Math.max(i0, far * slope)], [reEdge, Math.max(i0, reEdge * slope)]];
    els.push(s('polygon', { points: pts.map(([a, b]) => `${X(a)},${Y(b)}`).join(' '), fill: 'var(--s3)', 'fill-opacity': 0.16, stroke: 'var(--s3)', 'stroke-dasharray': '4 3' }));
  }
  // grid and axes
  const step = (a, b) => { const span = b - a, mag = 10 ** Math.floor(Math.log10(span / 6)); return [1, 2, 5, 10].map(m => m * mag).find(st => span / st <= 8); };
  const sr = step(r0, r1), si = step(i0, i1);
  for (let v = Math.ceil(r0 / sr) * sr; v <= r1; v += sr) els.push(s('line', { x1: X(v), x2: X(v), y1: pad, y2: H - pad, stroke: 'var(--line)' }), s('text', { x: X(v), y: H - 8, 'text-anchor': 'middle' }, fmt(v)));
  for (let v = Math.ceil(i0 / si) * si; v <= i1; v += si) els.push(s('line', { x1: pad, x2: W - pad, y1: Y(v), y2: Y(v), stroke: 'var(--line)' }), s('text', { x: pad - 4, y: Y(v) + 4, 'text-anchor': 'end' }, fmt(v)));
  els.push(s('line', { x1: X(r0), x2: X(r1), y1: Y(0), y2: Y(0), stroke: 'var(--muted)' }), s('line', { x1: X(0), x2: X(0), y1: pad, y2: H - pad, stroke: 'var(--muted)' }));
  els.push(s('text', { x: W - pad, y: Y(0) - 6, 'text-anchor': 'end' }, 'Re'), s('text', { x: X(0) + 5, y: pad + 10 }, 'Im'));
  for (const z of opts.zetaLines || []) {
    const ang = Math.acos(z), L = Math.max(-r0, i1);
    for (const sg of [1, -1]) els.push(s('line', { x1: X(0), y1: Y(0), x2: X(-L * Math.cos(ang)), y2: Y(sg * L * Math.sin(ang)), stroke: 'var(--s4)', 'stroke-dasharray': '5 4' }));
    els.push(s('text', { x: X(-0.55 * L * Math.cos(ang)) - 4, y: Y(0.55 * L * Math.sin(ang)) - 6, 'text-anchor': 'end', style: 'fill:var(--s4)' }, `\u03b6 = ${z}`));
  }
  for (const [re, im] of opts.dots || []) if (re >= r0 && re <= r1 && im >= i0 && im <= i1) els.push(s('circle', { cx: X(re), cy: Y(im), r: 1.6, fill: 'var(--s1)', 'fill-opacity': 0.55 }));
  const cross = (re, im, color, size = 6, width = 2.5) => s('g', { transform: `translate(${X(re)} ${Y(im)})` },
    s('line', { x1: -size, x2: size, y1: -size, y2: size, stroke: color, 'stroke-width': width }), s('line', { x1: -size, x2: size, y1: size, y2: -size, stroke: color, 'stroke-width': width }));
  const clampPt = ([re, im]) => [Math.min(r1, Math.max(r0, re)), Math.min(i1, Math.max(i0, im))];
  for (const p of opts.poles || []) els.push(cross(...clampPt(p), 'var(--ink)'));
  for (const z of opts.zeros || []) { const [re, im] = clampPt(z); els.push(s('circle', { cx: X(re), cy: Y(im), r: 6, fill: 'none', stroke: 'var(--ink)', 'stroke-width': 2.2 })); }
  for (const p of opts.highlight || []) { const [re, im] = clampPt(p); els.push(s('rect', { x: X(re) - 5, y: Y(im) - 5, width: 10, height: 10, fill: 'var(--s2)', stroke: 'var(--panel)' })); }
  for (const hd of opts.handles || []) {
    const [re, im] = clampPt([hd.re, hd.im]);
    els.push(s('circle', { cx: X(re), cy: Y(im), r: 13, fill: 'var(--s2)', 'fill-opacity': 0.18, stroke: 'var(--s2)', 'data-handle': hd.id, style: 'cursor:grab' }));
    els.push(hd.kind === 'zero'
      ? s('circle', { cx: X(re), cy: Y(im), r: 6, fill: 'none', stroke: 'var(--s2)', 'stroke-width': 2.5, style: 'pointer-events:none' })
      : s('g', { style: 'pointer-events:none' }, cross(re, im, 'var(--s2)', 6, 3)));
  }
  const interactive = !!(opts.handles && opts.handles.length && opts.onDrag);
  return s('svg', {
    class: 'anim splane', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': opts.label || 's-plane', style: interactive ? 'touch-action:none' : null,
    onpointerdown: interactive ? e => {
      const svg = e.currentTarget;
      const hit = e.target.closest && e.target.closest('[data-handle]');
      const [re, im] = toS(svg, e);
      // grab the handle under the pointer, or else the nearest one
      const id = hit ? hit.dataset.handle : opts.handles.reduce((best, hd) => { const d = Math.hypot(hd.re - re, hd.im - im); return !best || d < best.d ? { id: hd.id, d } : best; }, null).id;
      drag = { id };
      svg.setPointerCapture(e.pointerId);
      opts.onDrag(id, re, im);
    } : null,
    onpointermove: interactive ? e => { if (drag) { const [re, im] = toS(e.currentTarget, e); opts.onDrag(drag.id, re, im); } } : null,
    onpointerup: interactive ? () => { drag = null; } : null,
    onpointercancel: interactive ? () => { drag = null; } : null,
  }, els);
}
