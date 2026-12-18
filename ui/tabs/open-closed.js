// SPDX-License-Identifier: GPL-2.0-only
// Tab 1: open vs closed loop. Cruise control on a hill: a fixed engine force (open loop) against
// that force plus a correction proportional to the measured speed error (closed loop).
import { h, s } from '../dom.js';
import { slider, toggle, readout, linePlot, fmt } from '../components.js';
import * as S from '../../engine/scenarios.js';
import { roadGrade } from '../../engine/plants.js';
import { sampleAt } from '../../engine/sim.js';

const KMH = 3.6;
const BAND = 2.5;      // km/h, challenge tolerance
const JITTER = 250;    // N, challenge limit on throttle jitter

// The two runs depend only on these settings, so redraws while scrubbing time reuse them.
let cache = { key: '', val: null };
function runs(st) {
  const key = JSON.stringify([st.kp, st.grade, st.loaded, st.limit, st.noise]);
  if (cache.key !== key) {
    const common = { grade: st.grade / 100, loaded: st.loaded, limit: st.limit, noise: st.noise };
    const open = S.cruise({ ...common, mode: 'open' });
    const closed = S.cruise({ ...common, mode: 'closed', kp: st.kp * KMH });
    const jitter = S.throttleJitter(closed); // below a micro-newton it is rounding residue, not noise
    cache = { key, val: { open, closed, worstOpen: S.worstErrorKmh(open), worstClosed: S.worstErrorKmh(closed), jitter: jitter < 1e-6 ? 0 : jitter } };
  }
  return cache.val;
}

// Side view of the road with both cars at time t. Heights are stretched 4x so a few percent shows.
function roadView(r, t) {
  const W = 720, H = 170, s0 = 0, s1 = 1400, stretch = 4, base = 140;
  const X = x => 20 + ((x - s0) / (s1 - s0)) * (W - 40);
  const heights = [];
  let hgt = 0;
  for (let x = s0; x <= s1; x += 10) { heights.push([x, hgt]); hgt += 10 * roadGrade(x + 5, r.closed.road); }
  const scaleY = y => base - y * stretch * ((W - 40) / (s1 - s0));
  const heightAt = x => { const i = Math.min(heights.length - 1, Math.max(0, Math.round((x - s0) / 10))); return heights[i][1]; };
  const ground = heights.map(([x, y]) => `${X(x).toFixed(1)},${scaleY(y).toFixed(1)}`).join(' ');
  // Both cars sit on the road; the closed-loop car's label goes above it and the open-loop car's below.
  const carAt = (sim, color, label, above) => {
    const pos = sampleAt(sim.t, sim.position, t);
    const ang = -Math.atan(roadGrade(pos, sim.road) * stretch) * (180 / Math.PI);
    const cx = X(Math.min(s1, pos)), cy = scaleY(heightAt(pos));
    return s('g', null,
      s('g', { transform: `translate(${cx.toFixed(1)} ${cy.toFixed(1)}) rotate(${ang.toFixed(1)})` },
        s('rect', { x: -14, y: -14, width: 28, height: 10, rx: 3, fill: color, 'fill-opacity': 0.9 }),
        s('circle', { cx: -8, cy: -3, r: 3, fill: 'var(--ink)' }), s('circle', { cx: 8, cy: -3, r: 3, fill: 'var(--ink)' })),
      s('text', { x: cx.toFixed(1), y: (above ? cy - 22 : cy + 18).toFixed(1), 'text-anchor': 'middle', style: `fill:${color};font-size:12px;font-weight:600` }, label));
  };
  return s('svg', { class: 'anim', viewBox: `0 0 ${W} ${H}`, role: 'img', 'aria-label': `Road side view at ${t.toFixed(1)} s` },
    s('polyline', { points: `${X(s0)},${H} ${ground} ${X(s1)},${H}`, fill: 'var(--zero-soft)', stroke: 'var(--muted)', 'stroke-width': 1.5 }),
    s('text', { x: 20, y: 16 }, `t = ${t.toFixed(1)} s · heights drawn 4\u00d7 taller`),
    carAt(r.open, 'var(--s2)', `open loop ${(sampleAt(r.open.t, r.open.y, t) * KMH).toFixed(0)} km/h`, false),
    carAt(r.closed, 'var(--s1)', `closed loop ${(sampleAt(r.closed.t, r.closed.y, t) * KMH).toFixed(0)} km/h`, true));
}

