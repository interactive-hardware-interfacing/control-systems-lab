// SPDX-License-Identifier: GPL-2.0-only
// Ready-made experiments that tabs and tests share, so both run exactly the same code.
import { simulate } from './sim.js';
import { car, flatRoadForce, roadGrade, room, dcMotor, MOTOR, cartPole, CARTPOLE, cartPoleLinear, drone, DRONE, firstOrder } from './plants.js';
import { ackermann } from './linear.js';
import { pid } from './pid.js';

// ---------- Tab 1: cruise control on a hill ----------

export const CRUISE = {
  vSet: 100 / 3.6,      // 100 km/h in m/s
  mass: 1200,           // kg, what the cruise control was calibrated for
  extraLoad: 400,       // kg of passengers and luggage when "loaded" is on
  forceLimit: 1500,     // N, a small engine, when the limit is on
  noise: 0.5 / 3.6,     // m/s, speedometer noise when noise is on (0.5 km/h)
  Ts: 0.1,              // s, controller sample time
  tEnd: 50,             // s
  road: { start: 250, ramp: 60, length: 350 },
};

/**
 * Drive at 100 km/h over a hill.
 *   mode 'open'   : the engine force stays at what holds 100 km/h on flat road for the calibrated
 *                   mass (no measurement at all).
 *   mode 'closed' : that same force plus Kp times the speed error (measured speed, so noise counts).
 * Returns the simulation plus the road description, with speeds in m/s.
 */
export function cruise({ mode, kp, grade, loaded = false, limit = false, noise = false, seed = 7 }) {
  const C = CRUISE;
  const road = { ...C.road, grade };
  const m = C.mass + (loaded ? C.extraLoad : 0);
  const F0 = flatRoadForce({ m: C.mass }, C.vSet);           // calibrated for the empty car
  const Ftrue = flatRoadForce({ m }, C.vSet);                // what the real car needs on flat road
  const plant = car({ m, road, v0: C.vSet, F0: Ftrue });     // starts cruising steadily on the flat
  plant.x0[0] = C.vSet;
  // Before the hill the open-loop car settles to the speed where F0 balances its drag; start it there
  // so the plot shows the hill's effect, not a start-up transient.
  if (mode === 'open') plant.x0 = [steadySpeed(m, F0), 0, F0];
  const controller = mode === 'open' ? () => F0 : (t, v) => F0 + kp * (C.vSet - v);
  const sim = simulate(plant, controller, {
    tEnd: C.tEnd, dt: 0.01, Ts: C.Ts,
    limits: limit ? [0, C.forceLimit] : [0, Infinity],
    noise: noise ? C.noise : 0, seed, points: 800,
  });
  sim.position = sim.x[1];
  sim.grade = sim.x[1].map(s => roadGrade(s, road));
  sim.force = sim.x[2];
  sim.road = road;
  return sim;
}

/** Flat-road speed at which engine force F balances drag and rolling resistance (bisection). */
export function steadySpeed(m, F) {
  let lo = 0, hi = 100;
  for (let i = 0; i < 80; i++) {
    const mid = (lo + hi) / 2;
    if (flatRoadForce({ m }, mid) < F) lo = mid; else hi = mid;
  }
  return (lo + hi) / 2;
}

/**
 * How much the commanded engine force jumps around (N, standard deviation) while cruising on the flat
 * before the hill (from 1 s to 8 s). Without noise it is 0; with noise it is about Kp times the
 * noise, which passengers feel as a jerky ride.
 */
export function throttleJitter(sim) {
  const u = sim.u.filter((_, i) => sim.t[i] >= 1 && sim.t[i] <= 8);
  const mean = u.reduce((a, b) => a + b, 0) / u.length;
  return Math.sqrt(u.reduce((a, b) => a + (b - mean) ** 2, 0) / u.length);
}

/** Largest speed error (km/h) after time `from`, ignoring sensor noise (true speed). */
export function worstErrorKmh(sim, from = 0) {
  let worst = 0;
  sim.t.forEach((t, i) => { if (t >= from) worst = Math.max(worst, Math.abs(sim.y[i] - CRUISE.vSet) * 3.6); });
  return worst;
}

// ---------- Tab 4: thermostat with hysteresis ----------

export const ROOM = {
  Cr: 4e5,        // J/K, the room's air, walls and furniture
  Rw: 0.01,         // K/W, walls and windows to outside (UA = 100 W/K)
  P: 2500,          // W, heater power when on
  Ch: 1.5e5,        // J/K, the radiator
  Rh: 0.004,        // K/W, radiator to room (250 W/K)
  Tout: 5,          // deg C outside
  setpoint: 21,     // deg C
  Ts: 10,           // s, how often the thermostat reads the sensor
  noise: 0.15,      // deg C, sensor noise when noise is on
  hours: 4,
};

