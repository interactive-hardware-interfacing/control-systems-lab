// SPDX-License-Identifier: GPL-2.0-only
// Engine tests: every result is compared with a closed-form answer, not with itself.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simulate, rk4Step, rng, gaussian, sampleAt } from '../engine/sim.js';
import * as P from '../engine/plants.js';
import * as M from '../engine/metrics.js';
import * as S from '../engine/scenarios.js';

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b} (tol ${tol})`);

// ---------- integrator ----------

test('RK4 matches exp(-t) to 1e-10 and has fourth-order error', () => {
  const f = (t, x) => [-x[0]];
  const run = dt => { let x = [1]; for (let k = 0; k < Math.round(1 / dt); k++) x = rk4Step(f, k * dt, x, 0, dt); return x[0]; };
  close(run(1e-3), Math.exp(-1), 1e-12);
  const e1 = Math.abs(run(0.1) - Math.exp(-1)), e2 = Math.abs(run(0.05) - Math.exp(-1));
  close(e1 / e2, 16, 1.5, 'halving dt divides the error by about 2^4');
});

test('the controller runs only every Ts and holds its output in between (zero-order hold)', () => {
  const calls = [];
  const plant = P.firstOrder({ K: 1, tau: 1 });
  const sim = simulate(plant, t => { calls.push(t); return calls.length; }, { tEnd: 1, dt: 0.001, Ts: 0.1, points: 2000 });
  assert.equal(calls.length, 11);
  calls.forEach((t, i) => close(t, i * 0.1, 1e-12));
  // between samples the recorded input is constant
  for (let i = 1; i < sim.t.length; i++) {
    if (Math.floor(sim.t[i] / 0.1 + 1e-9) === Math.floor(sim.t[i - 1] / 0.1 + 1e-9)) assert.equal(sim.u[i], sim.u[i - 1]);
  }
  assert.equal(sim.uChanges.length, 11);
});

test('saturation clamps the input; noise is seeded, zero-mean and has the asked-for spread', () => {
  const plant = P.firstOrder({ K: 1, tau: 1 });
  const sim = simulate(plant, () => 50, { tEnd: 1, dt: 0.01, limits: [-2, 3] });
  assert.ok(sim.u.every(u => u === 3));
  const a = simulate(plant, () => 0, { tEnd: 50, dt: 0.01, noise: 0.2, seed: 5 });
  const b = simulate(plant, () => 0, { tEnd: 50, dt: 0.01, noise: 0.2, seed: 5 });
  assert.deepEqual(a.yMeas, b.yMeas);
  const g = gaussian(rng(3)); const xs = Array.from({ length: 200000 }, g);
  const mean = xs.reduce((s, v) => s + v, 0) / xs.length;
  const sd = Math.sqrt(xs.reduce((s, v) => s + (v - mean) ** 2, 0) / xs.length);
  close(mean, 0, 0.01); close(sd, 1, 0.01);
});

// ---------- first order ----------

test('RC: the step response reaches 63.2% at t = tau (within 0.5%) and follows 1 - exp(-t/tau)', () => {
  for (const [R, C] of [[1e3, 1e-6], [10e3, 47e-6], [220, 100e-6]]) {
    const p = P.rc({ R, C });
    const sim = simulate(p, () => 5, { tEnd: 6 * p.tau, dt: p.tau / 1000, points: 6000 });
    const info = M.stepInfo(sim.t, sim.y, { y0: 0, yf: 5 });
    close(info.t63 / p.tau, 1, 0.005, `t63 for tau ${p.tau}`);
    sim.t.forEach((t, i) => close(sim.y[i], 5 * (1 - Math.exp(-t / p.tau)), 1e-9));
  }
});

test('DC motor speed: tau = J R / (b R + Kt Ke) and gain Kt / (b R + Kt Ke)', () => {
  const p = P.motorSpeed({ R: 2, Kt: 0.05, Ke: 0.05, J: 2e-5, b: 1e-5 });
  close(p.tau, (2e-5 * 2) / (1e-5 * 2 + 0.0025), 1e-15);
  const sim = simulate(p, () => 12, { tEnd: 8 * p.tau, dt: p.tau / 1000, points: 8000 });
  const info = M.stepInfo(sim.t, sim.y, { y0: 0, yf: 12 * p.gain });
  close(info.t63 / p.tau, 1, 0.005);
  close(sim.y.at(-1), 12 * p.gain, 12 * p.gain * 1e-3);
});

// ---------- second order ----------

test('second order: overshoot matches 100 exp(-zeta pi / sqrt(1 - zeta^2)) for zeta 0.1 to 0.9', () => {
  for (let zeta = 0.1; zeta < 0.95; zeta += 0.1) {
    const m = 1, k = 25, c = 2 * zeta * Math.sqrt(k * m);
    const p = P.massSpringDamper({ m, c, k });
    const sim = simulate(p, () => k, { tEnd: 12 / (zeta * 5) + 2, dt: 1e-3, points: 20000 });
    const info = M.stepInfo(sim.t, sim.y, { y0: 0, yf: 1 });
    close(info.overshoot, M.overshootFormula(zeta), 0.05, `zeta ${zeta.toFixed(1)}`);
    close(info.peakTime, Math.PI / (5 * Math.sqrt(1 - zeta * zeta)), 2e-3, 'peak time pi / wd');
  }
});

test('second order: simulated responses equal the exact formula (under-, critically and over-damped)', () => {
  for (const zeta of [0.2, 0.7, 1, 1.8]) {
    const wn = 3, L = 0.5, C = 1 / (wn * wn * L), R = 2 * zeta * Math.sqrt(L / C);
    const p = P.seriesRLC({ R, L, C });
    close(p.wn, wn, 1e-12); close(p.zeta, zeta, 1e-12);
    const sim = simulate(p, () => 1, { tEnd: 5, dt: 1e-3, points: 5000 });
    let worst = 0;
    sim.t.forEach((t, i) => { worst = Math.max(worst, Math.abs(sim.y[i] - M.secondOrderStep(zeta, wn, t))); });
    assert.ok(worst < 1e-9, `zeta ${zeta}: worst error ${worst}`);
  }
});

test('zetaForOvershoot inverts overshootFormula', () => {
  for (const z of [0.05, 0.3, 0.6, 0.9]) close(M.zetaForOvershoot(M.overshootFormula(z)), z, 1e-12);
});

test('stepInfo: rise and settling times of a first-order step are ln(9) tau and ln(50) tau', () => {
  const p = P.firstOrder({ K: 1, tau: 2 });
  const sim = simulate(p, () => 1, { tEnd: 20, dt: 1e-3, points: 20000 });
  const info = M.stepInfo(sim.t, sim.y, { y0: 0, yf: 1 });
  close(info.rise, Math.log(9) * 2, 2e-3);
  close(info.settling, Math.log(50) * 2, 2e-3);
  assert.equal(info.overshoot, 0);
});

// ---------- cruise control ----------

test('cruise: closed-loop steady speed on a long hill matches the force balance', () => {
  // On a constant grade the speed settles where F0 + Kp (r - v) = drag(v) + rolling + m g sin(theta).
  const kp = 1500, grade = 0.05, m = S.CRUISE.mass;
  const road = { start: 0, ramp: 1, length: 1e6, grade };
  const F0 = P.flatRoadForce({ m }, S.CRUISE.vSet);
  const plant = P.car({ m, road, v0: S.CRUISE.vSet, F0 });
  const sim = simulate(plant, (t, v) => F0 + kp * (S.CRUISE.vSet - v), { tEnd: 120, dt: 0.01, Ts: 0.1 });
  const theta = Math.atan(grade);
  let lo = 0, hi = 40; // solve the balance by bisection
  for (let i = 0; i < 100; i++) {
    const v = (lo + hi) / 2;
    const net = F0 + kp * (S.CRUISE.vSet - v) - plant.resist(v, theta) - m * P.G * Math.sin(theta);
    if (net > 0) lo = v; else hi = v;
  }
  close(sim.y.at(-1), (lo + hi) / 2, 1e-4);
});

test('cruise: open loop on flat road holds its calibrated speed; feedback beats open loop on the hill', () => {
  const flat = S.cruise({ mode: 'open', grade: 0 });
  close(S.worstErrorKmh(flat), 0, 1e-6);
  const open = S.worstErrorKmh(S.cruise({ mode: 'open', grade: 0.06 }));
  const closed = S.worstErrorKmh(S.cruise({ mode: 'closed', kp: 1500, grade: 0.06 }));
  assert.ok(open > 20 && closed < 3, `open ${open}, closed ${closed}`);
});

test('cruise: throttle jitter from sensor noise grows in proportion to the gain', () => {
  const j1 = S.throttleJitter(S.cruise({ mode: 'closed', kp: 1000, grade: 0.06, noise: true }));
  const j2 = S.throttleJitter(S.cruise({ mode: 'closed', kp: 2000, grade: 0.06, noise: true }));
  close(j2 / j1, 2, 0.05);
  close(j1, 1000 * S.CRUISE.noise, 0.15 * 1000 * S.CRUISE.noise, 'about Kp times the noise');
  close(S.throttleJitter(S.cruise({ mode: 'closed', kp: 2000, grade: 0.06 })), 0, 1e-6);
});

test('cruise: with the force limit on, no gain can hold speed on a hill the engine cannot climb', () => {
  for (const kp of [1000, 5000, 20000]) {
    const sim = S.cruise({ mode: 'closed', kp, grade: 0.08, loaded: true, limit: true });
    assert.ok(Math.max(...sim.u) <= S.CRUISE.forceLimit);
    assert.ok(S.worstErrorKmh(sim) > 5);
  }
});

// ---------- thermostat ----------

test('thermostat without a radiator: on and off times match the first-order formula', () => {
  // A relay with band [lo, hi] on a first-order room: heating towards Tmax = Tout + P Rw takes
  // tau ln((Tmax - lo) / (Tmax - hi)); cooling towards Tout takes tau ln((hi - Tout) / (lo - Tout)).
  const R = S.ROOM, band = 1;
  // Sampled every second here, so the thermostat sees each threshold crossing almost at once.
  const sim = S.thermostat({ band, radiator: false, hours: 12, Ts: 1 });
  const lo = R.setpoint - band / 2, hi = R.setpoint + band / 2, tau = R.Rw * R.Cr, Tmax = R.Tout + R.P * R.Rw;
  const onT = tau * Math.log((Tmax - lo) / (Tmax - hi)), offT = tau * Math.log((hi - R.Tout) / (lo - R.Tout));
  const ch = sim.uChanges.slice(-6);
  for (let i = 1; i < ch.length; i++) {
    const dur = ch[i][0] - ch[i - 1][0];
    const want = ch[i - 1][1] === 1 ? onT : offT;
    close(dur, want, 3, `${ch[i - 1][1] ? 'on' : 'off'} time`); // each switch can be up to one 1 s sample late
  }
});

test('thermostat: hysteresis stops noise-driven chatter', () => {
  const none = S.thermostat({ band: 0, noise: true });
  const some = S.thermostat({ band: 0.8, noise: true });
  assert.ok(M.countSwitches(none.uChanges, 3600) > 10 * M.countSwitches(some.uChanges, 3600));
});

test('sampleAt interpolates linearly and clamps at the ends', () => {
  assert.equal(sampleAt([0, 1, 2], [0, 10, 20], 1.5), 15);
  assert.equal(sampleAt([0, 1, 2], [0, 10, 20], -1), 0);
  assert.equal(sampleAt([0, 1, 2], [0, 10, 20], 9), 20);
});

// ---------- the challenges stay solvable (and not trivially so) ----------

test('tab 1 challenge: only gains of about 400-490 N per km/h pass', () => {
  const ok = kpKmh => {
    const s = S.cruise({ mode: 'closed', kp: kpKmh * 3.6, grade: 0.06, loaded: true, noise: true });
    return S.worstErrorKmh(s) <= 2.5 && S.throttleJitter(s) < 250;
  };
  assert.deepEqual([390, 400, 450, 490, 500].map(ok), [false, true, true, true, false]);
});

test('tab 3 challenge: damping around zeta 0.8 passes, less or more does not', () => {
  const ok = c => {
    const p = P.massSpringDamper({ m: 1, c, k: 25 });
    const sim = simulate(p, () => 25, { tEnd: 4, dt: 1e-3, points: 4000 });
    const i = M.stepInfo(sim.t, sim.y, { y0: 0, yf: 1 });
    return i.overshoot <= 5 && i.settling !== null && i.settling <= 1.0;
  };
  assert.deepEqual([7.0, 7.8, 8.5, 9.2, 10].map(ok), [false, true, true, true, false]);
});

test('tab 4 challenge: a band of 0.6-0.8 deg C passes with noise; narrower chatters, wider swings', () => {
  const ok = band => {
    const s = S.thermostat({ band, noise: true });
    const [lo, hi] = S.tempRange(s, 3600);
    return lo >= 20.4 && hi <= 21.6 && M.countSwitches(s.uChanges, 3600) / 3 <= 8;
  };
  assert.deepEqual([0.5, 0.6, 0.7, 0.8, 0.9].map(ok), [false, true, true, true, false]);
});
