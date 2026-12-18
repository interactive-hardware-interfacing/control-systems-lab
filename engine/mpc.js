// SPDX-License-Identifier: GPL-2.0-only
// Model predictive control of a cart on a track: a small dense quadratic-program solver (interior point),
// the condensed MPC problem, and a closed-loop run that keeps every plan it made.
import { simulate } from './sim.js';

/** The cart: mass m (kg) with viscous rolling resistance b (N per m/s), pushed by a force F (N). */
export const CART = { m: 2, b: 1, Fmax: 6 };

/** Continuous-time cart for the simulator. States [position, speed]. */
export function cartPlant({ m, b, p0 = 0, v0 = 0 }) {
  return { x0: [p0, v0], f: (t, x, F) => [x[1], (F - b * x[1]) / m], y: x => x };
}

/**
 * Exact discretization with the force held over each sample (zero-order hold):
 *   v[k+1] = e v[k] + (1 - e)/b F,  p[k+1] = p[k] + (1 - e)/a v[k] + (Ts - (1 - e)/a)/b F,
 * with a = b/m and e = exp(-a Ts). Returns A (2x2) and B (length 2).
 */
export function cartModel({ m, b }, Ts) {
  const a = b / m, e = Math.exp(-a * Ts), g = (1 - e) / a;
  return { A: [[1, g], [0, e]], B: [(Ts - g) / b, (1 - e) / b] };
}

// ---------- dense linear algebra ----------
function cholesky(Mx) {
  const n = Mx.length, L = Mx.map(() => new Float64Array(n));
  for (let i = 0; i < n; i++) {
    for (let j = 0; j <= i; j++) {
      let s = Mx[i][j];
      for (let k = 0; k < j; k++) s -= L[i][k] * L[j][k];
      if (i === j) {
        if (!(s > 0)) throw new Error('matrix is not positive definite');
        L[i][i] = Math.sqrt(s);
      } else L[i][j] = s / L[j][j];
    }
  }
  return L;
}
function cholSolve(L, rhs) {
  const n = L.length, y = new Float64Array(n), x = new Float64Array(n);
  for (let i = 0; i < n; i++) { let s = rhs[i]; for (let k = 0; k < i; k++) s -= L[i][k] * y[k]; y[i] = s / L[i][i]; }
  for (let i = n - 1; i >= 0; i--) { let s = y[i]; for (let k = i + 1; k < n; k++) s -= L[k][i] * x[k]; x[i] = s / L[i][i]; }
  return x;
}

/**
 * A quadratic program  minimize 1/2 z'Pz + q'z  subject to  G z <= h  (P positive definite), solved by a
 * primal-dual interior-point method with Mehrotra's predictor-corrector, the textbook method for small
 * dense problems. G is given as sparse rows [[j, value], ...]. With slacks s = h - Gz >= 0 and multipliers
 * lambda >= 0, each step solves the Newton system for the KKT conditions
 *   Pz + q + G'lambda = 0,  Gz + s = h,  s_i lambda_i = mu
 * reduced to (P + G' diag(lambda/s) G) dz = ..., while mu is driven to zero.
 * Returns { z, lambda, iterations, converged }.
 */
