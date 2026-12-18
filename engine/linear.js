// SPDX-License-Identifier: GPL-2.0-only
// Linear-systems tools for Unit C: complex numbers, polynomials and their roots, transfer functions
// (frequency response, margins, step response), and small matrices (state feedback by Ackermann).
// Polynomials are arrays of coefficients, highest power first: [1, 3, 2] is s^2 + 3 s + 2.
import { rk4Step } from './sim.js';

// ---------- complex numbers: [re, im] ----------
export const C = {
  add: (a, b) => [a[0] + b[0], a[1] + b[1]],
  sub: (a, b) => [a[0] - b[0], a[1] - b[1]],
  mul: (a, b) => [a[0] * b[0] - a[1] * b[1], a[0] * b[1] + a[1] * b[0]],
  div: (a, b) => { const d = b[0] * b[0] + b[1] * b[1]; return [(a[0] * b[0] + a[1] * b[1]) / d, (a[1] * b[0] - a[0] * b[1]) / d]; },
  abs: a => Math.hypot(a[0], a[1]),
  arg: a => Math.atan2(a[1], a[0]),
};

// ---------- polynomials ----------
export function polyMul(a, b) {
  const out = new Array(a.length + b.length - 1).fill(0);
  a.forEach((x, i) => b.forEach((y, j) => { out[i + j] += x * y; }));
  return out;
}
export function polyAdd(a, b) {
  const n = Math.max(a.length, b.length);
  const pa = [...new Array(n - a.length).fill(0), ...a], pb = [...new Array(n - b.length).fill(0), ...b];
  return pa.map((x, i) => x + pb[i]);
}
export const polyScale = (a, k) => a.map(x => x * k);
/** Evaluate a real polynomial at a complex point (Horner). */
export function polyEval(p, s) {
  let v = [0, 0];
  for (const c of p) v = C.add(C.mul(v, s), [c, 0]);
  return v;
}
/** The monic polynomial with these (complex) roots; conjugate pairs give real coefficients. */
export function polyFromRoots(roots) {
  let p = [[1, 0]];
  for (const r of roots) {
    const next = new Array(p.length + 1).fill(null).map(() => [0, 0]);
    p.forEach((c, i) => { next[i] = C.add(next[i], c); next[i + 1] = C.sub(next[i + 1], C.mul(c, r)); });
    p = next;
  }
  return p.map(c => c[0]);
}

/**
 * All roots of a real polynomial (degree up to about 10), by the Durand-Kerner iteration followed by
 * a few Newton steps on each root. Leading zeros are dropped. Returns [re, im] pairs, sorted by real part.
 */
export function roots(p) {
  let q = p.slice();
  while (q.length > 1 && Math.abs(q[0]) < 1e-300) q.shift();
  const n = q.length - 1;
  if (n < 1) return [];
  const a = q.map(c => c / q[0]);
  // a starting circle a bit larger than every root (Cauchy bound)
  const R = 1 + Math.max(...a.slice(1).map(Math.abs));
  let z = Array.from({ length: n }, (_, k) => { const th = (2 * Math.PI * k) / n + 0.4; return [R * Math.cos(th), R * Math.sin(th)]; });
  for (let it = 0; it < 500; it++) {
    let moved = 0;
    z = z.map((zi, i) => {
      let den = [1, 0];
      z.forEach((zj, j) => { if (j !== i) den = C.mul(den, C.sub(zi, zj)); });
      const step = C.div(polyEval(a, zi), den);
      moved = Math.max(moved, C.abs(step) / Math.max(1, C.abs(zi)));
      return C.sub(zi, step);
    });
    if (moved < 1e-15) break;
  }
  // Newton polish against the original polynomial
  const d = a.slice(0, -1).map((c, i) => c * (n - i));
  z = z.map(zi => {
    for (let k = 0; k < 3; k++) {
      const f = polyEval(a, zi), fp = polyEval(d, zi);
      if (C.abs(fp) === 0) break;
      zi = C.sub(zi, C.div(f, fp));
    }
    return Math.abs(zi[1]) < 1e-10 * Math.max(1, Math.abs(zi[0])) ? [zi[0], 0] : zi;
  });
  return z.sort((u, v) => u[0] - v[0] || u[1] - v[1]);
}

// ---------- transfer functions { num, den } ----------

