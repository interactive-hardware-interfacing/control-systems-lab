// SPDX-License-Identifier: GPL-2.0-only
// Unit C tools: roots, frequency response, margins, step response, eigenvalues, pole placement.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import * as L from '../engine/linear.js';
import { secondOrderStep } from '../engine/metrics.js';

const close = (a, b, tol, msg) => assert.ok(Math.abs(a - b) <= tol, `${msg ?? ''} ${a} vs ${b} (tol ${tol})`);
const sameRoots = (got, want, tol) => {
  const left = want.slice();
  for (const g of got) {
    const i = left.findIndex(w => Math.hypot(g[0] - w[0], g[1] - w[1]) < tol);
    assert.ok(i >= 0, `root ${g} not expected among ${JSON.stringify(left)}`);
    left.splice(i, 1);
  }
  assert.equal(left.length, 0);
};

test('roots recovers known roots, real, complex and repeated, up to degree 8', () => {
  const cases = [
    [[-1, 0], [-2, 0], [-3, 0]],
    [[-0.5, 2], [-0.5, -2], [-4, 0], [1.5, 0]],
    [[-1, 0], [-1, 0], [-2, 1], [-2, -1]],
    [[-0.1, 5], [-0.1, -5], [-3, 3], [-3, -3], [-10, 0], [-0.2, 0], [2, 1], [2, -1]],
  ];
  for (const rs of cases) sameRoots(L.roots(L.polyFromRoots(rs)), rs, rs.some((r, i) => rs.findIndex(q => q[0] === r[0] && q[1] === r[1]) !== i) ? 1e-5 : 1e-9);
});

test('margins of K / (s (s + 1)(s + 2)): phase crossover at sqrt(2) rad/s, gain margin 6 / K', () => {
  // L(jw) = K / (jw (1 + jw)(2 + jw)) has phase -180 where w^2 = 2, and |L| there is K / 6.
  for (const K of [0.5, 1, 3]) {
    const m = L.margins({ num: [K], den: L.polyMul([1, 0], L.polyMul([1, 1], [1, 2])) });
    close(m.w180, Math.SQRT2, 1e-6); close(m.gm, 6 / K, 1e-6);
    // phase margin from its definition, solved independently: |L(j wc)| = 1
    let lo = 1e-4, hi = 100;
    for (let i = 0; i < 200; i++) { const w = Math.sqrt(lo * hi); if (K / (w * Math.hypot(1, w) * Math.hypot(2, w)) > 1) lo = w; else hi = w; }
    const wc = Math.sqrt(lo * hi);
    close(m.wc, wc, 1e-6 * wc);
    close(m.pm, 180 - 90 - (Math.atan(wc) + Math.atan(wc / 2)) * 180 / Math.PI, 1e-6);
  }
});

test('a pure delay lowers the phase margin by wc T in degrees, leaving the gain crossover alone', () => {
  const tf = { num: [2], den: L.polyMul([1, 0], [1, 1]) };
  const a = L.margins(tf), b = L.margins(tf, { delay: 0.1 });
  close(b.wc, a.wc, 1e-9);
  close(a.pm - b.pm, a.wc * 0.1 * 180 / Math.PI, 1e-6);
});

test('closing the loop on 1 / (s (s + 2)(s + 5)) puts poles on the imaginary axis at K = 70, w = sqrt(10)', () => {
  // s^3 + 7 s^2 + 10 s + K: Routh gives K = 7 * 10 = 70, and s^2 = -10 there.
  const G = { num: [1], den: L.polyMul([1, 0], L.polyMul([1, 2], [1, 5])) };
  const r = L.roots(L.closeLoop(G, 70).den);
  assert.ok(r.some(p => Math.abs(p[0]) < 1e-8 && Math.abs(Math.abs(p[1]) - Math.sqrt(10)) < 1e-8));
  assert.ok(L.roots(L.closeLoop(G, 69).den).every(p => p[0] < 0));
  assert.ok(L.roots(L.closeLoop(G, 71).den).some(p => p[0] > 0));
});

