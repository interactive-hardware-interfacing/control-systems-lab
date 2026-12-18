// SPDX-License-Identifier: GPL-2.0-only
// Shared widgets: sliders, toggles, segmented buttons, readouts and line plots.
import { h, s } from './dom.js';

export function segmented(options, value, onChange, key) {
  return h('div', { class: 'seg', role: 'group' },
    options.map(o => {
      const [val, label] = Array.isArray(o) ? o : [o, o];
      return h('button', { 'aria-pressed': String(val === value), 'data-key': `${key}-${val}`, onclick: () => onChange(val) }, label);
    }));
}

/**
 * A labelled slider with a number box beside it.
 * opts: { label, unit, value, min, max, step, log (slider moves on a log scale), key, onChange, digits }
 * The number box accepts any value in [min, max]; the slider snaps to `step`.
 */
export function slider({ label, unit = '', value, min, max, step, log = false, key, onChange, digits }) {
  const snap = v => Math.min(max, Math.max(min, Math.round(v / step) * step));
  const clean = v => Number(snap(v).toPrecision(10));
  const toPos = v => (log ? (1000 * Math.log(v / min)) / Math.log(max / min) : v);
  const fromPos = p => (log ? min * (max / min) ** (p / 1000) : p);
  const shown = digits === undefined ? String(Number(value.toPrecision(6))) : value.toFixed(digits);
  return h('div', { class: 'slider' },
    h('label', { class: 'name', for: `${key}-n` }, label, unit ? h('small', null, ` (${unit})`) : null),
    h('input', {
      type: 'range', 'data-key': key, 'aria-label': `${label}${unit ? ` in ${unit}` : ''}`,
      min: log ? 0 : min, max: log ? 1000 : max, step: log ? 1 : step, value: toPos(value),
      oninput: e => onChange(clean(fromPos(Number(e.target.value)))),
    }),
    h('input', {
      type: 'number', id: `${key}-n`, 'data-key': `${key}-n`, min, max, step: 'any', value: shown,
      onchange: e => {
        const v = Number(e.target.value);
        const kept = Number.isFinite(v) && e.target.value.trim() !== '' ? Number(Math.min(max, Math.max(min, v)).toPrecision(10)) : value;
        e.target.value = String(kept); // show the clamped value now: the box keeps focus, so a redraw will not
        onChange(kept);
      },
    }));
}

/** A checkbox with its label. */
export function toggle(label, checked, onChange, key) {
  return h('label', null, h('input', { type: 'checkbox', checked, 'data-key': key, onchange: e => onChange(e.target.checked) }), label);
}

/** A definition list of [name, value] rows. */
export function readout(rows) {
  return h('dl', { class: 'readout' }, rows.filter(Boolean).flatMap(([k, v]) => [h('dt', null, k), h('dd', null, v)]));
}

/** Number formatting with a fixed count of significant digits and no exponent for everyday sizes. */
export function fmt(v, sig = 3) {
  if (v === null || v === undefined || !Number.isFinite(v)) return '\u2014';
  const a = Math.abs(v);
  if (a !== 0 && (a >= 1e6 || a < 1e-3)) return v.toExponential(sig - 1);
  return String(Number(v.toPrecision(sig)));
}

/** Engineering format with an SI prefix: fmtSI(0.0047, 'F') -> "4.7 mF". */
export function fmtSI(v, unit, sig = 3) {
  if (!Number.isFinite(v)) return '\u2014';
  if (v === 0) return `0 ${unit}`;
  const prefixes = [[1e9, 'G'], [1e6, 'M'], [1e3, 'k'], [1, ''], [1e-3, 'm'], [1e-6, '\u00b5'], [1e-9, 'n']];
  const [scale, p] = prefixes.find(([sc]) => Math.abs(v) >= sc * 0.9995) || prefixes.at(-1);
  return `${Number((v / scale).toPrecision(sig))} ${p}${unit}`;
}