let timer = null;

export default {
  limits: { kp: [0, 1500], grade: [0, 8], t: [0, 50] },

  defaults: () => ({ kp: 100, grade: 4, loaded: false, limit: false, noise: false, t: 20 }),

  render(root, st, api) {
    const r = runs(st);
    const tEnd = S.CRUISE.tEnd;
    const t = Math.min(tEnd, Math.max(0, st.t));
    const kmh = sim => sim.t.map((tt, i) => [tt, sim.y[i] * KMH]);
    const lowest = Math.min(...r.open.y, ...r.closed.y) * KMH;
    const yLo = Math.min(90, Math.floor((lowest - 5) / 10) * 10);
    const play = () => {
      clearInterval(timer);
      let now = api.state.t >= tEnd ? 0 : api.state.t;
      timer = setInterval(() => {
        if (!document.querySelector('[data-key="oc-t"]')) { clearInterval(timer); return; }
        now = Math.min(tEnd, now + 0.5);
        api.set({ t: now });
        if (now >= tEnd) clearInterval(timer);
      }, 50);
    };

    root.append(
      h('div', { class: 'panel' },
        h('h2', null, 'The road'),
        roadView(r, t),
        h('div', { class: 'controls' },
          slider({ label: 'Time', unit: 's', value: t, min: 0, max: tEnd, step: 0.1, key: 'oc-t', onChange: v => { clearInterval(timer); api.set({ t: v }); } }),
          h('button', { class: 'btn', 'data-key': 'oc-play', onclick: play }, 'Play'))),
      h('div', { class: 'row' },
        h('div', { class: 'panel grow' },
          h('h2', null, 'Controller'),
          h('div', { class: 'sliders' },
            slider({ label: 'Gain Kp', unit: 'N per km/h', value: st.kp, min: 0, max: 1500, step: 10, key: 'oc-kp', onChange: v => api.set({ kp: v }) }),
            slider({ label: 'Hill grade', unit: '%', value: st.grade, min: 0, max: 8, step: 0.5, key: 'oc-grade', onChange: v => api.set({ grade: v }) })),
          h('div', { class: 'toggles', style: { marginTop: '10px' } },
            toggle(` Loaded (+${S.CRUISE.extraLoad} kg)`, st.loaded, v => api.set({ loaded: v }), 'oc-loaded'),
            toggle(' Speedometer noise (\u00b10.5 km/h)', st.noise, v => api.set({ noise: v }), 'oc-noise'),
            toggle(` Engine force limit (${S.CRUISE.forceLimit / 1000} kN)`, st.limit, v => api.set({ limit: v }), 'oc-limit')),
          h('p', { class: 'hint' }, `Both cars start with the engine force that holds 100 km/h on flat road for a ${S.CRUISE.mass} kg car. The closed-loop car adds Kp \u00d7 (100 km/h \u2212 measured speed).`)),
        h('div', { class: 'panel' },
          h('h2', null, 'Results'),
          readout([
            ['Worst error, open loop', `${fmt(r.worstOpen)} km/h`],
            ['Worst error, closed loop', `${fmt(r.worstClosed)} km/h`],
            ['Throttle jitter', `${fmt(r.jitter)} N`],
            ['Kp in SI units', `${fmt(st.kp * KMH)} N per m/s`],
          ]),
          h('p', { class: 'hint', style: { maxWidth: '34ch' } }, 'Jitter is how much the closed-loop engine force jumps around on the flat, from speedometer noise. Passengers feel it as a jerky ride.'))),
      h('div', { class: 'panel' },
        h('h2', null, 'Speed'),
        linePlot([
          { pts: kmh(r.open), color: 'var(--s2)', label: 'open loop', dash: '7 4' },
          { pts: kmh(r.closed), color: 'var(--s1)', label: 'closed loop' },
        ], {
          id: 'oc-speed', x: [0, tEnd], y: [yLo, 110], height: 260, xLabel: 'time (s)', yLabel: 'speed (km/h)',
          hlines: [{ y: 100, label: 'setpoint 100 km/h' }],
          bands: [{ y0: 100 - BAND, y1: 100 + BAND, color: 'var(--s3)' }],
          vlines: [{ x: t, color: 'var(--muted)' }],
          aria: 'Speed against time for both cars',
        }),
        h('p', { class: 'hint' }, `The green strip is \u00b1${BAND} km/h around the setpoint.`)),
      h('div', { class: 'panel' },
        h('h2', null, 'Engine force'),
        linePlot([
          { pts: r.open.t.map((tt, i) => [tt, r.open.force[i]]), color: 'var(--s2)', label: 'open loop', dash: '7 4' },
          { pts: r.closed.t.map((tt, i) => [tt, r.closed.u[i]]), color: 'var(--s1)', label: 'closed loop (commanded)', width: 1.2 },
          { pts: r.closed.t.map((tt, i) => [tt, r.closed.force[i]]), color: 'var(--s4)', label: 'closed loop (delivered)' },
        ], {
          id: 'oc-force', x: [0, tEnd], y: [0, Math.max(2500, ...r.closed.u.map(u => Math.min(u, 6000))) * 1.05], height: 220, xLabel: 'time (s)', yLabel: 'force (N)',
          hlines: st.limit ? [{ y: S.CRUISE.forceLimit, label: 'limit', color: 'var(--bad)' }] : [],
          vlines: [{ x: t, color: 'var(--muted)' }],
          aria: 'Engine force against time',
        }),
        h('p', { class: 'hint' }, 'The engine takes about half a second to deliver a new force, so the delivered force lags what the controller asks for.')));
  },

  check(st) {
    if (st.grade !== 6 || !st.loaded || !st.noise) return { pass: false, msg: 'Set the hill to 6%, tick Loaded and tick Speedometer noise.' };
    const r = runs(st);
    const errOk = r.worstClosed <= BAND, jitOk = r.jitter < JITTER;
    if (errOk && jitOk) return { pass: true, msg: `Kp = ${st.kp} N per km/h: worst error ${fmt(r.worstClosed)} km/h, jitter ${fmt(r.jitter)} N. More gain shrinks the error but passes on more noise: feedback is always a trade-off.` };
    if (!errOk && !jitOk) return { pass: false, msg: `Worst error ${fmt(r.worstClosed)} km/h and jitter ${fmt(r.jitter)} N.` };
    if (!errOk) return { pass: false, msg: `Worst error ${fmt(r.worstClosed)} km/h: more than ${BAND} km/h. Raise the gain.` };
    return { pass: false, msg: `Error is fine, but jitter is ${fmt(r.jitter)} N (limit ${JITTER} N). The gain is amplifying speedometer noise: lower it.` };
  },

  csv(st) {
    const r = runs(st);
    const rows = ['t_s,grade,open_speed_kmh,closed_speed_kmh,closed_measured_kmh,open_force_N,closed_command_N,closed_force_N'];
    r.closed.t.forEach((t, i) => rows.push([t.toFixed(2), r.closed.grade[i].toFixed(4), (r.open.y[i] * KMH).toFixed(3), (r.closed.y[i] * KMH).toFixed(3),
      (r.closed.yMeas[i] * KMH).toFixed(3), r.open.force[i].toFixed(1), r.closed.u[i].toFixed(1), r.closed.force[i].toFixed(1)].join(',')));
    return rows.join('\n') + '\n';
  },
};
