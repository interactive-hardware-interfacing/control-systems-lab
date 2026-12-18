// SPDX-License-Identifier: GPL-2.0-only
// Tab 16: steering around a lap. Pure pursuit or Stanley steering, at a constant speed.
import { h } from '../dom.js';
import { segmented, readout, linePlot, fmt } from '../components.js';
import { numField, cachedRun, play, stop, historyTable, topView, outcomeText, verifiedEntry } from '../drive-ui.js';
import { cleanState, cleanList, kindOf } from '../state.js';
import { drive } from '../../engine/drive.js';
import { TRACKS } from '../../engine/track.js';
import { G } from '../../engine/vehicle.js';
import { SURFACES } from './cornering.js';

const CHALLENGE = { track: 'club', surface: 'dry', ctrl: 'pursuit', speed: 35, maxError: 0.55 };
const INPUTS = ['track', 'surface', 'ctrl', 'lookahead', 'gain', 'speed'];
const inputsOf = st => Object.fromEntries(INPUTS.map(k => [k, st[k]]));
const steerOf = i => (i.ctrl === 'stanley' ? { type: 'stanley', gain: i.gain } : { type: 'pursuit', lookahead: i.lookahead });
const runLap = i => drive({ track: i.track, car: { mu: SURFACES[i.surface] }, steer: steerOf(i), speed: { mode: 'constant', v: i.speed / 3.6 } });
const LIMITS = { track: Object.keys(TRACKS), surface: ['dry', 'wet', 'snow'], ctrl: ['pursuit', 'stanley'], lookahead: [0.5, 40], gain: [0.1, 30], speed: [10, 150], t: [0, 1e4] };
const INPUT_BASE = { track: 'club', surface: 'dry', ctrl: 'pursuit', lookahead: 10, gain: 2, speed: 35 };
/** The line a run adds to the history. */
function entryOf(i) {
  const run = cachedRun('lap', i, runLap), sm = run.summary;
  return { ...i, outcome: run.outcome, time: Number(sm.time.toFixed(1)), worst: Number(sm.worst.toFixed(2)), offTime: Number(sm.offTime.toFixed(2)), spun: sm.spun };
}
const clean = r => r.outcome === 'finished' && r.offTime === 0 && !r.spun;