export function solveQP(P, q, G, h, { tol = 1e-9, maxIter = 60 } = {}) {
  const n = P.length, m = G.length;
  const gi = G.map(r => Int32Array.from(r, e => e[0])), gv = G.map(r => Float64Array.from(r, e => e[1]));
  const Gz = z => Float64Array.from(gi, (ix, i) => { let a = 0; const vs = gv[i]; for (let k = 0; k < ix.length; k++) a += vs[k] * z[ix[k]]; return a; });
  const Gty = y => { const o = new Float64Array(n); for (let i = 0; i < m; i++) { const ix = gi[i], vs = gv[i]; for (let k = 0; k < ix.length; k++) o[ix[k]] += vs[k] * y[i]; } return o; };
  const Pz = z => P.map(r => r.reduce((a, v, j) => a + v * z[j], 0));
  const inf = v => { let b = 0; for (const x of v) b = Math.max(b, Math.abs(x)); return b; };
  let z = new Float64Array(n);
  const gz0 = Gz(z);
  let sl = Float64Array.from(h, (hi, i) => Math.max(1, hi - gz0[i]));
  let lam = new Float64Array(m).fill(1);
  const scaleD = 1 + inf(q), scaleP = 1 + inf(h);
  let it = 0, converged = false;
  for (; it < maxIter; it++) {
    const gz = Gz(z), pz = Pz(z), gtl = Gty(lam);
    const rd = pz.map((v, j) => v + q[j] + gtl[j]);
    const rp = gz.map((v, i) => v + sl[i] - h[i]);
    const mu = m ? sl.reduce((a, v, i) => a + v * lam[i], 0) / m : 0;
    if (inf(rd) <= tol * scaleD && inf(rp) <= tol * scaleP && mu <= tol) { converged = true; break; }
    const W = lam.map((l, i) => l / sl[i]);
    const K = P.map(r => Float64Array.from(r));
    for (let i = 0; i < m; i++) {
      const ix = gi[i], vs = gv[i], w = W[i];
      for (let a = 0; a < ix.length; a++) { const row = K[ix[a]], wa = w * vs[a]; for (let c = 0; c < ix.length; c++) row[ix[c]] += wa * vs[c]; }
    }
    const L = cholesky(K);
    // for a complementarity target rc (s_i lambda_i - rc_i -> 0): dz, then dlambda and ds
    const direction = rc => {
      const t = rp.map((v, i) => W[i] * v - rc[i] / sl[i]);
      const gt = Gty(t);
      const dz = cholSolve(L, rd.map((v, j) => -v - gt[j]));
      const gdz = Gz(dz);
      const dl = gdz.map((v, i) => W[i] * (v + rp[i]) - rc[i] / sl[i]);
      const ds = gdz.map((v, i) => -rp[i] - v);
      return { dz, dl, ds };
    };
    const maxStep = (x, dx) => { let a = 1; for (let i = 0; i < x.length; i++) if (dx[i] < 0) a = Math.min(a, -x[i] / dx[i]); return a; };
    const aff = direction(sl.map((v, i) => v * lam[i]));
    const aA = Math.min(maxStep(sl, aff.ds), maxStep(lam, aff.dl));
    const muAff = m ? sl.reduce((a, v, i) => a + (v + aA * aff.ds[i]) * (lam[i] + aA * aff.dl[i]), 0) / m : 0;
    const sigma = mu > 0 ? (muAff / mu) ** 3 : 0;
    const d = direction(sl.map((v, i) => v * lam[i] + aff.ds[i] * aff.dl[i] - sigma * mu));
    const a = Math.min(1, 0.99 * Math.min(maxStep(sl, d.ds), maxStep(lam, d.dl)));
    z = z.map((v, j) => v + a * d.dz[j]);
    sl = sl.map((v, i) => v + a * d.ds[i]);
    lam = lam.map((v, i) => v + a * d.dl[i]);
  }
  return { z: Array.from(z), lambda: Array.from(lam), iterations: it, converged };
}

/**
 * The MPC problem for the cart, condensed onto the N future forces U = [u0 ... u(N-1)] (plus one slack
 * s >= 0 when there is a wall). Predicted states x(k+1) = A x(k) + B u(k) give positions p = Pp x0 + Gp U
 * and speeds v = Pv x0 + Gv U for k = 1..N. Cost:
 *   sum_k  (p_k - target)^2 + qv v_k^2 + R u_k^2   (+ terminal weight qN on the last position error and speed)
 *   + Ws s^2 + Wl s
 * Constraints: |u_k| <= Fmax, and p_k <= wall + s for every k (a soft limit: s measures by how much the
 * plan has to cross the wall; it is 0 whenever the wall can be respected, because crossing costs far more
 * than anything else).
 */