test('stepResponse matches the exact second-order step, and a system with a zero', () => {
  const zeta = 0.3, wn = 4;
  const s = L.stepResponse({ num: [wn * wn], den: [1, 2 * zeta * wn, wn * wn] }, 5, 2000);
  s.t.forEach((t, i) => close(s.y[i], secondOrderStep(zeta, wn, t), 1e-8));
  // (s + 1) / ((s + 2)(s + 3)): y = 1/6 + e^{-2t}/2 - 2 e^{-3t}/3
  const z = L.stepResponse({ num: [1, 1], den: [1, 5, 6] }, 4, 1000);
  z.t.forEach((t, i) => close(z.y[i], 1 / 6 + Math.exp(-2 * t) / 2 - (2 / 3) * Math.exp(-3 * t), 1e-8));
  // equal degrees: (s + 3) / (s + 1) = 1 + 2 / (s + 1): y = 3 - 2 e^{-t}
  const f = L.stepResponse({ num: [1, 3], den: [1, 1] }, 3, 600);
  f.t.forEach((t, i) => close(f.y[i], 3 - 2 * Math.exp(-t), 1e-8));
});

test('Faddeev-LeVerrier characteristic polynomial and eigenvalues of known matrices', () => {
  assert.deepEqual(L.M.charPoly([[0, 1], [-6, -5]]), [1, 5, 6]);
  sameRoots(L.eig([[0, 1], [-6, -5]]), [[-2, 0], [-3, 0]], 1e-9);
  sameRoots(L.eig([[-1, 2], [-2, -1]]), [[-1, 2], [-1, -2]], 1e-9);
  const A = [[2, 0, 0], [1, -1, 0], [0, 3, -4]];
  sameRoots(L.eig(A), [[2, 0], [-1, 0], [-4, 0]], 1e-9);
});

test('matrix inverse: A A^-1 = I', () => {
  const A = [[4, 1, 0, 2], [1, 3, -1, 0], [0, -1, 5, 1], [2, 0, 1, 6]];
  const P = L.M.mul(A, L.M.inv(A));
  P.forEach((r, i) => r.forEach((v, j) => close(v, i === j ? 1 : 0, 1e-12)));
});

test('Ackermann places the poles of A - B K exactly where asked', () => {
  const A = [[0, 1, 0, 0], [0, 0, -1.5, 0], [0, 0, 0, 1], [0, 0, 18, 0]], B = [0, 1, 0, -1.5];
  const want = [[-2, 1], [-2, -1], [-3, 0], [-4, 0]];
  const K = L.ackermann(A, B, want);
  const Acl = A.map((r, i) => r.map((v, j) => v - B[i] * K[j]));
  sameRoots(L.eig(Acl), want, 1e-7);
});

// ---------- the cart-pole, linearized, and state feedback ----------
import * as P from '../engine/plants.js';
import * as S from '../engine/scenarios.js';

test('the linearized cart-pole equals the nonlinear model\'s Jacobian at upright', () => {
  const { A, B } = P.cartPoleLinear(P.CARTPOLE);
  const f = P.cartPole(P.CARTPOLE).f;
  const h = 1e-6, x0 = [0, 0, 0, 0];
  for (let j = 0; j < 4; j++) {
    const xp = x0.slice(), xm = x0.slice(); xp[j] += h; xm[j] -= h;
    const col = f(0, xp, 0).map((v, i) => (v - f(0, xm, 0)[i]) / (2 * h));
    col.forEach((v, i) => close(v, A[i][j], 1e-6, `A[${i}][${j}]`));
  }
  const bcol = f(0, x0, h).map((v, i) => (v - f(0, x0, -h)[i]) / (2 * h));
  bcol.forEach((v, i) => close(v, B[i], 1e-6, `B[${i}]`));
  // and its unstable pole is the fall rate from tab 8
  assert.ok(L.eig(A).some(p => Math.abs(p[0] - P.cartPole(P.CARTPOLE).fallRate) < 1e-9 && p[1] === 0));
});

