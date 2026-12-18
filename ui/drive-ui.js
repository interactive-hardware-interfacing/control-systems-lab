// SPDX-License-Identifier: GPL-2.0-only
// Shared pieces for the track tabs (Unit E): typed number inputs, a Run button with a replay, a
// table of recent runs, and a top view of the track with the car's path.
import { h, s } from './dom.js';
import { fmt } from './components.js';
import { sampleAt } from '../engine/sim.js';

/** A labelled number box. Only finite values inside [min, max] are kept; others snap back. */
export function numField({ label, unit, value, min, max, step = 'any', key, onChange, width = 90 }) {
  return h('label', { class: 'numfield' },
    h('span', null, label, unit ? h('small', null, ` (${unit})`) : null),
    h('input', {
      type: 'number', value: String(value), min, max, step, 'data-key': key, style: { width: `${width}px` },
      onchange: e => {
        const v = Number(e.target.value);
        if (e.target.value.trim() === '' || !Number.isFinite(v)) { e.target.value = String(value); return; }
        const kept = Math.min(max, Math.max(min, v));
        e.target.value = String(kept); // show the clamped value now: the box keeps focus, so a redraw will not
        onChange(kept);
      },
    }));
}

// Memo for the last run of each tab: runs take tens of milliseconds, replays only move a cursor.
const memo = new Map();
export function cachedRun(tabId, inputs, run) {
  const key = JSON.stringify(inputs);
  const hit = memo.get(tabId);
  if (hit && hit.key === key) return hit.val;
  const val = run(inputs);
  memo.set(tabId, { key, val });
  return val;
}

// A run listed in a link's history is a claim: its inputs are real, but its result could be made up.
// Before a challenge counts a run, the run is done again here and its result taken from that.
const verified = new Map();
export function verifiedEntry(tabId, inputs, entryOf) {
  const key = `${tabId}:${JSON.stringify(inputs)}`;
  if (!verified.has(key)) {
    if (verified.size > 64) verified.clear();
    verified.set(key, entryOf(inputs));
  }
  return verified.get(key);
}

let timer = null;
/** Play the replay: move the time cursor from 0 to the end over about `seconds` of real time. */
export function play(api, aliveKey, tEnd, seconds = 8) {
  clearInterval(timer);
  let now = 0;
  const step = tEnd / (seconds * 20);
  timer = setInterval(() => {
    if (!document.querySelector(`[data-key="${aliveKey}"]`)) { clearInterval(timer); return; }
    now = Math.min(tEnd, now + step);
    api.set({ t: now });
    if (now >= tEnd) clearInterval(timer);
  }, 50);
}
export function stop() { clearInterval(timer); }

/** A table of recent runs: columns [[header, row => text]], newest first; `mark` highlights a row. */
export function historyTable(rows, columns, { mark = () => false, empty = 'No runs yet: set the numbers and press Run.' } = {}) {
  if (!rows.length) return h('p', { class: 'hint' }, empty);
  return h('table', { class: 'tt runs' },
    h('thead', null, h('tr', null, columns.map(([head]) => h('th', null, head)))),
    h('tbody', null, rows.map((r, i) => h('tr', { class: mark(r, i) ? 'current' : null }, columns.map(([, f]) => h('td', null, f(r)))))));
}

/**
 * Top view of a track with the driven path and the car at time t.
 * run: the result of drive(). opts: { height, carScale (draw the car larger on big tracks), view: [x0, y0, x1, y1] }
 */