export function cartMPC({ m = CART.m, b = CART.b, Ts = 0.1, N = 20, R = 0.01, qv = 0, qN = 0, Fmax = CART.Fmax, wall = null }) {
  const { A, B } = cartModel({ m, b }, Ts);
  // powers: x(k) = A^k x0 + sum_{j<k} A^(k-1-j) B u_j
  const Ak = [[[1, 0], [0, 1]]];
  for (let k = 1; k <= N; k++) { const P = Ak[k - 1]; Ak.push([[P[0][0] * A[0][0] + P[0][1] * A[1][0], P[0][0] * A[0][1] + P[0][1] * A[1][1]], [P[1][0] * A[0][0] + P[1][1] * A[1][0], P[1][0] * A[0][1] + P[1][1] * A[1][1]]]); }
  const AkB = Ak.map(P => [P[0][0] * B[0] + P[0][1] * B[1], P[1][0] * B[0] + P[1][1] * B[1]]);
  const Gp = [], Gv = []; // rows k = 1..N
  for (let k = 1; k <= N; k++) {
    Gp.push(Array.from({ length: N }, (_, j) => (j < k ? AkB[k - 1 - j][0] : 0)));
    Gv.push(Array.from({ length: N }, (_, j) => (j < k ? AkB[k - 1 - j][1] : 0)));
  }
  const soft = wall !== null && Number.isFinite(wall);
  const n = N + (soft ? 1 : 0);
  const wp = k => 1 + (k === N - 1 ? qN : 0), wv = k => qv + (k === N - 1 ? qN : 0);
  const Ws = 1e5, Wl = 1e4;
  // The slack is solved for in units of SC metres, so that its price per unit is 1 like the rest of
  // the problem: a slack in metres priced at 1e4 leaves the solver multipliers of 1e4 to drive to
  // the tolerance, which it cannot always do in floating point.
  const SC = 1 / Wl;
  const P = Array.from({ length: n }, () => new Array(n).fill(0));
  for (let i = 0; i < N; i++) for (let j = 0; j < N; j++) {
    let s = 0;
    for (let k = 0; k < N; k++) s += wp(k) * Gp[k][i] * Gp[k][j] + wv(k) * Gv[k][i] * Gv[k][j];
    P[i][j] = 2 * (s + (i === j ? R : 0));
  }
  if (soft) P[N][N] = 2 * Ws * SC * SC;
  // constraint rows G z <= h, as sparse rows: u_k <= Fmax, -u_k <= Fmax; with a wall, p_k - s <= wall
  // (p_k = free response + Gp U) and -s <= 0
  const G = [];
  for (let i = 0; i < N; i++) { G.push([[i, 1]]); G.push([[i, -1]]); }
  if (soft) {
    for (let k = 0; k < N; k++) G.push([...Gp[k].map((v, j) => [j, v]).filter(([, v]) => v !== 0), [N, -SC]]);
    G.push([[N, -1]]);
  }
  const free = x0 => Ak.slice(1).map(Pk => [Pk[0][0] * x0[0] + Pk[0][1] * x0[1], Pk[1][0] * x0[0] + Pk[1][1] * x0[1]]);
  /** Plans from state x0 = [position, speed]: returns the forces, predicted states and solver info. */
  function plan(x0, target) {
    const fr = free(x0);
    const q = new Array(n).fill(0);
    for (let j = 0; j < N; j++) {
      let s = 0;
      for (let k = 0; k < N; k++) s += wp(k) * Gp[k][j] * (fr[k][0] - target) + wv(k) * Gv[k][j] * fr[k][1];
      q[j] = 2 * s;
    }
    if (soft) q[N] = Wl * SC;
    const h = new Array(2 * N).fill(Fmax);
    if (soft) { for (let k = 0; k < N; k++) h.push(wall - fr[k][0]); h.push(0); }
    const res = solveQP(P, q, G, h);
    const U = res.z.slice(0, N).map(u => Math.max(-Fmax, Math.min(Fmax, u)));
    const pos = [x0[0]], vel = [x0[1]];
    let x = x0.slice();
    for (const u of U) { x = [A[0][0] * x[0] + A[0][1] * x[1] + B[0] * u, A[1][0] * x[0] + A[1][1] * x[1] + B[1] * u]; pos.push(x[0]); vel.push(x[1]); }
    return { U, pos, vel, slack: soft ? Math.max(0, res.z[N] * SC) : 0, iterations: res.iterations, converged: res.converged, q, h, z: res.z, lambda: res.lambda };
  }
  return { plan, A, B, Gp, Gv, P, G, N, Ts, cost: (z, q) => 0.5 * z.reduce((a, zi, i) => a + zi * P[i].reduce((b, v, j) => b + v * z[j], 0), 0) + z.reduce((a, zi, i) => a + zi * q[i], 0) };
}

/**
 * A closed-loop MPC run on the cart. The controller's model has mass mModel; the cart itself has mass
 * mTrue. replan: true replans every sample from the measured state (receding horizon); false plans once
 * at t = 0 and plays that plan back (open loop), with no force after it ends.
 * Returns the simulation plus every plan: plans[k] = { t, pos, vel, U, slack, iterations }.
 */
