// SPDX-License-Identifier: GPL-2.0-only
// Model predictive control: the cart model, the QP solver, the MPC problem and the windows of tabs 13-14.
import test from 'node:test';
import assert from 'node:assert/strict';
import { cartModel, cartPlant, solveQP, cartMPC, mpcRun, mpcMetrics, parkRun, parkMetrics, stoppingFrom, CART, MOVE, PARK } from '../engine/mpc.js';
import { rk4Step } from '../engine/sim.js';

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg}: ${a} vs ${b}`);

test('the discrete cart model is the exact sampled continuous cart', () => {
  for (const [m, b, Ts] of [[2, 1, 0.1], [3, 0.4, 0.05], [1, 5, 0.2]]) {
    const { A, B } = cartModel({ m, b }, Ts);
    const pl = cartPlant({ m, b });
    for (const [x0, F] of [[[0.3, -1.2], 0], [[0, 0], 4], [[-1, 2], -3]]) {
      let x = x0.slice();
      for (let i = 0; i < 1000; i++) x = rk4Step(pl.f, 0, x, F, Ts / 1000);
      const d = [A[0][0] * x0[0] + A[0][1] * x0[1] + B[0] * F, A[1][0] * x0[0] + A[1][1] * x0[1] + B[1] * F];
      close(d[0], x[0], 1e-12, 'position'); close(d[1], x[1], 1e-12, 'speed');
    }
  }
});

// a small seeded generator for random test problems
function rng(seed) { let s = seed >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }

test('the QP solver meets the KKT conditions on random problems', () => {
  const r = rng(7);
  for (let trial = 0; trial < 40; trial++) {
    const n = 2 + Math.floor(r() * 8), m = 1 + Math.floor(r() * 12);
    const Mx = Array.from({ length: n }, () => Array.from({ length: n }, () => r() - 0.5));
    const P = Mx.map((_, i) => Mx.map((__, j) => Mx.reduce((s, row) => s + row[i] * row[j], 0) + (i === j ? 0.1 : 0)));
    const q = Array.from({ length: n }, () => 4 * (r() - 0.5));
    const G = Array.from({ length: m }, () => Array.from({ length: n }, (_, j) => [j, r() - 0.5]).filter(() => r() < 0.7));
    const h = Array.from({ length: m }, () => r() * 0.5); // z = 0 is feasible
    const { z, lambda, converged } = solveQP(P, q, G.map(row => (row.length ? row : [[0, 0]])), h);
    assert.ok(converged, 'converged');
    const Gs = G.map(row => (row.length ? row : [[0, 0]]));
    const gz = Gs.map(row => row.reduce((s, [j, v]) => s + v * z[j], 0));
    gz.forEach((v, i) => assert.ok(v <= h[i] + 1e-7, 'primal feasible'));
    lambda.forEach(l => assert.ok(l >= -1e-12, 'dual feasible'));
    lambda.forEach((l, i) => assert.ok(Math.abs(l * (h[i] - gz[i])) <= 1e-7, 'complementary'));
    for (let j = 0; j < n; j++) {
      let g = q[j] + P[j].reduce((s, v, k) => s + v * z[k], 0);
      Gs.forEach((row, i) => { for (const [k, v] of row) if (k === j) g += v * lambda[i]; });
      assert.ok(Math.abs(g) <= 1e-6, `stationary (${g})`);
    }
  }
});

test('with inactive limits the QP gives the unconstrained minimum', () => {
  const P = [[4, 1], [1, 3]], q = [1, 2];
  const det = 4 * 3 - 1;
  const zs = [-(3 * 1 - 1 * 2) / det, -(-1 * 1 + 4 * 2) / det];
  const { z } = solveQP(P, q, [[[0, 1]], [[0, -1]], [[1, 1]], [[1, -1]]], [10, 10, 10, 10]);
  close(z[0], zs[0], 1e-8, 'z0'); close(z[1], zs[1], 1e-8, 'z1');
  // a box that binds: minimize (z - 3)^2 with z <= 1 gives z = 1, multiplier 4
  const r = solveQP([[2]], [-6], [[[0, 1]]], [1]);
  close(r.z[0], 1, 1e-8, 'clamped'); close(r.lambda[0], 4, 1e-6, 'multiplier');
});

/** LQR gain for x' = A x + B u, cost sum x'Qx + R u^2, by iterating the Riccati equation. */
function dlqr(A, B, Q, R) {
  let S = Q.map(r => r.slice());
  const mul = (X, Y) => X.map(r => Y[0].map((_, j) => r.reduce((s, v, k) => s + v * Y[k][j], 0)));
  const T = X => X[0].map((_, j) => X.map(r => r[j]));
  const Bc = B.map(v => [v]);
  let K;
  for (let i = 0; i < 5000; i++) {
    const SB = mul(S, Bc), BSB = mul(T(Bc), SB)[0][0];
    K = mul(T(SB), A)[0].map(v => v / (R + BSB)); // (R + B'SB)^-1 B'SA
    const AtSA = mul(mul(T(A), S), A), AtSB = mul(T(A), SB);
    S = AtSA.map((r, a) => r.map((v, b) => Q[a][b] + v - AtSB[a][0] * K[b]));
  }
  return K;
}

test('unconstrained, a long horizon makes the first move the LQR feedback', () => {
  for (const [R, qv] of [[0.01, 0], [0.1, 0.5], [0.003, 0.2]]) {
    const ctl = cartMPC({ N: 300, R, qv, Fmax: 1e6, Ts: 0.1 });
    const K = dlqr(ctl.A, ctl.B, [[1, 0], [0, qv]], R);
    for (const x0 of [[-1, 0], [0.4, -0.8], [0, 1.5]]) {
      const u = ctl.plan([x0[0] + 1, x0[1]], 1).U[0]; // error x0 from a target of 1 m
      close(u, -(K[0] * x0[0] + K[1] * x0[1]), 1e-6 * (1 + Math.abs(u)), `R ${R} qv ${qv}`);
    }
  }
});

test('plans keep the force limit, and stay behind a reachable wall', () => {
  const ctl = cartMPC({ N: 20, R: 1e-3, Fmax: 4, wall: 1.02 });
  const p = ctl.plan([0, 0], 1);
  assert.ok(p.converged);
  p.U.forEach(u => assert.ok(Math.abs(u) <= 4 + 1e-9));
  assert.ok(Math.max(...p.U) > 3.99, 'a small R rides the force limit');
  assert.ok(p.slack < 1e-9, 'no slack needed');
  p.pos.forEach(x => assert.ok(x <= 1.02 + 1e-7, `planned position ${x}`));
  // an unreachable wall: moving at 3 m/s, 10 cm away. The plan brakes flat out and the slack shows by how much it must cross
  const q = cartMPC({ N: 20, R: 1e-3, Fmax: 4, wall: 0.1 }).plan([0, 3], 0.1);
  assert.ok(q.U.slice(0, 3).every(u => u < -3.99), 'brakes as hard as it can');
  close(q.slack, Math.max(...q.pos) - 0.1, 1e-6, 'slack is the crossing');
});

test('replanning corrects a wrong model; playing the first plan back does not', () => {
  const a = mpcRun({ N: 20, R: 0.003, qv: 0.3, mTrue: 3, tEnd: 5 });
  const b = mpcRun({ N: 40, R: 0.003, qv: 0.3, mTrue: 3, tEnd: 5, replan: false });
  assert.ok(Math.abs(a.pos.at(-1) - 1) < 1e-3, 'replanning reaches the target');
  assert.ok(Math.abs(b.pos.at(-1) - 1) > 0.02, 'open loop misses it');
  assert.equal(b.plans.length, 1);
  assert.equal(a.plans.length, 51);
});

test('tab 13 challenge window (3 kg cart, 2 kg model, 6 N)', () => {
  const pass = s => { const m = mpcMetrics(mpcRun({ ...s, Fmax: MOVE.Fmax, mTrue: MOVE.mTrue, tEnd: MOVE.tEnd }), { target: 1, band: MOVE.band }); return m.overshoot <= MOVE.overshoot && m.settled !== null && m.settled <= MOVE.by; };
  for (const s of [{ N: 20, R: 3e-3, qv: 0.3 }, { N: 10, R: 2e-3, qv: 0.3 }, { N: 15, R: 1e-3, qv: 0.2 }, { N: 8, R: 3e-4, qv: 0.15 }]) assert.ok(pass(s), JSON.stringify(s));
  for (const s of [{ N: 20, R: 0.01, qv: 0 }, { N: 20, R: 3e-3, qv: 0 }, { N: 20, R: 1e-3, qv: 1 }, { N: 5, R: 3e-3, qv: 0.3 }, { N: 20, R: 0.03, qv: 0.3 }]) assert.ok(!pass(s), JSON.stringify(s));
});

test('stopping time and distance agree with a simulated full-force stop', () => {
  const { T, d } = stoppingFrom(2);
  const pl = cartPlant({ ...CART, v0: 2 });
  let x = pl.x0.slice(), t = 0;
  while (x[1] > 0) { x = rk4Step(pl.f, t, x, -CART.Fmax, 1e-5); t += 1e-5; }
  close(T, t, 2e-5, 'time'); close(d, x[0], 1e-5, 'distance');
});

test('tab 14 challenge window: horizon past the stopping time, a small margin, small R', () => {
  const pass = s => { const m = parkMetrics(parkRun(s)); return m.past <= 0 && m.parked !== null && m.parked <= PARK.by; };
  for (const s of [{ N: 8, R: 1e-3, margin: 0.005 }, { N: 6, R: 3e-3, margin: 0.01 }, { N: 20, R: 1e-4, margin: 0.002 }, { N: 5, R: 0.01, margin: 0.015 }])
    assert.ok(pass(s), JSON.stringify(s));
  for (const s of [{ N: 4, R: 0.01, margin: 0 }, { N: 4, R: 0.01, margin: 0.01 }, { N: 5, R: 1e-3, margin: 0.01 }, { N: 20, R: 1e-3, margin: 0 }, { N: 20, R: 1e-3, margin: 0.02 }, { N: 20, R: 0.03, margin: 0.01 }])
    assert.ok(!pass(s), JSON.stringify(s));
});

test('the optimizer converges at every step across the tabs\u2019 control ranges', () => {
  // includes the case that once stalled: a 2-step horizon with a soft wall (the slack is now scaled)
  for (const N of [2, 5, 30]) for (const R of [1e-4, 1]) for (const Fmax of [1, 20]) for (const wall of [null, 0.9, 1.5]) {
    const r = mpcRun({ N, R, qv: 0.5, Fmax, wall, target: 1, mTrue: 4, tEnd: 5 });
    assert.ok(r.allConverged, JSON.stringify({ N, R, Fmax, wall }));
  }
  for (const N of [2, 30]) for (const margin of [0, 0.05]) assert.ok(parkRun({ N, R: 1e-4, margin }).allConverged);
});
