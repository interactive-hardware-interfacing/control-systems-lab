// SPDX-License-Identifier: GPL-2.0-only
// Ready-made experiments that tabs and tests share, so both run exactly the same code.
import { simulate } from './sim.js';
import { car, flatRoadForce, roadGrade, room } from './plants.js';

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