// x-y line plot with axes. series: [{ pts: [[x, y]], color, step (draw as steps), dash, width, label, dots }]
// opts: { x: [min, max], y: [min, max], xLabel, yLabel, height, hlines: [{ y, label, color }], vlines: [{ x, label }],
//         bands: [{ y0, y1, color }] (shaded horizontal strips), marks: [{ x, y, label, color }] (labelled points),
//         id (stable id for the clip path), aria }
let plotCount = 0;
export function linePlot(series, opts) {
  const W = 720, H = opts.height || 260, L = 56, R = 16, B = 40;
  const T = series.some(se => se.label) ? 30 : 16;
  const [x0, x1] = opts.x, [y0, y1] = opts.y;
  const X = x => L + ((x - x0) / (x1 - x0)) * (W - L - R);
  const Y = y => T + (1 - (y - y0) / (y1 - y0)) * (H - T - B);
  const els = [];
  const nice = (a, b, n) => {
    const span = (b - a) / n, mag = 10 ** Math.floor(Math.log10(span));
    const step = [1, 2, 5, 10].map(m => m * mag).find(st => st >= span) || mag * 10;
    const out = [];
    for (let v = Math.ceil(a / step) * step; v <= b + step * 1e-9; v += step) out.push(Number(v.toPrecision(12)));
    return out;
  };
  const fmt = v => (Math.abs(v) >= 1e5 || (Math.abs(v) < 0.01 && v !== 0) ? v.toExponential(0) : String(Number(v.toPrecision(4))));
  for (const v of nice(x0, x1, 8)) {
    els.push(s('line', { x1: X(v), x2: X(v), y1: T, y2: H - B, stroke: 'var(--line)' }));
    els.push(s('text', { x: X(v), y: H - B + 16, 'text-anchor': 'middle', class: 'muted' }, (opts.xFmt || fmt)(v)));
  }
  for (const v of nice(y0, y1, 5)) {
    els.push(s('line', { x1: L, x2: W - R, y1: Y(v), y2: Y(v), stroke: 'var(--line)' }));
    els.push(s('text', { x: L - 6, y: Y(v) + 4, 'text-anchor': 'end', class: 'muted' }, (opts.yFmt || fmt)(v)));
  }
  if (opts.xLabel) els.push(s('text', { x: (L + W - R) / 2, y: H - 6, 'text-anchor': 'middle', class: 'muted' }, opts.xLabel));
  if (opts.yLabel) els.push(s('text', { x: 14, y: T + (H - T - B) / 2, 'text-anchor': 'middle', class: 'muted', transform: `rotate(-90 14 ${T + (H - T - B) / 2})` }, opts.yLabel));
  for (const hl of opts.hlines || []) {
    els.push(s('line', { x1: L, x2: W - R, y1: Y(hl.y), y2: Y(hl.y), stroke: hl.color || 'var(--muted)', 'stroke-dasharray': '5 4' }));
    if (hl.label) els.push(s('text', { x: W - R - 4, y: Y(hl.y) - 5, 'text-anchor': 'end', style: `fill:${hl.color || 'var(--muted)'};font-size:12px` }, hl.label));
  }
  for (const vl of opts.vlines || []) {
    els.push(s('line', { x1: X(vl.x), x2: X(vl.x), y1: T, y2: H - B, stroke: vl.color || 'var(--accent)', 'stroke-dasharray': '4 3' }));
    if (vl.label) els.push(s('text', { x: X(vl.x) + 4, y: T + 12, style: `fill:${vl.color || 'var(--accent)'};font-size:12px` }, vl.label));
  }
  for (const b of opts.bands || []) {
    const ya = Y(Math.min(y1, Math.max(y0, Math.max(b.y0, b.y1)))), yb = Y(Math.max(y0, Math.min(y1, Math.min(b.y0, b.y1))));
    els.push(s('rect', { x: L, y: ya, width: W - L - R, height: Math.max(0, yb - ya), fill: b.color || 'var(--accent)', 'fill-opacity': 0.1 }));
  }
  const clipId = `clip-${opts.id || `p${++plotCount}`}`; // ids must differ between plots on one page
  els.push(s('defs', null, s('clipPath', { id: clipId }, s('rect', { x: L, y: T, width: W - L - R, height: H - T - B }))));
  const g = s('g', { 'clip-path': `url(#${clipId})` });
  for (const se of series) {
    if (!se.pts.length) continue;
    if (!se.dotsOnly) {
      let d = '';
      se.pts.forEach(([x, y], i) => {
        if (i === 0) d += `M${X(x).toFixed(1)} ${Y(y).toFixed(1)}`;
        else if (se.step) d += `H${X(x).toFixed(1)}V${Y(y).toFixed(1)}`;
        else d += `L${X(x).toFixed(1)} ${Y(y).toFixed(1)}`;
      });
      g.appendChild(s('path', { d, fill: 'none', stroke: se.color || 'var(--accent)', 'stroke-width': se.width || 2, 'stroke-dasharray': se.dash || null }));
    }
    if (se.dots) for (const [x, y] of se.pts) g.appendChild(s('circle', { cx: X(x), cy: Y(y), r: se.r || 3.5, fill: se.color || 'var(--accent)' }));
  }
  els.push(g);
  for (const mk of opts.marks || []) {
    if (mk.x < x0 || mk.x > x1 || mk.y < y0 || mk.y > y1) continue;
    els.push(s('circle', { cx: X(mk.x), cy: Y(mk.y), r: 4.5, fill: 'var(--panel)', stroke: mk.color || 'var(--ink)', 'stroke-width': 2 }));
    if (mk.label) {
      const right = X(mk.x) < W - 160;
      const below = mk.below || Y(mk.y) < T + 18; // no room above: put the label underneath
      els.push(s('text', { x: X(mk.x) + (right ? 8 : -8), y: Y(mk.y) + (below ? 16 : -8), 'text-anchor': right ? 'start' : 'end', style: `fill:${mk.color || 'var(--ink)'};font-size:12px` }, mk.label));
    }
  }
  els.push(s('rect', { x: L, y: T, width: W - L - R, height: H - T - B, fill: 'none', stroke: 'var(--line)' }));
  const legend = series.filter(se => se.label);
  let lx = L + 10;
  legend.forEach(se => {
    els.push(s('line', { x1: lx, x2: lx + 18, y1: 12, y2: 12, stroke: se.color || 'var(--accent)', 'stroke-width': 3, 'stroke-dasharray': se.dash || null }));
    els.push(s('text', { x: lx + 24, y: 16, style: 'font-size:12px;fill:var(--ink)' }, se.label));
    lx += 24 + se.label.length * 7.3 + 22;
  });
  return s('svg', { class: 'wave', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': opts.aria || 'plot' }, els);
}

// A clock that calls tick() every `ms` while the element with data-key `alive` is on the page.
export function ticker(alive, ms, tick) {
  const id = setInterval(() => {
    if (!document.querySelector(`[data-key="${alive}"]`)) { clearInterval(id); return; }
    tick();
  }, ms);
  return id;
}
