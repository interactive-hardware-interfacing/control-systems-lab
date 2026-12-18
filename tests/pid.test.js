// SPDX-License-Identifier: GPL-2.0-only
// Unit B: PID, the full DC motor, the sampled loop, the pendulum and the drone, against closed forms.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { simulate } from '../engine/sim.js';
import * as P from '../engine/plants.js';
import * as S from '../engine/scenarios.js';
import { pid } from '../engine/pid.js';
import { stepInfo } from '../engine/metrics.js';

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b} (tol ${tol})`);
const K = P.dcMotor(P.MOTOR).dcGain;
const { num, den } = P.motorSpeedPoly(P.MOTOR);
const KCRIT = ((den[1] * den[2]) / den[0] - den[3]) / num[0];

test('motor: open-loop speed settles at K V with K = Kt / (b R + Kt Ke)', () => {
  const sim = simulate(P.dcMotor(P.MOTOR), () => 6, { tEnd: 1.5, dt: 1e-4 });
  close(sim.y.at(-1), 6 * K, 1e-6 * K);
});

test('P control: steady-state error is 1 / (1 + K Kp) of the setpoint', () => {
  for (const Kp of [0.05, 0.1, 0.2]) {
    const sim = S.motorSpeedRun({ Kp, limit: false, tEnd: 1.5 });
    close(1 - sim.y.at(-1) / 100, 1 / (1 + K * Kp), 2e-4, `Kp ${Kp}`);
  }
});

test('P control: Routh critical gain separates decaying from growing oscillation, at sqrt(a1/a3) rad/s', () => {
  // Sampled every 0.05 ms, so sampling barely moves the boundary.
  const swing = Kp => {
    const sim = S.motorSpeedRun({ Kp, limit: false, Ts: 5e-5, tEnd: 0.6 });
    const amp = (a, b) => { const ys = sim.y.filter((_, i) => sim.t[i] >= a && sim.t[i] < b); return Math.max(...ys) - Math.min(...ys); };
    return amp(0.5, 0.6) / amp(0.3, 0.4);
  };
  assert.ok(swing(0.97 * KCRIT) < 1, 'below the critical gain the swings shrink');
  assert.ok(swing(1.03 * KCRIT) > 1, 'above it they grow');
  // period of the oscillation right at the boundary
  const sim = S.motorSpeedRun({ Kp: KCRIT, limit: false, Ts: 5e-5, tEnd: 0.6 });
  const ups = [];
  for (let i = 1; i < sim.t.length; i++) if (sim.t[i] > 0.3 && sim.y[i - 1] < sim.y.at(-1) && sim.y[i] >= sim.y.at(-1)) ups.push(sim.t[i]);
  const period = (ups.at(-1) - ups[0]) / (ups.length - 1);
  close((2 * Math.PI) / period, Math.sqrt(den[2] / den[0]), 0.02 * Math.sqrt(den[2] / den[0]));
});

test('sampled P control of a first-order plant follows y[k+1] = a y[k] + (1 - a) K Kp (r - y[k]) exactly', () => {
  const { K: k1, tau } = S.SPEED1;
  for (const [Kp, Ts] of [[0.1, 0.01], [0.3, 0.03], [0.5, 0.02]]) {
    const plant = P.firstOrder({ K: k1, tau });
    const c = pid({ Kp, Ts, ref: () => 100 });
    const sim = simulate(plant, c, { tEnd: 10 * Ts, dt: Ts / 200, Ts, points: 1e6 });
    const { a, pole } = S.sampledPole(k1, tau, Kp, Ts);
    let y = 0;
    for (let k = 1; k <= 10; k++) {
      y = a * y + (1 - a) * k1 * Kp * (100 - y);
      const i = sim.t.findIndex(t => Math.abs(t - k * Ts) < 1e-9);
      close(sim.y[i], y, 1e-6 * Math.max(1, Math.abs(y)), `Kp ${Kp} Ts ${Ts} step ${k}`);
    }
    assert.ok(Number.isFinite(pole));
  }
});

test('sampled P control goes unstable exactly where K Kp passes (1 + a) / (1 - a)', () => {
  const { K: k1, tau } = S.SPEED1, Ts = 0.02;
  const kc = S.sampledPole(k1, tau, 0, Ts).criticalGain;
  const grows = Kp => {
    const sim = simulate(P.firstOrder({ K: k1, tau }), pid({ Kp, Ts, ref: () => 100 }), { tEnd: 2, dt: Ts / 40, Ts, points: 1e5 });
    const dev = sim.y.map(v => Math.abs(v - sim.y.at(-1)));
    return Math.max(...dev.slice(-200)) > Math.max(...dev.slice(0, 200));
  };
  assert.equal(grows(0.98 * kc), false);
  assert.equal(grows(1.02 * kc), true);
});

test('sampled PI with Ts -> 0 approaches the continuous loop (step response of K(Kp s + Ki) / (tau s^2 + (1 + K Kp) s + K Ki))', () => {
  const { K: k1, tau } = S.SPEED1, Kp = 0.2, Ki = 3;
  // continuous closed loop: second order with a zero; exact response via its poles
  const a2 = tau, a1 = 1 + k1 * Kp, a0 = k1 * Ki, b1 = k1 * Kp, b0 = k1 * Ki;
  const disc = a1 * a1 - 4 * a2 * a0;
  assert.ok(disc > 0, 'two real poles for these gains');
  const p1 = (-a1 + Math.sqrt(disc)) / (2 * a2), p2 = (-a1 - Math.sqrt(disc)) / (2 * a2);
  // y(t) = 100 [1 + A e^{p1 t} + B e^{p2 t}] with residues of (b1 s + b0) / (a2 s (s - p1)(s - p2))
  const A = (b1 * p1 + b0) / (a2 * p1 * (p1 - p2)), B = (b1 * p2 + b0) / (a2 * p2 * (p2 - p1));
  const exact = t => 100 * (1 + A * Math.exp(p1 * t) + B * Math.exp(p2 * t));
  close(exact(0), 0, 1e-9);
  const sim = S.sampledRun({ Kp, Ki, Ts: 1e-4, tEnd: 0.5 });
  let worst = 0;
  sim.t.forEach((t, i) => { worst = Math.max(worst, Math.abs(sim.y[i] - exact(t))); });
  assert.ok(worst < 0.5, `worst difference ${worst} rad/s (0.5% of the step)`);
});

test('PI removes the steady error a load leaves; P alone does not', () => {
  const p = S.motorSpeedRun({ Kp: 0.1, load: true, limit: false, tEnd: 1.5 });
  const pi = S.motorSpeedRun({ Kp: 0.1, Ki: 2, load: true, limit: false, tEnd: 3 });
  assert.ok(Math.abs(p.y.at(-1) - 100) > 5);
  close(pi.y.at(-1), 100, 0.05);
});

test('anti-windup cuts the overshoot that integral windup causes at the voltage limit', () => {
  const m = aw => S.servoMetrics(S.servoRun({ Kp: 8, Ki: 60, Kd: 0.25, antiWindup: aw, load: false, tEnd: 2.5 }));
  const off = m('none'), on = m('clamp');
  assert.ok(off.overshoot > on.overshoot + 5, `without ${off.overshoot}%, with ${on.overshoot}%`);
});

test('derivative on the error kicks at a setpoint step; on the measurement it does not', () => {
  const firstD = dm => {
    const sim = S.servoRun({ Kp: 8, Ki: 0, Kd: 0.3, dOnMeasurement: dm, load: false, limit: false, tEnd: 0.06 });
    return Math.max(...sim.parts.D.filter(([t]) => t >= 0.05 && t < 0.052).map(([, d]) => Math.abs(d)));
  };
  // the filtered derivative caps the spike at Kd * step / (tf + Ts), tf = Kd / (Kp N): about 99 V here
  const spike = 0.3 * (Math.PI / 2) / (0.3 / (8 * 10) + 0.001);
  close(firstD(false), spike, 0.01 * spike, 'a spike of about 99 V');
  assert.ok(firstD(true) < 1, 'no spike');
});

test('pendulum: a small lean grows like cosh(lambda t), lambda = sqrt(g / (l (4/3 - m/(M+m))))', () => {
  const th0 = 1e-4;
  const p = P.cartPole({ ...P.CARTPOLE, theta0: th0 });
  const sim = simulate(p, () => 0, { tEnd: 0.8, dt: 1e-4, points: 8000 });
  sim.t.forEach((t, i) => close(sim.y[i], th0 * Math.cosh(p.fallRate * t), 1e-3 * th0 * Math.cosh(p.fallRate * t) + 1e-12));
});

test('drone: hover thrust m g holds height; its PID climbs to the target', () => {
  const d = P.drone(P.DRONE);
  const sim = simulate(d, () => d.hover, { tEnd: 5, dt: 1e-3 });
  close(sim.y.at(-1), 1, 1e-9);
  const run = S.galleryRun('drone', { Kp: 8, Ki: 0.5, Kd: 6 });
  close(run.out.at(-1), 5, 0.2); // inside its goal's 5% band; the integral is still finishing
});

// ---------- the challenges stay solvable ----------

test('tab 5 challenge: only gains of about 0.21-0.24 meet 20% error and 25% overshoot', () => {
  const ok = Kp => {
    const sim = S.motorSpeedRun({ Kp, setpoint: 100, limit: false });
    const k0 = sim.t.findIndex(t => t >= 0.02), kE = sim.t.findIndex(t => t >= 0.29);
    const info = stepInfo(sim.t.slice(k0, kE).map(t => t - 0.02), sim.y.slice(k0, kE), { y0: 0, yf: sim.y[kE] });
    return (1 - sim.y[kE] / 100) * 100 <= 20 && info.overshoot <= 25;
  };
  assert.deepEqual([0.2, 0.21, 0.24, 0.26].map(ok), [false, true, true, false]);
});

test('tab 6 challenge: P+I+D can meet it; dropping any one term cannot', () => {
  const ok = (Kp, Ki, Kd) => {
    const m = S.servoMetrics(S.servoRun({ Kp, Ki, Kd, tEnd: 2.5 }));
    return m.overshoot <= 10 && m.settle <= 0.35 && Math.abs(m.final - 90) <= 0.3;
  };
  assert.ok(ok(10, 5, 0.3));
  assert.ok(!ok(10, 0, 0.3), 'no I: the load leaves an error');
  assert.ok(!ok(10, 5, 0), 'no D: overshoot');
});

test('tab 7 challenge: Kp 0.2, Ki 3 stays at or under 10% overshoot up to 19 ms, not at 20 ms', () => {
  const os = ms => stepInfo(...(s => [s.t, s.y])(S.sampledRun({ Kp: 0.2, Ki: 3, Ts: ms / 1000, tEnd: 1 })), { y0: 0, yf: 100 }).overshoot;
  assert.ok(os(18) <= 10 && os(19) <= 10, `${os(18)} ${os(19)}`);
  assert.ok(os(20) > 10, `${os(20)}`);
});

test('tab 8 challenge: each plant has gains that meet its goal, and the motor gains fail the others', () => {
  assert.ok(S.galleryGoal('motor', S.galleryRun('motor', { Kp: 10, Ki: 5, Kd: 0.3 })).pass);
  assert.ok(S.galleryGoal('pendulum', S.galleryRun('pendulum', { Kp: 40, Ki: 0, Kd: 3 })).pass);
  assert.ok(S.galleryGoal('drone', S.galleryRun('drone', { Kp: 8, Ki: 0.5, Kd: 6 })).pass);
  assert.ok(!S.galleryGoal('pendulum', S.galleryRun('pendulum', { Kp: 10, Ki: 5, Kd: 0.3 })).pass);
  assert.ok(!S.galleryGoal('drone', S.galleryRun('drone', { Kp: 10, Ki: 5, Kd: 0.3 })).pass);
});