/**
 * Run an on/off thermostat with a hysteresis band of width `band` (deg C) centred on the setpoint:
 * the heater turns on below setpoint - band/2 and off above setpoint + band/2, and otherwise keeps
 * its last state. Starts with the room at 17 deg C and the radiator cold.
 */
export function thermostat({ band, noise = false, radiator = true, seed = 11, setpoint = ROOM.setpoint, hours = ROOM.hours, Ts = ROOM.Ts }) {
  const R = ROOM;
  const plant = room({ Cr: R.Cr, Rw: R.Rw, P: R.P, Tout: R.Tout, T0: 19, radiator, Ch: R.Ch, Rh: R.Rh, Th0: 19 });
  let on = 0;
  const controller = (t, T) => {
    if (T < setpoint - band / 2) on = 1;
    else if (T > setpoint + band / 2) on = 0;
    return on;
  };
  const sim = simulate(plant, controller, { tEnd: hours * 3600, dt: 1, Ts, noise: noise ? R.noise : 0, seed, points: 1500 });
  sim.radiatorTemp = radiator ? sim.x[1] : null;
  return sim;
}

/** Temperature range (min, max) after time `from` seconds, from the true room temperature. */
export function tempRange(sim, from) {
  let lo = Infinity, hi = -Infinity;
  sim.t.forEach((t, i) => { if (t >= from) { lo = Math.min(lo, sim.y[i]); hi = Math.max(hi, sim.y[i]); } });
  return [lo, hi];
}

// ---------- Unit B: PID on a DC motor, a cart-pole and a drone ----------

export const LOAD = 0.005; // N m: a load torque applied partway through a run (a hand resting on the shaft)

/**
 * Speed control of the DC motor: setpoint w* (rad/s) from t = 0.02 s; optional load torque from tLoad.
 * ctrl: { Kp, Ki = 0, Kd = 0, Ts, antiWindup, dOnMeasurement } (V per rad/s, ...).
 */
export function motorSpeedRun({ Kp, Ki = 0, Kd = 0, Ts = 0.001, setpoint = 100, limit = true, load = false, noise = false,
  antiWindup = 'clamp', tEnd = 0.6, tLoad = 0.3, seed = 3 }) {
  const ref = t => (t >= 0.02 ? setpoint : 0);
  const plant = dcMotor({ ...MOTOR, output: 'speed', load: t => (load && t >= tLoad ? LOAD : 0) });
  const limits = limit ? [-MOTOR.Vmax, MOTOR.Vmax] : null;
  const c = pid({ Kp, Ki, Kd, Ts, limits, antiWindup, ref });
  const sim = simulate(plant, c, { tEnd, dt: Math.min(1e-4, Ts), Ts, limits, noise: noise ? 2 : 0, seed, points: 1500 });
  sim.ref = sim.t.map(ref);
  sim.speed = sim.x[1];
  return sim;
}

/**
 * Position control (a servo) of the same motor: a step of `step` degrees at t = 0.05 s and a load
 * torque from tLoad. Angles in the result are in degrees.
 */
export function servoRun({ Kp, Ki, Kd, Ts = 0.001, step = 90, limit = true, load = true, antiWindup = 'clamp', dOnMeasurement = true,
  tEnd = 1.5, tLoad = 0.8 }) {
  const target = (step * Math.PI) / 180;
  const ref = t => (t >= 0.05 ? target : 0);
  const plant = dcMotor({ ...MOTOR, tauS: 0, output: 'position', load: t => (load && t >= tLoad ? LOAD : 0) });
  const limits = limit ? [-MOTOR.Vmax, MOTOR.Vmax] : null;
  const c = pid({ Kp, Ki, Kd, Ts, limits, antiWindup, dOnMeasurement, ref });
  const parts = { P: [], I: [], D: [] };
  const wrapped = (t, y) => { const u = c(t, y); parts.P.push([t, c.parts.P]); parts.I.push([t, c.parts.I]); parts.D.push([t, c.parts.D]); return u; };
  const sim = simulate(plant, wrapped, { tEnd, dt: Math.min(1e-4, Ts), Ts, limits, points: 1500 });
  const deg = 180 / Math.PI;
  sim.angle = sim.y.map(v => v * deg);
  sim.ref = sim.t.map(t => ref(t) * deg);
  sim.parts = parts;
  return sim;
}