test('state feedback holds the pendulum and returns the cart; too slow drifts, too fast saturates', () => {
  const good = S.stateFeedbackRun({ w: 4 });
  assert.ok(Math.abs(good.cart.at(-1)) < 1e-3 && Math.abs(good.angle.at(-1)) < 0.01);
  const placed = good.K;
  const { A, B } = P.cartPoleLinear(P.CARTPOLE);
  const Acl = A.map((r, i) => r.map((v, j) => v - B[i] * placed[j]));
  L.eig(Acl).forEach(p => close(Math.hypot(p[0], p[1]), 4, 1e-6, 'every pole on the radius-4 circle'));
  assert.ok(Math.max(...S.stateFeedbackRun({ w: 7 }).force.map(Math.abs)) >= 20 - 1e-9, 'fast poles hit the force limit');
});

// ---------- the challenges stay solvable ----------
import { stepInfo } from '../engine/metrics.js';

test('tab 9 challenge: a pair at -5 +- 3j passes; -3 +- 3j settles too slowly; -5 +- 6j overshoots', () => {
  const ok = (re, im) => {
    const den = [1, -2 * re, re * re + im * im];
    const r = L.stepResponse({ num: [den[2]], den }, Math.min(8, Math.max(1.5, 6 / -re)), 1500);
    const i = stepInfo(r.t, r.y, { y0: 0, yf: 1 });
    return i.overshoot <= 5 && i.settling !== null && i.settling <= 1;
  };
  assert.deepEqual([ok(-5, 3), ok(-3, 3), ok(-5, 6)], [true, false, false]);
});

test('tab 10 challenge: zeta 0.5 on 1/(s(s+2)(s+5)) needs K of about 10.8 to 12.0', () => {
  const G = { num: [1], den: L.polyMul([1, 0], L.polyMul([1, 2], [1, 5])) };
  const zeta = K => { const p = L.roots(L.closeLoop(G, K).den).filter(q => q[1] > 1e-9).sort((a, b) => b[0] - a[0])[0]; return -p[0] / Math.hypot(p[0], p[1]); };
  assert.ok(Math.abs(zeta(11.37) - 0.5) < 1e-3);
  assert.ok(Math.abs(zeta(10.9) - 0.5) <= 0.02 && Math.abs(zeta(11.9) - 0.5) <= 0.02);
  assert.ok(Math.abs(zeta(10) - 0.5) > 0.02 && Math.abs(zeta(13) - 0.5) > 0.02);
});

test('tab 11 challenge: 45 deg of phase margin on the motor loop at K of about 0.32; the gain margin matches Routh', () => {
  const tf = P.motorSpeedPoly(P.MOTOR);
  const m = K => L.margins({ num: L.polyScale(tf.num, K), den: tf.den }, { w0: 0.1, w1: 1e5 });
  close(m(0.3202).pm, 45, 0.05);
  assert.ok(Math.abs(m(0.30).pm - 45) <= 3 && Math.abs(m(0.34).pm - 45) <= 3);
  assert.ok(Math.abs(m(0.27).pm - 45) > 3 && Math.abs(m(0.37).pm - 45) > 3);
  const { num, den } = tf;
  close(0.1 * m(0.1).gm, ((den[1] * den[2]) / den[0] - den[3]) / num[0], 1e-6, 'K x GM = the Routh critical gain');
});

test('tab 12 challenge: from 0.5 m and 8 degrees, pole radii of about 3.2 to 4.1 rad/s pass', () => {
  const ok = w => {
    const s = S.stateFeedbackRun({ w, x0: 0.5, theta0Deg: 8, tEnd: 6 });
    const late = i => s.t[i] >= 4;
    return s.angle.every(v => Math.abs(v) < 45) && s.cart.every((v, i) => !late(i) || Math.abs(v) <= 0.01)
      && s.angle.every((v, i) => !late(i) || Math.abs(v) <= 0.5) && Math.max(...s.force.map(Math.abs)) < 20 - 1e-9;
  };
  assert.deepEqual([3.0, 3.2, 3.7, 4.1, 4.3].map(ok), [false, true, true, true, false]);
});
