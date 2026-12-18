// SPDX-License-Identifier: GPL-2.0-only
// Tab 17: speed planning. Brake before each curve so the car arrives at a speed the tyres can hold,
// then accelerate out. The steering is done by the expert driver, so only the speed plan matters.
import { h } from '../dom.js';
import { segmented, readout, linePlot, fmt } from '../components.js';
import { numField, cachedRun, play, stop, historyTable, topView, outcomeText, verifiedEntry } from '../drive-ui.js';
import { cleanState, cleanList, kindOf } from '../state.js';
import { drive } from '../../engine/drive.js';
import { TRACKS, track as trackOf, speedProfile } from '../../engine/track.js';
import { G, CAR } from '../../engine/vehicle.js';
import { SURFACES } from './cornering.js';

const CHALLENGE = { track: 'club', surface: 'dry', time: 39 };
const INPUTS = ['track', 'surface', 'grip', 'brake', 'accel', 'top'];
const DRIVER = { type: 'expert', gain: 0.5 };
const inputsOf = st => Object.fromEntries(INPUTS.map(k => [k, st[k]]));
const plan = i => ({ mode: 'plan', lat: (i.grip / 100) * SURFACES[i.surface] * G, brake: i.brake * G, accel: i.accel * G, vMax: i.top / 3.6 });
const runPlan = i => drive({ track: i.track, car: { mu: SURFACES[i.surface] }, steer: DRIVER, speed: plan(i) });
const LIMITS = { track: Object.keys(TRACKS), surface: ['dry', 'wet', 'snow'], grip: [10, 150], brake: [0.05, 1.5], accel: [0.05, 0.6], top: [20, 200], t: [0, 1e4] };
const INPUT_BASE = { track: 'club', surface: 'dry', grip: 60, brake: 0.4, accel: 0.3, top: 120 };
/** The line a run adds to the history. */
function entryOf(i) {
  const run = cachedRun('planning', i, runPlan), sm = run.summary;
  return { ...i, outcome: run.outcome, time: Number(sm.time.toFixed(1)), worst: Number(sm.worst.toFixed(2)), offTime: Number(sm.offTime.toFixed(2)), spun: sm.spun, peakG: Number((sm.maxAy / G).toFixed(2)) };
}
const clean = r => r.outcome === 'finished' && r.offTime === 0 && !r.spun;