/** Step response numbers for a servo run: overshoot (%), 2% settling time after the step, and load recovery. */
export function servoMetrics(sim, { step = 90, tStep = 0.05, tLoad = 0.8 } = {}) {
  let peak = -Infinity, settle = null, sag = 0, recover = null;
  const band = 0.02 * step;
  for (let i = 0; i < sim.t.length; i++) {
    const t = sim.t[i], a = sim.angle[i];
    if (t >= tStep && t < tLoad) peak = Math.max(peak, a);
  }
  // settling: last time before the load step that the angle was outside the band
  let lastOut = tStep;
  for (let i = 0; i < sim.t.length && sim.t[i] < tLoad; i++) if (sim.t[i] >= tStep && Math.abs(sim.angle[i] - step) > band) lastOut = sim.t[i];
  settle = lastOut - tStep;
  let lastOutL = tLoad;
  for (let i = 0; i < sim.t.length; i++) {
    if (sim.t[i] < tLoad) continue;
    sag = Math.max(sag, Math.abs(sim.angle[i] - step));
    if (Math.abs(sim.angle[i] - step) > 1) lastOutL = sim.t[i];
  }
  recover = lastOutL - tLoad;
  return { overshoot: Math.max(0, ((peak - step) / step) * 100), settle, sag, recover, final: sim.angle.at(-1) };
}

// ---------- Tab 7: sampled PI on the motor's speed, coil neglected ----------

/** The motor's speed as a first-order system (coil inductance neglected): K = 19.84 rad/s per V, tau = 79 ms. */
export const SPEED1 = (() => {
  const { R, Kt, Ke, J, b } = MOTOR;
  const den = b * R + Kt * Ke;
  return { K: Kt / den, tau: (J * R) / den };
})();

/** A PI speed loop on SPEED1 sampled every Ts, with a 100 rad/s step at t = 0. No voltage limit. */
export function sampledRun({ Kp, Ki, Ts, tEnd = 1, setpoint = 100 }) {
  const plant = firstOrder({ K: SPEED1.K, tau: SPEED1.tau });
  const c = pid({ Kp, Ki, Kd: 0, Ts, ref: () => setpoint });
  return simulate(plant, c, { tEnd, dt: Math.min(Ts, 5e-4), Ts, points: 2000 });
}

/**
 * Exact discrete-time answer for proportional control of K / (tau s + 1) through a zero-order hold:
 * the sampled loop is y[k+1] = a y[k] + (1 - a) K Kp (r - y[k]), a = exp(-Ts / tau), so its pole is
 * p = a - (1 - a) K Kp. It oscillates (alternating sign) when p < 0 and is unstable when p < -1, i.e.
 * K Kp > (1 + a) / (1 - a).
 */
export function sampledPole(K, tau, Kp, Ts) {
  const a = Math.exp(-Ts / tau);
  return { a, pole: a - (1 - a) * K * Kp, criticalGain: (1 + a) / ((1 - a) * K) };
}

// ---------- Tab 8: the same PID on three plants ----------

export const GALLERY = {
  motor: { name: 'Motor position', unit: '\u00b0', step: 90, tEnd: 2.5 },
  pendulum: { name: 'Inverted pendulum', unit: '\u00b0', start: 8, tEnd: 4 },
  drone: { name: 'Drone altitude', unit: 'm', from: 1, to: 5, tEnd: 6 },
};

/**
 * Run PID on one of the gallery plants. gains: { Kp, Ki, Kd } in each plant's own units:
 *   motor:    volts per radian of angle error (a 90 degree step, load torque at 0.8 s)
 *   pendulum: newtons of cart force per radian of lean (starting 8 degrees from upright, aiming for 0)
 *   drone:    newtons of thrust per metre of height error, on top of the hover thrust m g (1 m to 5 m)
 * Returns the simulation with `out` (the plotted output, in the plant's display unit) and `ref`.
 */
