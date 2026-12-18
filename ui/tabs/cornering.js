// SPDX-License-Identifier: GPL-2.0-only
// Tab 15: cornering physics. One curve, one speed: does the car hold the line, run wide, or spin?
import { h } from '../dom.js';
import { segmented, readout, linePlot, fmt } from '../components.js';
import { numField, cachedRun, play, stop, historyTable, topView, verifiedEntry } from '../drive-ui.js';
import { cleanState, cleanList, kindOf } from '../state.js';
import { drive, cornerTrack, cornerOutcome, cornerLimit, formulaLimit } from '../../engine/drive.js';
import { understeerGradient, CAR, G } from '../../engine/vehicle.js';

export const SURFACES = { dry: 1.0, wet: 0.6, snow: 0.3, ice: 0.1 };
const RUNUP = 120;
const DRIVER = { type: 'expert', gain: 0.5 };
const CHALLENGE = { surface: 'wet', radius: 50, front: 55, gripF: 100, gripR: 100 };
const INPUTS = ['speed', 'radius', 'surface', 'front', 'gripF', 'gripR'];

const LIMITS = { speed: [10, 160], radius: [20, 80], surface: Object.keys(SURFACES), front: [40, 65], gripF: [50, 100], gripR: [50, 100], t: [0, 1e4] };
const INPUT_BASE = { speed: 55, radius: 50, surface: 'wet', front: 55, gripF: 100, gripR: 100 };
const carOf = i => ({ mu: SURFACES[i.surface], frontShare: i.front / 100, frontGrip: i.gripF / 100, rearGrip: i.gripR / 100 });
const inputsOf = st => Object.fromEntries(INPUTS.map(k => [k, st[k]]));

function runCorner(i) {
  const run = drive({ track: cornerTrack(i.radius), car: carOf(i), steer: DRIVER, speed: { mode: 'constant', v: i.speed / 3.6 } });
  const arcEnd = RUNUP + i.radius * Math.PI;
  const inCurve = run.rec.s.map((s, k) => (s > RUNUP && s < arcEnd ? k : -1)).filter(k => k >= 0);
  run.result = {
    outcome: cornerOutcome(run),
    minV: inCurve.length ? Math.min(...inCurve.map(k => run.rec.v[k])) * 3.6 : null,
    peakG: run.summary.maxAy / G,
  };
  return run;
}

/** The line a run adds to the history. */
function entryOf(i) {
  const run = cachedRun('cornering', i, runCorner);
  return { ...i, outcome: run.result.outcome, minV: Number((run.result.minV ?? 0).toFixed(1)), peakG: Number(run.result.peakG.toFixed(2)) };
}

// The challenge's answer, worked out once: the fastest whole km/h that holds the wet 50 m curve.
let limitCache = null;
function challengeLimit() {
  if (limitCache === null) limitCache = cornerLimit({ R: CHALLENGE.radius, car: carOf({ ...CHALLENGE }), steer: DRIVER, lo: 20, hi: 120 });
  return limitCache;
}

const WORDS = {
  holds: ['held the line', 'good'],
  wide: ['ran wide, off the outside of the curve', 'bad'],
  spun: ['spun', 'bad'],
};