export default {
  limits: LIMITS,
  sanitize: st => ({
    ...st,
    ran: kindOf(st.ran) === 'object' ? cleanState(INPUT_BASE, st.ran, LIMITS) : null,
    history: cleanList(st.history, INPUT_BASE, LIMITS, { extra: ['outcome', 'time', 'worst', 'offTime', 'spun', 'peakG'] }),
  }),

  defaults: () => ({ track: 'club', surface: 'dry', grip: 60, brake: 0.4, accel: 0.3, top: 120, ran: null, history: [], t: 0 }),

  render(root, st, api) {
    const now = inputsOf(st);
    const runIt = () => {
      const run = cachedRun('planning', now, runPlan);
      const entry = entryOf(now);
      api.set({ ran: now, history: [entry, ...st.history].slice(0, 8), t: 0 });
      play(api, 'pl-t', run.rec.t.at(-1), 10);
    };
    const field = (k, label, unit, min, max, step) => numField({ label, unit, value: st[k], min, max, step, key: `pl-${k}`, onChange: v => api.set({ [k]: v }) });
    const mu = SURFACES[st.surface];

    const parts = [h('div', { class: 'panel' },
      h('h2', null, 'Plan the speed'),
      h('div', { class: 'inputs' },
        h('div', { class: 'numfield' }, h('span', null, 'Track'), segmented(Object.entries(TRACKS).map(([id, t]) => [id, t.name]), st.track, v => api.set({ track: v }), 'pl-track')),
        h('div', { class: 'numfield' }, h('span', null, 'Road surface'), segmented([['dry', 'dry'], ['wet', 'wet'], ['snow', 'snow']], st.surface, v => api.set({ surface: v }), 'pl-surface'))),
      h('div', { class: 'inputs', style: { marginTop: '10px' } },
        field('grip', 'Corner grip to use', '% of \u03bcg', 10, 150, 1),
        field('brake', 'Braking', 'g', 0.05, 1.5, 0.05),
        field('accel', 'Accelerating', 'g', 0.05, 0.6, 0.05),
        field('top', 'Top speed', 'km/h', 20, 200, 1),
        h('button', { class: 'btn primary', 'data-key': 'pl-run', onclick: runIt }, 'Run')),
      h('p', { class: 'hint' }, `The plan: in each curve of radius R, no faster than \u221a(a R), where a = ${st.grip}% of ${mu} g = ${fmt((st.grip / 100) * mu, 3)} g. Then work backwards from every curve so the car slows at the braking rate in time, and forwards so it speeds up no faster than the accelerating rate. The engine gives at most about 0.4 g, and the tyres cannot brake harder than ${mu} g.`),
      st.ran && JSON.stringify(st.ran) !== JSON.stringify(now) ? h('p', { class: 'stale' }, 'The numbers have changed since the last run: press Run to try them.') : null)];

    if (st.ran) {
      const run = cachedRun('planning', st.ran, runPlan);
      const r = run.rec, sm = run.summary;
      const tEnd = r.t.at(-1), t = Math.min(tEnd, Math.max(0, st.t));
      const k = Math.min(r.t.length - 1, Math.round(t / (r.t[1] - r.t[0])));
      const tr = trackOf(st.ran.track);
      const prof = speedProfile(tr, plan(st.ran));
      const xMax = tr.length;
      const cursor = [{ x: r.s[k], color: 'var(--muted)' }];
      const muRan = SURFACES[st.ran.surface];
      const what = outcomeText(run);
      const vTop = Math.max(...prof, ...r.v) * 3.6;
      parts.push(
        h('div', { class: 'row' },
          h('div', { class: 'panel grow' },
            h('h2', null, `Last run: ${TRACKS[st.ran.track].name}, ${st.ran.grip}% grip, braking ${st.ran.brake} g`),
            topView(run, t, { height: 460, carScale: 3, label: what }),
            h('div', { class: 'controls' },
              numField({ label: 'Replay time', unit: 's', value: Number(t.toFixed(1)), min: 0, max: Number(tEnd.toFixed(1)), step: 0.5, key: 'pl-t', onChange: v => { stop(); api.set({ t: v }); } }),
              h('input', { type: 'range', min: 0, max: tEnd, step: 0.05, value: t, 'aria-label': 'Replay time', 'data-key': 'pl-scrub', style: { width: '220px' }, oninput: e => { stop(); api.set({ t: Number(e.target.value) }); } }),
              h('button', { class: 'btn', 'data-key': 'pl-play', onclick: () => play(api, 'pl-t', tEnd, 10) }, 'Replay'),
              h('span', { class: 'mono' }, `${fmt(r.v[k] * 3.6)} km/h`))),
          h('div', { class: 'panel' },
            h('h2', null, 'Result'),
            h('p', { class: `outcome ${clean({ ...sm, outcome: run.outcome }) ? 'good' : 'bad'}` }, what),
            readout([
              ['Lap time', run.outcome === 'finished' ? `${fmt(sm.time)} s` : '\u2014'],
              ['Top speed reached', `${fmt(Math.max(...r.v) * 3.6)} km/h`],
              ['Peak sideways', `${fmt(sm.maxAy / G, 2)} g (grip ${muRan} g)`],
              ['Worst line error', `${sm.worst.toFixed(2)} m`],
            ]))),
        h('div', { class: 'panel' },
          h('h2', null, 'Around the lap'),
          linePlot([
            { pts: tr.pts.filter((_, i) => i % 2 === 0).map((p, i) => [p.s, prof[i * 2] * 3.6]), color: 'var(--s3)', label: 'plan', dash: '6 4' },
            { pts: r.s.map((s, i) => [s, r.v[i] * 3.6]), color: 'var(--s1)', label: 'actual' },
          ], { id: 'pl-v', x: [0, xMax], y: [0, vTop * 1.1], height: 230, xLabel: 'distance along the track (m)', yLabel: 'km/h', vlines: cursor, aria: 'Planned and actual speed around the lap' }),
          linePlot([
            { pts: r.s.map((s, i) => [s, Math.abs(r.ay[i]) / G]), color: 'var(--s4)', label: 'sideways (g)' },
            { pts: r.s.map((s, i) => [s, r.Fx[i] / CAR.m / G]), color: 'var(--s2)', label: 'speeding up (+) / braking (\u2212) (g)', width: 1.3 },
          ], {
            id: 'pl-g', x: [0, xMax], y: [-Math.max(1.1, st.ran.brake * 1.1), 1.2], height: 210, xLabel: 'distance along the track (m)', yLabel: 'g',
            hlines: [{ y: muRan, label: 'grip', color: 'var(--bad)' }, { y: -muRan, color: 'var(--bad)' }], vlines: cursor, aria: 'Sideways and forward acceleration around the lap',
          }),
          h('p', { class: 'hint' }, 'The dashed line is the plan; the solid line is what the car did. Where the solid line drops below the plan, the tyres or the engine could not keep up.')));
    }
    parts.push(h('div', { class: 'panel' }, h('h2', null, 'Your runs'),
      historyTable(st.history, [
        ['track', r => TRACKS[r.track]?.name ?? '?'], ['road', r => r.surface], ['grip', r => `${r.grip}%`], ['brake', r => `${r.brake} g`],
        ['accel', r => `${r.accel} g`], ['top', r => `${r.top} km/h`],
        ['result', r => (clean(r) ? 'clean' : r.outcome === 'finished' ? 'off road' : r.outcome)], ['lap', r => (r.outcome === 'finished' ? `${r.time} s` : '\u2014')],
      ], { mark: (r, i) => i === 0 })));
    root.append(...parts);
  },

  check(st) {
    const C = CHALLENGE;
    const runs = st.history.filter(r => r.track === C.track && r.surface === C.surface);
    if (!runs.length) return { pass: false, msg: 'Choose the Club circuit on a dry road, set a plan and press Run.' };
    const passes = r => clean(r) && r.time < C.time;
    // a listed run counts only if it passes again when run here (a link's history could be made up)
    const good = runs.filter(passes).sort((a, b) => a.time - b.time).find(r => passes(verifiedEntry('planning', inputsOf(r), entryOf)));
    if (good) return { pass: true, msg: `${good.time} s with ${good.grip}% of the grip and ${good.brake} g braking. The best constant speed that stays on the road, 48 km/h, laps in 54.3 s: planning the speed saved ${fmt(54.3 - good.time)} s.` };
    const best = runs.filter(clean).sort((a, b) => a.time - b.time)[0];
    return { pass: false, msg: best ? `Best clean lap so far: ${best.time} s. Use more of the grip, or brake harder and later.` : 'No clean lap yet: the car left the road or spun. Use less of the grip.' };
  },

  csv(st) {
    if (!st.ran) return 'press Run first\n';
    const run = cachedRun('planning', st.ran, runPlan);
    const r = run.rec;
    const rows = ['t_s,distance_m,speed_kmh,planned_kmh,line_error_m,sideways_g,longitudinal_g'];
    r.t.forEach((t, i) => rows.push([t.toFixed(2), r.s[i].toFixed(2), (r.v[i] * 3.6).toFixed(2), (r.vRef[i] * 3.6).toFixed(2), r.e[i].toFixed(3), (r.ay[i] / G).toFixed(3), (r.Fx[i] / CAR.m / G).toFixed(3)].join(',')));
    return rows.join('\n') + '\n';
  },
};
