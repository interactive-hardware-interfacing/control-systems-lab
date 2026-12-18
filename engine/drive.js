// SPDX-License-Identifier: GPL-2.0-only
// Driving a car along a track: steering controllers, a speed controller, and the run loop.
import { rk4Step } from './sim.js';
import { bicycle, CAR, G, understeerGradient } from './vehicle.js';
import { buildTrack, project, pointAhead, speedProfile, track as namedTrack } from './track.js';

const wrap = a => Math.atan2(Math.sin(a), Math.cos(a));

/** Curvature of the centreline at arc length s (clamped on open tracks, wrapped on laps). */
function curvatureAt(tr, s) {
  const ds = tr.pts[1].s - tr.pts[0].s, n = tr.pts.length;
  const i = tr.closed ? ((Math.round(s / ds) % n) + n) % n : Math.min(n - 1, Math.max(0, Math.round(s / ds)));
  return tr.pts[i].kappa;
}

/**
 * A single corner for the cornering tab: a straight run-up, an arc of radius R through `angle`
 * degrees (left), and a straight exit. Not a closed lap.
 */
export function cornerTrack(R, angle = 180, { runup = 120, exit = 120, width = 7 } = {}) {
  return buildTrack([{ straight: runup }, { arc: R, angle }, { straight: exit }], { width });
}

/**
 * Steering controllers. Each returns the commanded front-wheel angle (rad) from the car's state.
 *   pursuit: aim the car at a point `lookahead` metres further along the centreline (pure pursuit:
 *            delta = atan(2 L sin(alpha) / d), where alpha is the angle to that point seen from the rear
 *            axle and d its distance).
 *   stanley: point the front wheels along the track, plus a correction for the front axle's distance
 *            e from the centreline: delta = heading error - atan(k e / (v + 1)).
 *   expert : Stanley plus curvature feedforward, the steering a curve of curvature kappa needs at speed v:
 *            delta_ff = L kappa + K_us v^2 kappa (understeer gradient), taken slightly ahead to cover the
 *            steering lag. The cornering tab's driver.
 */
export function steering(ctrl, tr, geo) {
  const L = geo.a + geo.b;
  let hint = 0;
  return x => {
    const [X, Y, psi, vx] = x;
    if (ctrl.type === 'stanley' || ctrl.type === 'expert') {
      const fx = X + geo.a * Math.cos(psi), fy = Y + geo.a * Math.sin(psi);
      const p = project(tr, fx, fy, hint); hint = p.i;
      let d = wrap(p.heading - psi) - Math.atan((ctrl.gain * p.e) / (Math.max(vx, 0) + 1));
      if (ctrl.type === 'expert') {
        const ahead = Math.max(vx, 0) * 0.2; // about one steering time constant and a bit
        const kappa = curvatureAt(tr, p.s + ahead);
        d += L * kappa + (geo.Kus || 0) * vx * vx * kappa;
      }
      return d;
    }
    const rx = X - geo.b * Math.cos(psi), ry = Y - geo.b * Math.sin(psi);
    const p = project(tr, X, Y, hint); hint = p.i;
    const tgt = pointAhead(tr, p.s, ctrl.lookahead);
    const alpha = wrap(Math.atan2(tgt.y - ry, tgt.x - rx) - psi);
    const d = Math.hypot(tgt.x - rx, tgt.y - ry);
    return Math.atan((2 * L * Math.sin(alpha)) / d);
  };
}

/**
 * Drive one lap (or along an open track to its end).
 * opts:
 *   track    : a built track (buildTrack, cornerTrack) or a name from TRACKS
 *   car      : overrides of CAR (mu, rearGrip, frontShare, ...)
 *   steer    : { type: 'pursuit', lookahead } or { type: 'stanley', gain }
 *   speed    : { mode: 'constant', v } (m/s), or { mode: 'plan', lat, brake, accel, vMax } (m/s^2, m/s)
 *   Ts       : controller sample time (s); dt: integration step (s)
 * Returns per-sample records, the outcome and summary numbers.
 */