export default {
  limits: LIMITS,
  sanitize: st => ({
    ...st,
    ran: kindOf(st.ran) === 'object' ? cleanState(INPUT_BASE, st.ran, LIMITS) : null,
    history: cleanList(st.history, INPUT_BASE, LIMITS, { extra: ['outcome', 'time', 'worst', 'offTime', 'spun'] }),
  }),

  defaults: () => ({ track: 'club', surface: 'dry', ctrl: 'pursuit', lookahead: 10, gain: 2, speed: 35, ran: null, history: [], t: 0 }),

  render(root, st, api) {
    const now = inputsOf(st);
    const runIt = () => {
      const run = cachedRun('lap', now, runLap);
      const entry = entryOf(now);
      api.set({ ran: now, history: [entry, ...st.history].slice(0, 8), t: 0 });
      play(api, 'lp-t', run.rec.t.at(-1), 10);
    };
    const field = (k, label, unit, min, max, step) => numField({ label, unit, value: st[k], min, max, step, key: `lp-${k}`, onChange: v => api.set({ [k]: v }) });

    const parts = [h('div', { class: 'panel' },
      h('h2', null, 'Set up the lap'),
      h('div', { class: 'inputs' },
        h('div', { class: 'numfield' }, h('span', null, 'Track'), segmented(Object.entries(TRACKS).map(([id, t]) => [id, t.name]), st.track, v => api.set({ track: v }), 'lp-track')),
        h('div', { class: 'numfield' }, h('span', null, 'Road surface'), segmented([['dry', 'dry'], ['wet', 'wet'], ['snow', 'snow']], st.surface, v => api.set({ surface: v }), 'lp-surface')),
        field('speed', 'Speed', 'km/h', 10, 150, 1)),
      h('div', { class: 'inputs', style: { marginTop: '10px' } },
        h('div', { class: 'numfield' }, h('span', null, 'Steering controller'), segmented([['pursuit', 'Pure pursuit'], ['stanley', 'Stanley']], st.ctrl, v => api.set({ ctrl: v }), 'lp-ctrl')),
        st.ctrl === 'pursuit' ? field('lookahead', 'Lookahead distance', 'm', 0.5, 40, 0.5) : field('gain', 'Gain k', '1/s', 0.1, 30, 0.1),
        h('button', { class: 'btn primary', 'data-key': 'lp-run', onclick: runIt }, 'Run')),
      h('p', { class: 'hint' }, st.ctrl === 'pursuit'
        ? 'Pure pursuit aims the car at a point this far ahead on the center line. Short: it reacts fast but can weave. Long: smooth, but it cuts the inside of corners.'
        : 'Stanley points the front wheels along the track and adds a correction for the distance from the center line: steer = heading error \u2212 atan(k \u00d7 error / speed). High k reacts hard; too high and it oscillates.'),
      st.ran && JSON.stringify(st.ran) !== JSON.stringify(now) ? h('p', { class: 'stale' }, 'The numbers have changed since the last run: press Run to try them.') : null)];

    if (st.ran) {
      const run = cachedRun('lap', st.ran, runLap);
      const r = run.rec, sm = run.summary;
      const tEnd = r.t.at(-1), t = Math.min(tEnd, Math.max(0, st.t));
      const k = Math.min(r.t.length - 1, Math.round(t / (r.t[1] - r.t[0])));
      const xMax = run.track.length;
      const cursor = [{ x: r.s[k], color: 'var(--muted)' }];
      const what = outcomeText(run);
      parts.push(
        h('div', { class: 'row' },
          h('div', { class: 'panel grow' },
            h('h2', null, `Last run: ${TRACKS[st.ran.track].name}, ${st.ran.speed} km/h, ${st.ran.ctrl === 'pursuit' ? `lookahead ${st.ran.lookahead} m` : `Stanley k = ${st.ran.gain}`}`),
            topView(run, t, { height: 460, carScale: 3, label: what }),
            h('div', { class: 'controls' },
              numField({ label: 'Replay time', unit: 's', value: Number(t.toFixed(1)), min: 0, max: Number(tEnd.toFixed(1)), step: 0.5, key: 'lp-t', onChange: v => { stop(); api.set({ t: v }); } }),
              h('input', { type: 'range', min: 0, max: tEnd, step: 0.05, value: t, 'aria-label': 'Replay time', 'data-key': 'lp-scrub', style: { width: '220px' }, oninput: e => { stop(); api.set({ t: Number(e.target.value) }); } }),
              h('button', { class: 'btn', 'data-key': 'lp-play', onclick: () => play(api, 'lp-t', tEnd, 10) }, 'Replay'),
              h('span', { class: 'hint' }, 'The car is drawn 3\u00d7 its size.'))),
          h('div', { class: 'panel' },
            h('h2', null, 'Result'),
            h('p', { class: `outcome ${clean({ ...sm, outcome: run.outcome }) ? 'good' : 'bad'}` }, what),
            readout([
              ['Lap time', run.outcome === 'finished' ? `${fmt(sm.time)} s` : '\u2014'],
              ['Worst line error', `${sm.worst.toFixed(2)} m`],
              ['Time off the road', `${fmt(sm.offTime, 2)} s`],
              ['Peak sideways', `${fmt(sm.maxAy / G, 2)} g`],
            ]))),
        h('div', { class: 'panel' },
          h('h2', null, 'Around the lap'),
          linePlot([{ pts: r.s.map((s, i) => [s, r.e[i]]), color: 'var(--s1)', label: 'distance from center line (left +)' }], {
            id: 'lp-e', x: [0, xMax], y: [-Math.max(3.5, sm.worst * 1.1), Math.max(3.5, sm.worst * 1.1)], height: 210, xLabel: 'distance along the track (m)', yLabel: 'm',
            bands: [{ y0: -run.halfFree, y1: run.halfFree, color: 'var(--s3)' }], vlines: cursor, aria: 'Line error around the lap',
          }),
          linePlot([
            { pts: r.s.map((s, i) => [s, r.delta[i] * 180 / Math.PI]), color: 'var(--s2)', label: 'steering (deg)' },
            { pts: run.track.pts.filter((_, i) => i % 4 === 0).map(p => [p.s, p.kappa * 2.6 * 180 / Math.PI]), color: 'var(--muted)', dash: '5 4', label: 'needed at low speed (L/R)' },
          ], { id: 'lp-d', x: [0, xMax], y: [-36, 36], height: 190, xLabel: 'distance along the track (m)', yLabel: 'deg', vlines: cursor, aria: 'Steering angle around the lap' }),
          h('p', { class: 'hint' }, 'The green strip is where the car is still on the road. Weaving shows as ripples in both plots; cutting corners as a steady offset through each curve.')));
    }
    parts.push(h('div', { class: 'panel' }, h('h2', null, 'Your runs'),
      historyTable(st.history, [
        ['track', r => TRACKS[r.track]?.name ?? '?'], ['road', r => r.surface], ['km/h', r => String(r.speed)],
        ['steering', r => (r.ctrl === 'pursuit' ? `pursuit ${r.lookahead} m` : `Stanley k ${r.gain}`)],
        ['result', r => (clean(r) ? 'clean' : r.outcome === 'finished' ? 'off road' : r.outcome)], ['lap', r => (r.outcome === 'finished' ? `${r.time} s` : '\u2014')], ['worst error', r => `${r.worst} m`],
      ], { mark: (r, i) => i === 0 })));
    root.append(...parts);
  },

  check(st) {
    const C = CHALLENGE;
    const runs = st.history.filter(r => r.track === C.track && r.surface === C.surface && r.ctrl === C.ctrl && r.speed === C.speed);
    if (!runs.length) return { pass: false, msg: `Choose the Club circuit, dry road, pure pursuit and ${C.speed} km/h, then try lookahead distances.` };
    const passes = r => clean(r) && r.worst <= C.maxError;
    // a listed run counts only if it passes again when run here (a link's history could be made up)
    const good = runs.find(r => passes(r) && passes(verifiedEntry('lap', inputsOf(r), entryOf)));
    if (good) return { pass: true, msg: `Lookahead ${good.lookahead} m: worst error ${good.worst} m. Too short and the car weaves (the steering lags behind); too long and it cuts every corner.` };
    const r = runs[0];
    return { pass: false, msg: `Last try (lookahead ${r.lookahead} m): ${clean(r) ? `worst error ${r.worst} m, more than ${C.maxError} m` : 'not a clean lap'}.` };
  },

  csv(st) {
    if (!st.ran) return 'press Run first\n';
    const r = cachedRun('lap', st.ran, runLap).rec;
    const rows = ['t_s,distance_m,x_m,y_m,speed_kmh,line_error_m,steer_deg,sideways_g,body_slip_deg'];
    r.t.forEach((t, i) => rows.push([t.toFixed(2), r.s[i].toFixed(2), r.X[i].toFixed(2), r.Y[i].toFixed(2), (r.v[i] * 3.6).toFixed(2), r.e[i].toFixed(3),
      (r.delta[i] * 180 / Math.PI).toFixed(2), (r.ay[i] / G).toFixed(3), (r.beta[i] * 180 / Math.PI).toFixed(2)].join(',')));
    return rows.join('\n') + '\n';
  },
};
