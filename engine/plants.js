// SPDX-License-Identifier: GPL-2.0-only
// Plant models: physical systems written as x' = f(t, x, u), in SI units.
// Each builder takes physical parameters and returns { f, y, x0, ...derived quantities }.
// The parameters are round illustrative numbers, not those of any particular product.

export const G = 9.81; // m/s^2

// ---------- First order ----------

/** RC low-pass: the capacitor voltage follows the input voltage u. State: [vC]. tau = R C. */
export function rc({ R, C, v0 = 0 }) {
  const tau = R * C;
  return { tau, gain: 1, x0: [v0], f: (t, x, u) => [(u - x[0]) / tau], y: x => x[0] };
}

/**
 * DC motor speed, armature inductance neglected (it is far faster than the mechanics).
 * J w' = Kt i - b w,  i = (V - Ke w) / R. State: [w] (rad/s). Input: armature voltage V.
 * Then tau = J R / (b R + Kt Ke) and steady-state gain K = Kt / (b R + Kt Ke) (rad/s per volt).
 */
export function motorSpeed({ R, Kt, Ke, J, b, w0 = 0 }) {
  const den = b * R + Kt * Ke;
  return {
    tau: (J * R) / den, gain: Kt / den, x0: [w0],
    f: (t, x, u) => [(Kt * (u - Ke * x[0]) / R - b * x[0]) / J],
    y: x => x[0],
    current: (x, u) => (u - Ke * x[0]) / R,
  };
}

/** A generic first-order system K / (tau s + 1). State: [y]. */
export function firstOrder({ K, tau, y0 = 0 }) {
  return { tau, gain: K, x0: [y0], f: (t, x, u) => [(K * u - x[0]) / tau], y: x => x[0] };
}

// ---------- Second order ----------

/**
 * Mass-spring-damper driven by a force: m x'' + c x' + k x = F. State: [x, v]. Output: position.
 * wn = sqrt(k / m), zeta = c / (2 sqrt(k m)), steady-state gain 1 / k.
 */
export function massSpringDamper({ m, c, k, x0 = 0, v0 = 0 }) {
  return {
    wn: Math.sqrt(k / m), zeta: c / (2 * Math.sqrt(k * m)), gain: 1 / k, x0: [x0, v0],
    f: (t, x, u) => [x[1], (u - c * x[1] - k * x[0]) / m],
    y: x => x[0],
  };
}

/**
 * Series RLC driven by a voltage, output across the capacitor: L q'' + R q' + q / C = V.
 * State: [vC, i]. wn = 1 / sqrt(L C), zeta = (R / 2) sqrt(C / L), steady-state gain 1.
 */
export function seriesRLC({ R, L, C, v0 = 0, i0 = 0 }) {
  return {
    wn: 1 / Math.sqrt(L * C), zeta: (R / 2) * Math.sqrt(C / L), gain: 1, x0: [v0, i0],
    f: (t, x, u) => [x[1] / C, (u - R * x[1] - x[0]) / L],
    y: x => x[0],
  };
}

// ---------- Car on a road (cruise control) ----------

/**
 * Road grade (rise over run) at position s, in metres: flat, a smooth ramp up to `grade`, a long
 * climb, a ramp back down, then flat again.
 */
export function roadGrade(s, { grade, start = 200, ramp = 50, length = 1200 }) {
  const up = start, top = start + ramp, down = start + ramp + length, end = down + ramp;
  const smooth = a => a * a * (3 - 2 * a); // smoothstep 0..1
  if (s <= up || s >= end) return 0;
  if (s < top) return grade * smooth((s - up) / ramp);
  if (s <= down) return grade;
  return grade * (1 - smooth((s - down) / ramp));
}

/** Road height (m) at position s: the integral of the grade, by the trapezoid rule on a 1 m grid. */
export function roadHeight(s, road) {
  let hgt = 0;
  const n = Math.max(1, Math.ceil(s));
  const d = s / n;
  for (let i = 0; i < n; i++) hgt += 0.5 * d * (roadGrade(i * d, road) + roadGrade((i + 1) * d, road));
  return hgt;
}

/**
 * Car: m v' = F - (rolling + aerodynamic drag) - m g sin(theta), with the engine force F following
 * the commanded force u through a first-order lag (tauEngine): F' = (u - F) / tauEngine.
 * State: [v, s, F] (speed m/s, position m, engine force N). Output: speed.
 */
export function car({ m, CdA = 0.7, rho = 1.2, Crr = 0.012, tauEngine = 0.5, road, v0, F0 = 0 }) {
  // Rolling resistance opposes motion; it fades in near standstill so a stalled car settles smoothly.
  const resist = (v, theta) => 0.5 * rho * CdA * v * Math.abs(v) + Crr * m * G * Math.cos(theta) * Math.tanh(v / 0.5);
  return {
    x0: [v0, 0, F0],
    resist,
    f: (t, x, u) => {
      const theta = Math.atan(roadGrade(x[1], road));
      return [(x[2] - resist(x[0], theta) - m * G * Math.sin(theta)) / m, x[0], (u - x[2]) / tauEngine];
    },
    y: x => x[0],
  };
}

/** Engine force a car of mass m needs to hold speed v on flat road (what a cruise "calibration" stores). */
export function flatRoadForce({ m, CdA = 0.7, rho = 1.2, Crr = 0.012 }, v) {
  return 0.5 * rho * CdA * v * v + Crr * m * G;
}

// ---------- Heated room ----------

/**
 * A room heated by a radiator. The heater (power P when on, u = 0 or 1) warms the radiator, the
 * radiator warms the room, and the room loses heat to the outside:
 *   Ch Th' = P u - (Th - T) / Rh
 *   Cr T'  = (Th - T) / Rh - (T - Tout) / Rw
 * State: [T, Th] in deg C. Output: room temperature T.
 * With radiator: false the heater warms the room directly (one state), Cr T' = P u - (T - Tout) / Rw.
 */
export function room({ Cr, Rw, P, Tout, T0, radiator = true, Ch = 0, Rh = 0, Th0 = T0 }) {
  if (!radiator) {
    return { tau: Rw * Cr, x0: [T0], f: (t, x, u) => [(P * u - (x[0] - Tout) / Rw) / Cr], y: x => x[0] };
  }
  return {
    tau: Rw * Cr,
    x0: [T0, Th0],
    f: (t, x, u) => [((x[1] - x[0]) / Rh - (x[0] - Tout) / Rw) / Cr, (P * u - (x[1] - x[0]) / Rh) / Ch],
    y: x => x[0],
  };
}