export function drive({ track: trk, car: carOpts = {}, steer, speed, Ts = 0.02, dt = 0.005, tMax = 240 }) {
  const tr = typeof trk === 'string' ? namedTrack(trk) : trk;
  const car = { ...CAR, ...carOpts };
  const model = bicycle(car);
  const geo = { a: model.a, b: model.b, Kus: understeerGradient(car) };
  const steerOf = steering(steer, tr, geo);
  const closed = tr.closed;
  const profile = speed.mode === 'plan' ? speedProfile(tr, speed) : null;
  const ds = tr.pts[1].s - tr.pts[0].s;
  const vRefAt = s => {
    if (!profile) return speed.v;
    const i = Math.min(profile.length - 1, Math.max(0, Math.round((((s % tr.length) + tr.length) % tr.length) / ds)));
    return profile[i];
  };
  const v0 = vRefAt(0);
  let x = [tr.pts[0].x, tr.pts[0].y, tr.pts[0].heading, v0, 0, 0, 0];
  const perSample = Math.max(1, Math.round(Ts / dt)), h = Ts / perSample;
  const kv = 1.5; // 1/s: speed loop gain (force = m kv (vRef - v)), about a 0.7 s time constant
  const halfFree = tr.width / 2 - 0.9; // the car is 1.8 m wide: off track once its centre is this far out
  const rec = { t: [], X: [], Y: [], psi: [], v: [], e: [], s: [], delta: [], Fx: [], ay: [], beta: [], useF: [], useR: [], vRef: [] };
  let hint = 0, progress = 0, lastS = 0, outcome = 'finished';
  let u = [0, 0];
  const total = closed ? tr.length : tr.length - 5;
  for (let k = 0; ; k++) {
    const t = k * h;
    if (k % perSample === 0) {
      const p = project(tr, x[0], x[1], hint); hint = p.i;
      let dS = p.s - lastS;
      if (closed && dS < -tr.length / 2) dS += tr.length;
      if (closed && dS > tr.length / 2) dS -= tr.length;
      progress += dS; lastS = p.s;
      // look ahead a little so braking for a corner starts before the corner, not in it
      const vRef = profile ? Math.min(vRefAt(p.s), vRefAt(p.s + Math.max(x[3], 0) * 0.6)) : speed.v;
      const delta = Math.max(-car.maxSteer, Math.min(car.maxSteer, steerOf(x)));
      let Fx = Math.max(-car.maxBrake, Math.min(car.maxDrive, car.m * kv * (vRef - x[3])));
      // Traction control: drive force may only use the rear tyres' grip that cornering leaves spare
      // (90% of it), so pressing on in a curve slows the car rather than spinning it.
      if (Fx > 0) {
        const side = model.forces(x, [delta, 0]);
        Fx = Math.min(Fx, 0.9 * Math.sqrt(Math.max(0, (model.muR * model.Fzr) ** 2 - side.Fyr ** 2)));
      }
      u = [delta, Fx];
      const F = model.forces(x, u);
      const ay = (F.Fyf * Math.cos(x[6]) + F.Fyr + F.fxF * Math.sin(x[6])) / car.m;
      rec.t.push(t); rec.X.push(x[0]); rec.Y.push(x[1]); rec.psi.push(x[2]); rec.v.push(x[3]);
      rec.e.push(p.e); rec.s.push(progress); rec.delta.push(delta); rec.Fx.push(Fx); rec.ay.push(ay);
      rec.beta.push(Math.atan2(x[4], Math.max(x[3], 0.5))); rec.useF.push(F.useF); rec.useR.push(F.useR); rec.vRef.push(vRef);
      if (progress >= total) break;
      // A run ends when the car is well off the road (into the gravel) or turned more than 45 degrees
      // to its direction of travel: after that, the model (and the driver) are no longer meaningful.
      if (Math.abs(p.e) > halfFree + 4) { outcome = 'off'; break; }
      if (Math.abs(rec.beta.at(-1)) > Math.PI / 4) { outcome = 'spun'; break; }
      if (x[3] < 0.5) { outcome = 'stalled'; break; }
      if (t >= tMax) { outcome = 'timeout'; break; }
    }
    x = rk4Step(model.f, t, x, u, h);
  }
  return { rec, outcome, summary: summarize(rec, halfFree, tr), track: tr, car, halfFree };
}

const SPIN = (20 * Math.PI) / 180; // body slip angle beyond which the car is spinning, not cornering

/** Lap time, worst line error, time off the road, peak sideways acceleration, and whether it spun. */
export function summarize(rec, halfFree, tr) {
  const n = rec.t.length, Ts = n > 1 ? rec.t[1] - rec.t[0] : 0;
  let worst = 0, off = 0, maxAy = 0, spun = false, firstOff = null, offSide = 0;
  for (let i = 0; i < n; i++) {
    worst = Math.max(worst, Math.abs(rec.e[i]));
    maxAy = Math.max(maxAy, Math.abs(rec.ay[i]));
    if (Math.abs(rec.beta[i]) > SPIN) spun = true;
    if (Math.abs(rec.e[i]) > halfFree) {
      off += Ts;
      if (firstOff === null) { firstOff = i; offSide = Math.sign(rec.e[i]); }
    }
  }
  return { time: rec.t[n - 1], worst, offTime: off, maxAy, spun, firstOff, offSide, distance: rec.s[n - 1], trackLength: tr.length };
}

/**
 * What happened in a corner, judged by what happened first:
 *   'holds' : stayed on the road without spinning
 *   'wide'  : ran off the road (on the outside of the curve) before any spin
 *   'spun'  : the car turned more than 20 degrees to its direction of travel before leaving the road
 */
export function cornerOutcome(run) {
  const { rec, summary } = run;
  if (!summary.spun && summary.offTime === 0) return 'holds';
  const iSpin = rec.beta.findIndex(b => Math.abs(b) > SPIN);
  const iOff = summary.firstOff ?? Infinity;
  return iSpin !== -1 && iSpin < iOff ? 'spun' : 'wide';
}

/** The fastest constant speed (whole km/h, from lo to hi) at which the corner is held. */
export function cornerLimit({ R, car, steer, lo = 20, hi = 160 }) {
  const tr = cornerTrack(R);
  const holds = kmh => cornerOutcome(drive({ track: tr, car, steer, speed: { mode: 'constant', v: kmh / 3.6 } })) === 'holds';
  if (!holds(lo)) return null;
  let a = lo, b = hi;
  if (holds(b)) return b;
  while (b - a > 1) { const mid = Math.round((a + b) / 2); if (holds(mid)) a = mid; else b = mid; }
  return a;
}

/** sqrt(mu g R): the textbook top speed for a curve of radius R, in m/s. */
export function formulaLimit(mu, R) { return Math.sqrt(mu * G * R); }