/** L(j w) as [re, im], with an optional pure delay e^{-j w delay}. */
export function freq(tf, w, delay = 0) {
  const jw = [0, w];
  let v = C.div(polyEval(tf.num, jw), polyEval(tf.den, jw));
  if (delay) v = C.mul(v, [Math.cos(w * delay), -Math.sin(w * delay)]);
  return v;
}

/**
 * Bode data on a log grid from w0 to w1 (rad/s): magnitude in dB and phase in degrees, unwrapped so it
 * runs continuously from its low-frequency value.
 */
export function bode(tf, { w0 = 0.01, w1 = 1000, n = 400, delay = 0 } = {}) {
  const ws = Array.from({ length: n }, (_, i) => w0 * (w1 / w0) ** (i / (n - 1)));
  let prev = null, offset = 0;
  return ws.map(w => {
    const v = freq(tf, w, delay);
    let ph = (C.arg(v) * 180) / Math.PI;
    if (prev !== null) {
      while (ph + offset - prev > 180) offset -= 360;
      while (ph + offset - prev < -180) offset += 360;
    }
    ph += offset; prev = ph;
    return { w, mag: 20 * Math.log10(C.abs(v)), phase: ph };
  });
}

/**
 * Gain and phase margins of a loop L.
 *   gain crossover wc: |L| = 1; phase margin = 180 + phase(L(j wc))
 *   phase crossover w180: phase = -180; gain margin = 1 / |L(j w180)| (also in dB)
 * Searches a fine log grid, then refines each crossing by bisection. null where there is no crossing.
 */
export function margins(tf, { w0 = 1e-3, w1 = 1e5, delay = 0 } = {}) {
  const pts = bode(tf, { w0, w1, n: 3000, delay });
  const refine = (i, g) => { let a = pts[i - 1].w, b = pts[i].w; const ga = g(a); for (let k = 0; k < 80; k++) { const m = Math.sqrt(a * b); if (Math.sign(g(m)) === Math.sign(ga)) a = m; else b = m; } return Math.sqrt(a * b); };
  const phaseAt = w => { // continuous with the grid's unwrapping: pick the branch nearest the grid value
    const i = pts.findIndex(p => p.w >= w); const ref = pts[Math.max(0, i)].phase;
    let ph = (C.arg(freq(tf, w, delay)) * 180) / Math.PI;
    while (ph - ref > 180) ph -= 360; while (ph - ref < -180) ph += 360;
    return ph;
  };
  let wc = null, w180 = null;
  for (let i = 1; i < pts.length; i++) {
    if (wc === null && Math.sign(pts[i].mag) !== Math.sign(pts[i - 1].mag)) wc = refine(i, w => 20 * Math.log10(C.abs(freq(tf, w, delay))));
    if (w180 === null && Math.sign(pts[i].phase + 180) !== Math.sign(pts[i - 1].phase + 180)) w180 = refine(i, w => phaseAt(w) + 180);
  }
  const pm = wc === null ? null : 180 + phaseAt(wc);
  const gm = w180 === null ? null : 1 / C.abs(freq(tf, w180, delay));
  return { wc, pm, w180, gm, gmDb: gm === null ? null : 20 * Math.log10(gm) };
}

/** Closed loop of K G with unity negative feedback: K num / (den + K num). */
export function closeLoop(tf, K) {
  const kn = polyScale(tf.num, K);
  return { num: kn, den: polyAdd(tf.den, kn) };
}

/** First-order Pade approximation of a delay: e^{-s T} ~ (1 - s T/2) / (1 + s T/2). */
export function pade1(T) { return { num: [-T / 2, 1], den: [T / 2, 1] }; }
export function series(a, b) { return { num: polyMul(a.num, b.num), den: polyMul(a.den, b.den) }; }

/**
 * Unit-step response of a proper transfer function, from rest, through its controllable canonical
 * state-space form integrated with RK4. Returns { t, y }.
 */
