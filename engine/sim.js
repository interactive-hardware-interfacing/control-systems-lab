// SPDX-License-Identifier: GPL-2.0-only
// Continuous-time plant, sampled controller.
//
// The plant is integrated with fixed-step fourth-order Runge-Kutta (RK4). The controller runs only
// at its own sample times, every Ts seconds, and holds its output constant in between (a zero-order
// hold), as a microcontroller would. The plant step dt divides Ts, so samples land on steps exactly.
//
// Realism, all optional:
//   noise  : Gaussian sensor noise (standard deviation, in output units), seeded so every run of the
//            same setup gives the same noise.
//   limits : actuator saturation [uMin, uMax], applied to the controller's output.
//   d(t)   : a disturbance input passed to the plant (a hill, a load, an open window).
// Model mismatch is set up by the caller: the plant gets its true parameters and the controller is
// built from the parameters it believes.

/** Small seeded random number generator (mulberry32), the same on every machine. */
export function rng(seed = 1) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Standard normal samples from a uniform generator (Box-Muller). */
export function gaussian(rand) {
  let spare = null;
  return () => {
    if (spare !== null) { const s = spare; spare = null; return s; }
    let u = 0;
    while (u === 0) u = rand();
    const v = rand();
    const r = Math.sqrt(-2 * Math.log(u));
    spare = r * Math.sin(2 * Math.PI * v);
    return r * Math.cos(2 * Math.PI * v);
  };
}

/** One RK4 step of x' = f(t, x, u) with u held constant over the step. */
export function rk4Step(f, t, x, u, dt) {
  const n = x.length;
  const k1 = f(t, x, u);
  const x2 = new Array(n), x3 = new Array(n), x4 = new Array(n);
  for (let i = 0; i < n; i++) x2[i] = x[i] + 0.5 * dt * k1[i];
  const k2 = f(t + 0.5 * dt, x2, u);
  for (let i = 0; i < n; i++) x3[i] = x[i] + 0.5 * dt * k2[i];
  const k3 = f(t + 0.5 * dt, x3, u);
  for (let i = 0; i < n; i++) x4[i] = x[i] + dt * k3[i];
  const k4 = f(t + dt, x4, u);
  const out = new Array(n);
  for (let i = 0; i < n; i++) out[i] = x[i] + (dt / 6) * (k1[i] + 2 * k2[i] + 2 * k3[i] + k4[i]);
  return out;
}

const clamp = (v, lo, hi) => Math.min(hi, Math.max(lo, v));

/**
 * Simulate a plant under a sampled controller.
 *
 * plant: { f(t, x, u) -> dx/dt, y(x) -> measured output, x0: [] }
 * controller: (t, yMeasured) -> u. Called once per sample, at t = 0, Ts, 2Ts, ...
 *   (A controller with memory keeps it in its own closure.)
 * opts: { tEnd, dt, Ts, limits: [uMin, uMax] | null, noise: sigma, seed, points }
 *   dt is rounded so that Ts is a whole number of steps; points is roughly how many samples to keep
 *   for plotting (the rest are skipped).
 *
 * Returns { t, y, yMeas, u, x } arrays (x is one array per state), plus uChanges: every time the
 * controller's output changed, as [t, u] (exact, even where the plotted samples skip over it).
 */
export function simulate(plant, controller, { tEnd, dt, Ts = dt, limits = null, noise = 0, seed = 1, points = 1500 }) {
  const perSample = Math.max(1, Math.round(Ts / dt));
  const h = Ts / perSample;
  const steps = Math.round(tEnd / h);
  const keepEvery = Math.max(1, Math.floor(steps / points));
  const randn = gaussian(rng(seed));
  let x = plant.x0.slice();
  let u = 0, yMeas = 0;
  const out = { t: [], y: [], yMeas: [], u: [], x: plant.x0.map(() => []), uChanges: [] };
  const record = (t, y) => {
    out.t.push(t); out.y.push(y); out.yMeas.push(yMeas); out.u.push(u);
    x.forEach((xi, i) => out.x[i].push(xi));
  };
  for (let k = 0; k <= steps; k++) {
    const t = k * h;
    const y = plant.y(x);
    if (k % perSample === 0) {
      yMeas = noise ? y + noise * randn() : y; // a vector output (full-state feedback) passes through unchanged
      let next = controller(t, yMeas);
      if (limits) next = clamp(next, limits[0], limits[1]);
      if (k === 0 || next !== u) out.uChanges.push([t, next]);
      u = next;
    }
    if (k % keepEvery === 0 || k === steps) record(t, y);
    if (k < steps) x = rk4Step(plant.f, t, x, u, h);
  }
  return out;
}

/** Linear interpolation of a sampled signal at time t (clamped to the ends). */
export function sampleAt(ts, ys, t) {
  if (t <= ts[0]) return ys[0];
  if (t >= ts[ts.length - 1]) return ys[ys.length - 1];
  let lo = 0, hi = ts.length - 1;
  while (hi - lo > 1) { const mid = (lo + hi) >> 1; if (ts[mid] <= t) lo = mid; else hi = mid; }
  const a = (t - ts[lo]) / (ts[hi] - ts[lo]);
  return ys[lo] + a * (ys[hi] - ys[lo]);
}