export function galleryRun(plantId, { Kp, Ki, Kd }, { Ts = 0.002 } = {}) {
  const deg = 180 / Math.PI;
  if (plantId === 'motor') {
    const sim = servoRun({ Kp, Ki, Kd, Ts, tEnd: GALLERY.motor.tEnd });
    return { ...sim, out: sim.angle, ref: sim.ref, limit: [-MOTOR.Vmax, MOTOR.Vmax] };
  }
  if (plantId === 'pendulum') {
    const P = CARTPOLE;
    const plant = cartPole({ ...P, theta0: GALLERY.pendulum.start / deg });
    // Push the cart under the pole: force = PID acting on the lean (reference 0), with the sign flipped
    // because a positive lean needs a positive push.
    const c = pid({ Kp, Ki, Kd, Ts, limits: [-P.Fmax, P.Fmax], ref: () => 0 });
    const ctrl = (t, th) => -c(t, th);
    const sim = simulate(plant, ctrl, { tEnd: GALLERY.pendulum.tEnd, dt: 5e-4, Ts, limits: [-P.Fmax, P.Fmax], points: 1500 });
    return { ...sim, out: sim.y.map(v => v * deg), ref: sim.t.map(() => 0), cart: sim.x[0], limit: [-P.Fmax, P.Fmax] };
  }
  const D = DRONE, g = GALLERY.drone;
  const plant = drone({ ...D, z0: g.from });
  const hover = D.m * 9.81;
  const c = pid({ Kp, Ki, Kd, Ts, limits: [0, D.Tmax], ref: t => (t >= 0.2 ? g.to : g.from), feedforward: () => hover });
  const sim = simulate(plant, c, { tEnd: g.tEnd, dt: 1e-3, Ts, limits: [0, D.Tmax], points: 1500 });
  return { ...sim, out: sim.y, ref: sim.t.map(t => (t >= 0.2 ? g.to : g.from)), limit: [0, D.Tmax] };
}

/** Did a gallery run meet that plant's goal? Returns { pass, note }. */
export function galleryGoal(plantId, sim) {
  if (!sim.out.every(Number.isFinite)) return { pass: false, note: 'blew up' };
  if (plantId === 'motor') {
    const m = servoMetrics(sim, {});
    const pass = m.overshoot <= 10 && m.settle <= 0.35 && Math.abs(m.final - 90) <= 0.3;
    return { pass, note: `${m.overshoot.toFixed(1)}% over, settled in ${m.settle.toFixed(2)} s, ${Math.abs(m.final - 90).toFixed(2)}\u00b0 off at the end` };
  }
  if (plantId === 'pendulum') {
    const fell = sim.out.some(v => Math.abs(v) > 45);
    const late = sim.t.map((t, i) => (t >= 2 ? Math.abs(sim.out[i]) : 0));
    const worstLate = Math.max(...late);
    const pass = !fell && worstLate <= 1;
    return { pass, note: fell ? 'the pole fell over' : `within ${worstLate.toFixed(2)}\u00b0 of upright after 2 s` };
  }
  const g = GALLERY.drone;
  const span = g.to - g.from;
  const k0 = sim.t.findIndex(t => t >= 0.2);
  const peak = Math.max(...sim.out.slice(k0));
  let lastOut = 0.2;
  sim.t.forEach((t, i) => { if (t >= 0.2 && Math.abs(sim.out[i] - g.to) > 0.05 * span) lastOut = t; });
  const over = Math.max(0, ((peak - g.to) / span) * 100), settle = lastOut - 0.2;
  const crashed = sim.out.some(v => v <= 0);
  const pass = !crashed && over <= 10 && settle <= 3;
  return { pass, note: crashed ? 'hit the ground' : `${over.toFixed(1)}% over, within 5% after ${settle.toFixed(2)} s` };
}

// ---------- Tab 12: state feedback on the cart-pole ----------

/** Four closed-loop poles in a Butterworth pattern of radius w (rad/s): well damped, evenly spread. */
export function butterworth4(w) {
  return [112.5, 157.5].flatMap(deg => { const a = (deg * Math.PI) / 180; return [[w * Math.cos(a), w * Math.sin(a)], [w * Math.cos(a), -w * Math.sin(a)]]; });
}

/**
 * Balance the pendulum and bring the cart back with full state feedback F = -K x, K placed by
 * Ackermann's formula on the linearized model, run on the nonlinear cart-pole with the force limit.
 * Starts 8 degrees from upright with the cart at x0.
 */
export function stateFeedbackRun({ w, x0 = 0, theta0Deg = 8, tEnd = 6, limit = true }) {
  const P = CARTPOLE;
  const { A, B } = cartPoleLinear(P);
  const K = ackermann(A, B, butterworth4(w));
  const plant = cartPole({ ...P, theta0: (theta0Deg * Math.PI) / 180 });
  plant.x0[0] = x0;
  plant.y = x => x; // the controller measures the whole state
  const lim = limit ? [-P.Fmax, P.Fmax] : null;
  const sim = simulate(plant, (t, x) => -K.reduce((s, k, i) => s + k * x[i], 0), { tEnd, dt: 5e-4, Ts: 0.002, limits: lim, points: 1500 });
  const deg = 180 / Math.PI;
  return { ...sim, K, cart: sim.x[0], angle: sim.x[2].map(v => v * deg), force: sim.u };
}