export function stepResponse(tf, tEnd, n = 2000) {
  const den = tf.den.slice();
  while (Math.abs(den[0]) < 1e-300) den.shift();
  const deg = den.length - 1;
  const a = den.map(c => c / den[0]);
  const num = [...new Array(Math.max(0, deg + 1 - tf.num.length)).fill(0), ...tf.num].map(c => c / den[0]);
  const d = num[0]; // direct feedthrough when the degrees are equal
  const b = num.slice(1).map((c, i) => c - d * a[i + 1]); // b_{n-1} ... b_0
  // x' = A x + B u with A companion (x0' = x1, ..., x_{n-1}' = -a_n x0 - ... - a_1 x_{n-1}), y = sum b_k x_k + d u
  const f = (t, x, u) => x.map((_, i) => (i < deg - 1 ? x[i + 1] : u - a.slice(1).reduceRight((acc, ai, k) => acc + ai * x[deg - 1 - k], 0)));
  const out = x => b.reduce((acc, bk, i) => acc + bk * x[deg - 1 - i], 0) + d;
  const dt = tEnd / n;
  let x = new Array(deg).fill(0);
  const t = [0], y = [d]; // at t = 0 only the direct feedthrough shows
  const sub = 4;
  for (let k = 1; k <= n; k++) {
    for (let j = 0; j < sub; j++) x = rk4Step(f, 0, x, 1, dt / sub);
    t.push(k * dt); y.push(out(x));
  }
  return { t, y };
}

// ---------- small matrices (arrays of rows) ----------
export const M = {
  mul: (A, B) => A.map(r => B[0].map((_, j) => r.reduce((s, v, k) => s + v * B[k][j], 0))),
  add: (A, B) => A.map((r, i) => r.map((v, j) => v + B[i][j])),
  scale: (A, k) => A.map(r => r.map(v => v * k)),
  eye: n => Array.from({ length: n }, (_, i) => Array.from({ length: n }, (_, j) => (i === j ? 1 : 0))),
  vec: (A, x) => A.map(r => r.reduce((s, v, k) => s + v * x[k], 0)),
  /** Inverse by Gauss-Jordan with partial pivoting. */
  inv(A) {
    const n = A.length, a = A.map((r, i) => [...r, ...M.eye(n)[i]]);
    for (let c = 0; c < n; c++) {
      let p = c;
      for (let r = c + 1; r < n; r++) if (Math.abs(a[r][c]) > Math.abs(a[p][c])) p = r;
      if (Math.abs(a[p][c]) < 1e-14) throw new Error('matrix is singular');
      [a[c], a[p]] = [a[p], a[c]];
      const piv = a[c][c];
      a[c] = a[c].map(v => v / piv);
      for (let r = 0; r < n; r++) if (r !== c) { const f = a[r][c]; a[r] = a[r].map((v, j) => v - f * a[c][j]); }
    }
    return a.map(r => r.slice(n));
  },
  /** Characteristic polynomial det(sI - A) by the Faddeev-LeVerrier recursion. */
  charPoly(A) {
    const n = A.length;
    let Mk = M.eye(n), c = [1];
    for (let k = 1; k <= n; k++) {
      const AM = M.mul(A, Mk);
      const ck = -AM.reduce((s, r, i) => s + r[i], 0) / k;
      c.push(ck);
      Mk = M.add(AM, M.scale(M.eye(n), ck));
    }
    return c;
  },
};

/** Eigenvalues of a square matrix, as the roots of its characteristic polynomial. */
export function eig(A) { return roots(M.charPoly(A)); }

/**
 * State feedback u = -K x that puts the closed-loop poles (eigenvalues of A - B K) at `poles`, by
 * Ackermann's formula: K = [0 ... 0 1] Wc^{-1} phi(A), with Wc = [B, AB, ..., A^{n-1} B] and phi the
 * desired characteristic polynomial. B is a column given as a plain array.
 */
export function ackermann(A, B, poles) {
  const n = A.length;
  const cols = [B];
  for (let k = 1; k < n; k++) cols.push(M.vec(A, cols[k - 1]));
  const Wc = A.map((_, i) => cols.map(col => col[i]));
  const phi = polyFromRoots(poles); // [1, c1, ..., cn]
  let P = M.scale(M.eye(n), 0), Ak = M.eye(n);
  for (let k = n; k >= 0; k--) { P = M.add(P, M.scale(Ak, phi[k])); Ak = M.mul(Ak, A); }
  const last = M.inv(Wc)[n - 1];
  const Pt = P.map((_, j) => P.map(r => r[j]));
  return M.vec(Pt, last); // K_j = sum_i last_i phi(A)_ij: the last row of Wc^-1 times phi(A)
}