export function mpcRun({ N = 20, Ts = 0.1, R = 0.01, qv = 0, qN = 0, Fmax = CART.Fmax, wall = null, target = 1,
  mModel = CART.m, mTrue = CART.m, b = CART.b, p0 = 0, v0 = 0, tEnd = 6, replan = true }) {
  const ctl = cartMPC({ m: mModel, b, Ts, N, R, qv, qN, Fmax, wall });
  const plans = [];
  let first = null, iterMax = 0, allConverged = true;
  const controller = (t, x) => {
    const k = Math.round(t / Ts);
    if (replan || !first) {
      const p = ctl.plan(x, target);
      iterMax = Math.max(iterMax, p.iterations); allConverged = allConverged && p.converged;
      plans.push({ t, ...p });
      if (!first) first = p;
      return p.U[0];
    }
    return k < N ? first.U[k] : 0;
  };
  const plant = cartPlant({ m: mTrue, b, p0, v0 });
  const sim = simulate(plant, controller, { tEnd, dt: Ts / 10, Ts, limits: [-Fmax, Fmax], points: 1200 });
  return { ...sim, pos: sim.x[0], vel: sim.x[1], force: sim.u, plans, iterMax, allConverged, horizon: N * Ts };
}

/** Measurements of a run: worst crossing of the wall, overshoot past the target, settling, peak force. */
export function mpcMetrics(run, { target, wall = null, band = 0.01 }) {
  const { t, pos, vel } = run;
  const maxPos = Math.max(...pos);
  let settled = null;
  for (let i = t.length - 1; i >= 0; i--) {
    if (Math.abs(pos[i] - target) > band || Math.abs(vel[i]) > 0.05) { settled = i === t.length - 1 ? null : t[i + 1]; break; }
    if (i === 0) settled = 0;
  }
  return {
    crossed: wall !== null && Number.isFinite(wall) ? Math.max(0, maxPos - wall) : 0,
    overshoot: Math.max(0, maxPos - target),
    settled,
    finalError: pos[pos.length - 1] - target,
    peakForce: Math.max(...run.force.map(Math.abs)),
  };
}

/** Tab 13's challenge: move the cart 1 m when it is really 3 kg and the model says 2 kg. */
export const MOVE = { target: 1, mModel: 2, mTrue: 3, Fmax: 6, by: 2.5, overshoot: 0.01, band: 0.01, tEnd: 5 };

/**
 * Tab 14: park against a wall. The cart rolls at 2 m/s towards a wall 2 m ahead, with at most 6 N of
 * force. The controller aims for, and is limited to, a point `margin` metres short of the wall.
 * Parked: within 2 cm of the wall and below 5 cm/s, from 1.5 s on, without ever reaching past the wall.
 */
export const PARK = { wall: 2, v0: 2, Fmax: 6, by: 1.5, band: 0.02, tEnd: 5 };

export function parkRun({ N, R, margin, Ts = 0.1 }) {
  const aim = PARK.wall - margin;
  return mpcRun({ N, R, Ts, wall: aim, target: aim, v0: PARK.v0, Fmax: PARK.Fmax, tEnd: PARK.tEnd });
}

/** Furthest point reached past the wall (negative: the closest it came), and when it was parked for good. */
export function parkMetrics(run) {
  const { t, pos, vel } = run;
  const past = Math.max(...pos) - PARK.wall;
  const ok = i => pos[i] >= PARK.wall - PARK.band && pos[i] <= PARK.wall && Math.abs(vel[i]) < 0.05;
  let parked = 0;
  for (let i = t.length - 1; i >= 0; i--) if (!ok(i)) { parked = i === t.length - 1 ? null : t[i + 1]; break; }
  return { past, parked, finalGap: PARK.wall - pos[pos.length - 1], peakForce: Math.max(...run.force.map(Math.abs)) };
}

/** Time and distance to stop from speed v at full braking force F, with the rolling resistance helping. */
export function stoppingFrom(v, { m = CART.m, b = CART.b, F = CART.Fmax } = {}) {
  // m v' = -F - b v  =>  v(t) = (v0 + F/b) e^(-b t/m) - F/b
  const T = (m / b) * Math.log(1 + (b * v) / F);
  const d = (m / b) * (v - (F / b) * Math.log(1 + (b * v) / F));
  return { T, d };
}