export default {
  limits: LIMITS,
  sanitize: st => ({
    ...st,
    ran: kindOf(st.ran) === 'object' ? cleanState(INPUT_BASE, st.ran, LIMITS) : null,
    history: cleanList(st.history, INPUT_BASE, LIMITS, { extra: ['outcome', 'minV', 'peakG'] }),
  }),

  defaults: () => ({ speed: 55, radius: 50, surface: 'wet', front: 55, gripF: 100, gripR: 100, ran: null, history: [], t: 0 }),

  render(root, st, api) {
    const now = inputsOf(st);
    const mu = SURFACES[st.surface];
    const formula = formulaLimit(mu, st.radius) * 3.6;
    const Kus = understeerGradient({ ...CAR, ...carOf(now) }) * G * (180 / Math.PI); // degrees per g
    const balance = Math.abs(Kus) < 0.1 ? 'neutral' : Kus > 0 ? 'understeers' : 'oversteers';
    const runIt = () => {
      const run = cachedRun('cornering', now, runCorner);
      const entry = entryOf(now);
      api.set({ ran: now, history: [entry, ...st.history].slice(0, 8), t: 0 });
      play(api, 'co-t', run.rec.t.at(-1), 6);
    };
    const field = (k, label, unit, min, max, step) => numField({ label, unit, value: st[k], min, max, step, key: `co-${k}`, onChange: v => api.set({ [k]: v }) });

    const inputs = h('div', { class: 'panel' },
      h('h2', null, 'Set up the corner'),
      h('div', { class: 'inputs' },
        field('speed', 'Entry speed', 'km/h', 10, 160, 1),
        field('radius', 'Curve radius', 'm', 20, 80, 1),
        h('div', { class: 'numfield' }, h('span', null, 'Road surface'),
          segmented([['dry', 'dry 1.0'], ['wet', 'wet 0.6'], ['snow', 'snow 0.3'], ['ice', 'ice 0.1']], st.surface, v => api.set({ surface: v }), 'co-surface'))),
      h('div', { class: 'inputs', style: { marginTop: '10px' } },
        field('front', 'Weight on front axle', '%', 40, 65, 1),
        field('gripF', 'Front tire grip', '% of new', 50, 100, 1),
        field('gripR', 'Rear tire grip', '% of new', 50, 100, 1),
        h('button', { class: 'btn primary', 'data-key': 'co-run', onclick: runIt }, 'Run')),
      h('p', { class: 'hint' }, `Textbook limit for this curve: \u221a(\u03bc g R) = \u221a(${mu} \u00d7 9.81 \u00d7 ${st.radius}) = ${fmt(formula)} km/h. This car ${balance} (understeer gradient ${fmt(Kus, 2)}\u00b0 per g). The driver steers like an expert and holds the speed with traction control.`),
      st.ran && JSON.stringify(st.ran) !== JSON.stringify(now) ? h('p', { class: 'stale' }, 'The numbers have changed since the last run: press Run to try them.') : null);

    const parts = [inputs];
    if (st.ran) {
      const run = cachedRun('cornering', st.ran, runCorner);
      const tEnd = run.rec.t.at(-1);
      const t = Math.min(tEnd, Math.max(0, st.t));
      const [word, cls] = WORDS[run.result.outcome];
      const arcEnd = RUNUP + st.ran.radius * Math.PI;
      const dist = run.rec.s;
      const xMax = Math.max(dist.at(-1), arcEnd + 20);
      const k = Math.min(dist.length - 1, Math.round(t / (run.rec.t[1] - run.rec.t[0])));
      const curveLines = [{ x: RUNUP, label: 'curve', color: 'var(--line)' }, { x: arcEnd, color: 'var(--line)' }, { x: dist[k], color: 'var(--muted)' }];
      const muRan = SURFACES[st.ran.surface], formulaRan = formulaLimit(muRan, st.ran.radius) * 3.6;
      parts.push(
        h('div', { class: 'row' },
          h('div', { class: 'panel grow' },
            h('h2', null, `Last run: ${st.ran.speed} km/h into a ${st.ran.radius} m curve, ${st.ran.surface}`),
            topView(run, t, { height: 380, carScale: 1.5, label: word }),
            h('div', { class: 'controls' },
              numField({ label: 'Replay time', unit: 's', value: Number(t.toFixed(2)), min: 0, max: Number(tEnd.toFixed(2)), step: 0.1, key: 'co-t', onChange: v => { stop(); api.set({ t: v }); } }),
              h('input', { type: 'range', min: 0, max: tEnd, step: 0.02, value: t, 'aria-label': 'Replay time', 'data-key': 'co-scrub', style: { width: '220px' }, oninput: e => { stop(); api.set({ t: Number(e.target.value) }); } }),
              h('button', { class: 'btn', 'data-key': 'co-play', onclick: () => play(api, 'co-t', tEnd, 6) }, 'Replay'))),
          h('div', { class: 'panel' },
            h('h2', null, 'What happened'),
            h('p', { class: `outcome ${cls}` }, `The car ${word}.`),
            readout([
              ['Textbook limit', `${fmt(formulaRan)} km/h`],
              ['Slowest in the curve', run.result.minV === null ? '\u2014' : `${fmt(run.result.minV)} km/h`],
              ['Peak sideways', `${fmt(run.result.peakG, 2)} g (grip allows ${muRan} g)`],
            ]),
            h('p', { class: 'hint', style: { maxWidth: '30ch' } }, 'Blue path: on the road. Orange: off it.'))),
        h('div', { class: 'panel' },
          h('h2', null, 'Along the run'),
          linePlot([{ pts: dist.map((s, i) => [s, run.rec.v[i] * 3.6]), color: 'var(--s1)', label: 'speed' }], {
            id: 'co-v', x: [0, xMax], y: [0, Math.max(st.ran.speed, formulaRan) * 1.15], height: 190, xLabel: 'distance (m)', yLabel: 'km/h',
            hlines: [{ y: formulaRan, label: '\u221a(\u03bcgR)', color: 'var(--s3)' }], vlines: curveLines, aria: 'Speed against distance',
          }),
          linePlot([{ pts: dist.map((s, i) => [s, Math.abs(run.rec.ay[i]) / G]), color: 'var(--s4)', label: 'sideways acceleration' }], {
            id: 'co-ay', x: [0, xMax], y: [0, Math.max(1.1 * muRan, 0.2)], height: 170, xLabel: 'distance (m)', yLabel: 'g',
            hlines: [{ y: muRan, label: 'grip limit \u03bc', color: 'var(--bad)' }], vlines: curveLines, aria: 'Sideways acceleration against distance',
          }),
          linePlot([
            { pts: dist.map((s, i) => [s, Math.min(1.05, run.rec.useF[i]) * 100]), color: 'var(--s1)', label: 'front tires' },
            { pts: dist.map((s, i) => [s, Math.min(1.05, run.rec.useR[i]) * 100]), color: 'var(--s2)', label: 'rear tires', dash: '6 4' },
          ], {
            id: 'co-use', x: [0, xMax], y: [0, 110], height: 190, xLabel: 'distance (m)', yLabel: 'grip used (%)',
            hlines: [{ y: 100, label: 'limit', color: 'var(--bad)' }], vlines: curveLines, aria: 'Tire grip used against distance',
          }),
          h('p', { class: 'hint' }, 'Grip used is the tires\u2019 force as a share of the most they can give. At 100% they slide: front first and the car runs wide (understeer); rear first and it spins (oversteer).')));
    }
    parts.push(h('div', { class: 'panel' }, h('h2', null, 'Your runs'),
      historyTable(st.history, [
        ['km/h', r => String(r.speed)], ['radius', r => `${r.radius} m`], ['road', r => r.surface], ['front', r => `${r.front}%`],
        ['tires F/R', r => `${r.gripF}/${r.gripR}%`], ['result', r => (WORDS[r.outcome] || ['?'])[0]], ['slowest', r => `${fmt(r.minV)} km/h`], ['peak', r => `${fmt(r.peakG, 2)} g`],
      ], { mark: (r, i) => i === 0 })));
    root.append(...parts);
  },

  check(st) {
    const runs = st.history.filter(r => INPUTS.every(k => k === 'speed' || r[k] === CHALLENGE[k]));
    if (!runs.length) return { pass: false, msg: 'Set wet road, a 50 m curve, 55% on the front and new tires (100/100), then run some speeds.' };
    const lim = challengeLimit();
    // the fastest listed hold that really holds when run again (a link's history could be made up)
    const holds = runs.filter(r => r.outcome === 'holds').sort((a, b) => b.speed - a.speed);
    const real = holds.find(r => verifiedEntry('cornering', inputsOf(r), entryOf).outcome === 'holds');
    const best = real ? real.speed : 0;
    if (best >= lim - 1) return { pass: true, msg: `${best} km/h holds; the simulated limit is ${lim} km/h, and \u221a(\u03bc g R) gives ${fmt(formulaLimit(0.6, 50) * 3.6)} km/h. A careful driver gets close to the textbook number, never past it for long.` };
    const failed = runs.filter(r => r.outcome !== 'holds').map(r => r.speed);
    const lowFail = failed.length ? Math.min(...failed) : null;
    return { pass: false, msg: `Fastest hold so far: ${best || 'none'} km/h${lowFail ? `; slowest failure: ${lowFail} km/h` : ''}. Close the gap to within 1 km/h of the limit.` };
  },

  csv(st) {
    if (!st.ran) return 'press Run first\n';
    const run = cachedRun('cornering', st.ran, runCorner);
    const r = run.rec;
    const rows = ['t_s,distance_m,x_m,y_m,speed_kmh,line_error_m,steer_deg,sideways_g,front_grip_used,rear_grip_used,body_slip_deg'];
    r.t.forEach((t, i) => rows.push([t.toFixed(2), r.s[i].toFixed(2), r.X[i].toFixed(2), r.Y[i].toFixed(2), (r.v[i] * 3.6).toFixed(2), r.e[i].toFixed(3),
      (r.delta[i] * 180 / Math.PI).toFixed(2), (r.ay[i] / G).toFixed(3), r.useF[i].toFixed(3), r.useR[i].toFixed(3), (r.beta[i] * 180 / Math.PI).toFixed(2)].join(',')));
    return rows.join('\n') + '\n';
  },
};
