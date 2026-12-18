// SPDX-License-Identifier: GPL-2.0-only
// Track geometry, the bicycle-model car and the drivers, checked against closed forms.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { rk4Step } from '../engine/sim.js';
import * as T from '../engine/track.js';
import * as V from '../engine/vehicle.js';
import * as D from '../engine/drive.js';

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b} (tol ${tol})`);
const segLen = segs => segs.reduce((s, g) => s + (g.straight ?? (g.arc * Math.abs(g.angle) * Math.PI) / 180), 0);

// ---------- track ----------

test('both tracks close on themselves, and their length is the sum of their segments', () => {
  for (const id of Object.keys(T.TRACKS)) {
    const tr = T.track(id);
    assert.ok(tr.closed, `${id} is closed`);
    close(tr.length, segLen(T.TRACKS[id].segments), 1e-9, id);
  }
});

test('curvature is 1/R in arcs (signed by direction) and 0 on straights; projection finds the offset', () => {
  const tr = T.buildTrack([{ straight: 50 }, { arc: 20, angle: 90 }, { arc: 40, angle: -45 }]);
  const at = s => tr.pts[Math.round(s / 0.5)].kappa;
  assert.equal(at(25), 0); close(at(60), 1 / 20, 1e-12); close(at(50 + 10 * Math.PI + 10), -1 / 40, 1e-12);
  // a point 2 m to the left of the start straight
  const p = T.project(tr, 10, 2, 0);
  close(p.e, 2, 1e-9); close(p.s, 10, 1e-9);
  // and 1.5 m outside the left arc: radius 21.5 from its centre (50, 20), halfway round
  const c = { x: 50, y: 20 }, a = -Math.PI / 2 + Math.PI / 4;
  const q = T.project(tr, c.x + 21.5 * Math.cos(a), c.y + 21.5 * Math.sin(a), 140);
  close(q.e, -1.5, 0.01, 'outside of a left curve is to the right');
});

test('speed profile: never above sqrt(a/|kappa|), and never accelerates or brakes harder than allowed', () => {
  const tr = T.track('club');
  // the true spacing to the next point: segments are split into whole steps, so it is not always 0.5 m
  const gap = i => (i + 1 < tr.pts.length ? tr.pts[i + 1].s : tr.length) - tr.pts[i].s;
  const opts = { lat: 7, brake: 6, accel: 3, vMax: 40 };
  const v = T.speedProfile(tr, opts);
  tr.pts.forEach((p, i) => assert.ok(v[i] <= Math.min(opts.vMax, p.kappa ? Math.sqrt(opts.lat / Math.abs(p.kappa)) : Infinity) + 1e-9));
  for (let i = 0; i < v.length; i++) {
    const j = (i + 1) % v.length, dv2 = v[j] ** 2 - v[i] ** 2;
    assert.ok(dv2 <= 2 * opts.accel * gap(i) + 1e-9 && -dv2 <= 2 * opts.brake * gap(i) + 1e-9, `at ${i}`);
  }
  // From the last (20 m) corner to the first (50 m) sweeper is 9.4146 + 200 m of straight. Accelerating
  // at 3 from sqrt(7*20) and braking at 6 for sqrt(7*50) meet where 140 + 6 s = 350 + 12 (209.4146 - s).
  const s0 = (350 + 12 * 209.4146 - 140) / 18;
  close(Math.max(...v), Math.sqrt(140 + 6 * s0), 0.05, 'peak speed on the long straight');
});

test('track lookups go by arc length, not by assuming every point is 0.5 m apart', () => {
  const tr = T.track('club');
  // the points' spacing differs slightly from segment to segment: by the end of the lap, s / 0.5 is
  // a whole point away from the right index
  const last = tr.pts.length - 1;
  assert.ok(Math.abs(tr.pts[last].s - last * 0.5) > 0.5, 'the spacing really is uneven');
  for (const s of [0, 0.2, 100, 300.3, 500, 700, tr.pts[last].s, tr.length - 1e-9]) {
    const i = T.indexAt(tr, s);
    assert.ok(tr.pts[i].s <= s + 1e-12 && (i === last || tr.pts[i + 1].s > s), `index at ${s}`);
    const n = T.nearestIndex(tr, s);
    const dist = j => { const d = Math.abs(tr.pts[j].s - s); return Math.min(d, tr.length - d); }; // round the lap
    assert.ok(dist(n) <= dist(i) + 1e-12 && (i === last || dist(n) <= dist(i + 1) + 1e-12), `nearest at ${s}`);
  }
  // a point ahead lies on the centreline, the right distance along it, wrapping past the start
  for (const [s, ahead] of [[700, 10], [710, 8], [100, 0.3]]) {
    const p = T.pointAhead(tr, s, ahead), target = (s + ahead) % tr.length;
    const j = T.nearestIndex(tr, target);
    assert.ok(Math.hypot(p.x - tr.pts[j].x, p.y - tr.pts[j].y) <= Math.abs(tr.pts[j].s - target) + 1e-6, `point ahead of ${s}`);
  }
});

// ---------- tyre and car ----------

test('magic-formula tyre: slope C at small slip, peak Fmax at peakSlip, about 81% when sliding', () => {
  const C = 120000, F = 8000;
  close(V.tyreForce(C, 1e-6, F) / 1e-6, C, C * 1e-6);
  close(V.tyreForce(C, V.peakSlip(C, F), F), F, 1e-6);
  for (const a of [0.5, 1, 1.4]) assert.ok(V.tyreForce(C, a * V.peakSlip(C, F), F) <= F + 1e-9);
  close(V.tyreForce(C, 1.5, F) / F, Math.sin(V.SHAPE * Math.atan((C / (V.SHAPE * F)) * 1.5)), 1e-12);
});

// Hold steering and speed (by forcing vx) and integrate until steady.
function steady(car, delta, v, tEnd = 20) {
  const m = V.bicycle(car);
  const f = (t, x, u) => { const d = m.f(t, x, u); d[3] = 0; return d; }; // speed held exactly
  let x = [0, 0, 0, v, 0, 0, delta];
  for (let k = 0; k < tEnd / 0.002; k++) x = rk4Step(f, k * 0.002, x, [delta, 0], 0.002);
  return x;
}

test('steady cornering in the linear range matches the yaw-rate gain v / (L + K v^2)', () => {
  // Small steering at modest speed, so the tyres stay linear; drag is irrelevant (speed is held).
  for (const share of [0.45, 0.55, 0.62]) {
    const car = { ...V.CAR, frontShare: share, CdA: 0 };
    const K = V.understeerGradient(car), L = car.L;
    for (const v of [10, 20]) {
      const delta = 0.004;
      const x = steady(car, delta, v);
      // the formula is the small-angle linearization, so allow 0.1%
      close(x[5], (v / (L + K * v * v)) * delta, 1e-3 * Math.abs(x[5]), `front ${share}, v ${v}`);
    }
  }
});

test('a neutral-steer car (b/Cf = a/Cr) turns with yaw rate v delta / L', () => {
  const car = { ...V.CAR, frontShare: 0.5, CdA: 0 };
  close(V.understeerGradient(car), 0, 1e-15);
  const x = steady(car, 0.003, 15);
  close(x[5], (15 * 0.003) / car.L, 1e-6);
});

test('sideways acceleration can never exceed mu g, however hard the car is steered', () => {
  for (const mu of [1, 0.6, 0.3]) {
    const m = V.bicycle({ ...V.CAR, mu });
    let x = [0, 0, 0, 25, 0, 0, 0], worst = 0;
    for (let k = 0; k < 3000; k++) {
      const u = [0.3, 0];
      const F = m.forces(x, u);
      worst = Math.max(worst, Math.abs(F.Fyf * Math.cos(x[6]) + F.Fyr) / V.CAR.m);
      x = rk4Step(m.f, k * 0.001, x, u, 0.001);
    }
    assert.ok(worst <= mu * V.G * (1 + 1e-9), `mu ${mu}: ${worst}`);
  }
});

test('driving straight with no steering stays on the line', () => {
  const m = V.bicycle(V.CAR);
  let x = [0, 0, 0, 20, 0, 0, 0];
  for (let k = 0; k < 2000; k++) x = rk4Step(m.f, k * 0.005, x, [0, 300], 0.005);
  assert.equal(x[1], 0); assert.equal(x[2], 0);
});

// ---------- drivers and laps ----------

test('a gentle lap of the oval is clean and takes about length / speed', () => {
  const run = D.drive({ track: 'oval', steer: { type: 'pursuit', lookahead: 8 }, speed: { mode: 'constant', v: 15 } });
  assert.equal(run.outcome, 'finished');
  assert.equal(run.summary.offTime, 0);
  close(run.summary.time, T.track('oval').length / 15, 0.01 * T.track('oval').length / 15);
});

test('the expert driver gets within 5% of sqrt(mu g R), and no faster than it, for radii 20-80 m', () => {
  // At the limit entry speed, the slowest speed in the curve (traction control sheds a little speed
  // there) must be at most the textbook limit, and the entry speed at least 95% of it.
  const steer = { type: 'expert', gain: 0.5 };
  for (const [mu, R] of [[0.6, 50], [0.3, 80], [1, 30], [1, 20], [0.6, 80]]) {
    const lim = D.cornerLimit({ R, car: { mu }, steer, lo: 10, hi: 200 });
    const f = D.formulaLimit(mu, R) * 3.6;
    const run = D.drive({ track: D.cornerTrack(R), car: { mu }, steer, speed: { mode: 'constant', v: lim / 3.6 } });
    const inCurve = run.rec.s.map((s, k) => (s > 120 && s < 120 + Math.PI * R ? run.rec.v[k] * 3.6 : Infinity));
    const minV = Math.min(...inCurve);
    assert.ok(lim >= 0.95 * f, `mu ${mu} R ${R}: holds only up to ${lim}, formula ${f}`);
    assert.ok(minV <= f * 1.01, `mu ${mu} R ${R}: ${minV} km/h in the curve beats the formula ${f}`);
  }
});

test('worn rear tyres spin the car; worn front tyres run it wide', () => {
  const at = car => D.cornerOutcome(D.drive({ track: D.cornerTrack(50), car, steer: { type: 'expert', gain: 0.5 }, speed: { mode: 'constant', v: 60 / 3.6 } }));
  assert.equal(at({ mu: 0.6 }), 'holds');
  assert.equal(at({ mu: 0.6, rearGrip: 0.8 }), 'spun');
  assert.equal(at({ mu: 0.6, frontGrip: 0.8 }), 'wide');
});

// ---------- the challenges stay solvable ----------

test('tab 15 challenge: the wet 50 m curve holds up to 62 km/h', () => {
  assert.equal(D.cornerLimit({ R: 50, car: { mu: 0.6, frontShare: 0.55, frontGrip: 1, rearGrip: 1 }, steer: { type: 'expert', gain: 0.5 }, lo: 20, hi: 120 }), 62);
});

test('tab 16 challenge: pure pursuit at 35 km/h passes for lookaheads of 2-5 m only', () => {
  const ok = Ld => {
    const r = D.drive({ track: 'club', car: { mu: 1 }, steer: { type: 'pursuit', lookahead: Ld }, speed: { mode: 'constant', v: 35 / 3.6 } });
    return r.outcome === 'finished' && r.summary.offTime === 0 && !r.summary.spun && r.summary.worst <= 0.55;
  };
  assert.deepEqual([1.5, 2, 3.5, 5, 6, 10].map(ok), [false, true, true, true, false, false]);
});

test('tab 17 challenge: under 39 s needs most of the grip; all of it plus more spins', () => {
  const lap = (grip, brake) => {
    const r = D.drive({ track: 'club', car: { mu: 1 }, steer: { type: 'expert', gain: 0.5 }, speed: { mode: 'plan', lat: grip * V.G, brake: brake * V.G, accel: 0.3 * V.G, vMax: 120 / 3.6 } });
    return { clean: r.outcome === 'finished' && r.summary.offTime === 0 && !r.summary.spun, time: r.summary.time };
  };
  const a = lap(0.6, 0.4), b = lap(0.9, 0.8), c = lap(1.1, 0.8);
  assert.ok(a.clean && a.time > 39, `60%: ${a.time}`);
  assert.ok(b.clean && b.time < 39, `90%: ${b.time}`);
  assert.ok(!c.clean, '110% leaves the road or spins');
});

test('speed planning facts quoted in the instructor notes and the tab 17 message', () => {
  const DRIVER = { type: 'expert', gain: 0.5 };
  const lap = speed => D.drive({ track: 'club', car: { mu: 1 }, steer: DRIVER, speed });
  const clean = r => r.outcome === 'finished' && r.summary.offTime === 0 && !r.summary.spun;
  const c48 = lap({ mode: 'constant', v: 48 / 3.6 }), c49 = lap({ mode: 'constant', v: 49 / 3.6 });
  assert.ok(clean(c48) && !clean(c49), 'best constant speed is 48 km/h');
  close(c48.summary.time, 54.3, 0.05, '48 km/h lap time');
  const planned = (grip, brake) => lap({ mode: 'plan', lat: (grip / 100) * V.G, brake: brake * V.G, accel: 0.3 * V.G, vMax: 120 / 3.6 });
  const under39 = r => clean(r) && Number(r.summary.time.toFixed(1)) < 39;
  for (const [g, b] of [[90, 0.8], [95, 0.5], [100, 0.4], [105, 0.4]]) assert.ok(under39(planned(g, b)), `${g}% ${b} g passes`);
  for (const [g, b] of [[90, 0.6], [95, 0.4], [85, 1.2]]) assert.ok(!under39(planned(g, b)) && clean(planned(g, b)), `${g}% ${b} g is clean but too slow`);
  for (const [g, b] of [[105, 0.6], [110, 0.4]]) assert.ok(!clean(planned(g, b)), `${g}% ${b} g does not finish clean`);
});