export function topView(run, t, { height = 360, carScale = 1, view = null, label = '' } = {}) {
  const tr = run.track, rec = run.rec;
  const xs = tr.pts.map(p => p.x), ys = tr.pts.map(p => p.y);
  const pad = tr.width + 6;
  const [x0, y0, x1, y1] = view || [Math.min(...xs) - pad, Math.min(...ys) - pad, Math.max(...xs) + pad, Math.max(...ys) + pad];
  const W = x1 - x0, H = y1 - y0;
  const Y = y => y0 + y1 - y; // SVG y grows downwards; flip so left turns look left
  const line = pts => pts.map(([x, y]) => `${x.toFixed(2)},${Y(y).toFixed(2)}`).join(' ');
  const centre = tr.pts.map(p => [p.x, p.y]);
  if (tr.closed) centre.push(centre[0]);
  const edge = side => tr.pts.map(p => [p.x - side * (tr.width / 2) * Math.sin(p.heading), p.y + side * (tr.width / 2) * Math.cos(p.heading)]);
  const n = rec.t.length;
  const tt = Math.min(rec.t[n - 1], Math.max(0, t));
  const X = sampleAt(rec.t, rec.X, tt), YY = sampleAt(rec.t, rec.Y, tt);
  // heading: take the nearest sample, not an interpolation (it can wrap through +-pi)
  const k = Math.min(n - 1, Math.round(tt / (rec.t[1] - rec.t[0] || 1)));
  const psi = rec.psi[k];
  const upTo = Math.min(n, k + 1);
  // the path so far, split into on-road (blue) and off-road (orange) runs
  const runs = [];
  for (let i = 0; i < upTo; i++) {
    const off = Math.abs(rec.e[i]) > run.halfFree;
    if (!runs.length || runs.at(-1).off !== off) runs.push({ off, pts: i ? [[rec.X[i - 1], rec.Y[i - 1]]] : [] });
    runs.at(-1).pts.push([rec.X[i], rec.Y[i]]);
  }
  const sc = carScale, len = 4.6 * sc, wid = 1.8 * sc;
  const strokeScale = Math.max(W, H) / 700; // keep thin lines visible on big tracks
  return s('svg', { class: 'track-view', viewBox: `${x0} ${y0} ${W} ${H}`, style: `max-height:${height}px`, role: 'img', 'aria-label': `Top view of the track at ${tt.toFixed(1)} s${label ? `: ${label}` : ''}` },
    s('polyline', { points: line(centre), fill: 'none', stroke: 'var(--zero-soft)', 'stroke-width': tr.width, 'stroke-linejoin': 'round' }),
    s('polyline', { points: line(edge(1)), fill: 'none', stroke: 'var(--muted)', 'stroke-width': 0.8 * strokeScale }),
    s('polyline', { points: line(edge(-1)), fill: 'none', stroke: 'var(--muted)', 'stroke-width': 0.8 * strokeScale }),
    s('polyline', { points: line(centre), fill: 'none', stroke: 'var(--line)', 'stroke-width': 0.5 * strokeScale, 'stroke-dasharray': `${3 * strokeScale} ${3 * strokeScale}` }),
    s('line', { x1: tr.pts[0].x, x2: tr.pts[0].x, y1: Y(tr.pts[0].y - tr.width / 2), y2: Y(tr.pts[0].y + tr.width / 2), stroke: 'var(--ink)', 'stroke-width': 1.2 * strokeScale }),
    runs.map(r => s('polyline', { points: line(r.pts), fill: 'none', stroke: r.off ? 'var(--s2)' : 'var(--s1)', 'stroke-width': 1.4 * strokeScale })),
    s('g', { transform: `translate(${X.toFixed(2)} ${Y(YY).toFixed(2)}) rotate(${(-psi * 180 / Math.PI).toFixed(1)})` },
      s('rect', { x: -len / 2, y: -wid / 2, width: len, height: wid, rx: 0.4 * sc, fill: 'var(--s1)', stroke: 'var(--panel)', 'stroke-width': 0.3 * sc }),
      s('rect', { x: len / 2 - 1.2 * sc, y: -wid / 2 + 0.2 * sc, width: 0.8 * sc, height: wid - 0.4 * sc, fill: 'var(--panel)', 'fill-opacity': 0.7 })));
}

/** Plain-language outcome of a run. */
export function outcomeText(run) {
  const s0 = run.summary;
  if (run.outcome === 'spun') return 'spun';
  if (run.outcome === 'off') return 'left the road';
  if (run.outcome === 'stalled' || run.outcome === 'timeout') return 'did not finish';
  if (s0.spun) return 'finished, but slid sideways';
  return s0.offTime > 0 ? `finished, ${fmt(s0.offTime, 2)} s off the road` : 'clean';
}
