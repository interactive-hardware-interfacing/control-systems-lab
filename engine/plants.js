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
 * Road grade (rise over run) at position s, in meters: flat, a smooth ramp up to `grade`, a long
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

// ---------- DC motor with coil inductance (tabs 5-8) ----------

/**
 * A DC motor with its coil's inductance, a load torque, and a sensor that reads speed or angle
 * through a first-order filter (an encoder's speed estimate is always smoothed a little):
 *   L i' = V - R i - Ke w,   J w' = Kt i - b w - load(t),   theta' = w,   tauS m' = out - m
 * State: [i, w, theta, m]. Input: voltage V. Output: the sensor reading m of w ('speed') or theta
 * ('position'). With tauS = 0 the sensor is perfect and m simply copies the output.
 */
export const MOTOR = { R: 2, L: 0.02, Kt: 0.05, Ke: 0.05, J: 1e-4, b: 1e-5, tauS: 0.005, Vmax: 12 };

export function dcMotor({ R, L, Kt, Ke, J, b, tauS = 0, output = 'speed', load = () => 0 } = MOTOR) {
  const out = x => (output === 'speed' ? x[1] : x[2]);
  return {
    x0: [0, 0, 0, 0],
    dcGain: Kt / (b * R + Kt * Ke), // rad/s per volt, at steady state
    f: (t, x, V) => [
      (V - R * x[0] - Ke * x[1]) / L,
      (Kt * x[0] - b * x[1] - load(t)) / J,
      x[1],
      tauS > 0 ? (out(x) - x[3]) / tauS : 0,
    ],
    y: x => (tauS > 0 ? x[3] : out(x)),
    speed: x => x[1], angle: x => x[2], current: x => x[0],
  };
}

/**
 * Speed transfer function of dcMotor with its sensor, as polynomial coefficients in s, highest power
 * first: w_measured / V = Kt / ((L s + R)(J s + b) + Kt Ke) / (tauS s + 1).
 */
export function motorSpeedPoly({ R, L, Kt, Ke, J, b, tauS }) {
  const d2 = [L * J, L * b + R * J, R * b + Kt * Ke];
  const den = tauS > 0 ? [d2[0] * tauS, d2[0] + d2[1] * tauS, d2[1] + d2[2] * tauS, d2[2]] : d2;
  return { num: [Kt], den };
}

// ---------- Inverted pendulum on a cart (tab 8) ----------

/**
 * A pole of mass m and half-length l, hinged on a cart of mass M that a force F pushes sideways.
 * theta = 0 is upright; positive theta leans the pole in the +x direction. The classic equations
 * (uniform rod, no friction):
 *   theta'' = (g sin(theta) - cos(theta) (F + m l theta'^2 sin(theta)) / (M + m)) / (l (4/3 - m cos^2(theta) / (M + m)))
 *   x''     = (F + m l (theta'^2 sin(theta) - theta'' cos(theta))) / (M + m)
 * State: [x, x', theta, theta']. Output: theta. Pushing the cart under the pole (F > 0 when theta > 0)
 * stands it back up.
 */
export const CARTPOLE = { M: 1.0, m: 0.2, l: 0.5, Fmax: 20 };

export function cartPole({ M, m, l, theta0 = 0 } = CARTPOLE) {
  const tot = M + m;
  return {
    x0: [0, 0, theta0, 0],
    // growth rate of a small lean with no force: the unstable pole sqrt(g / (l (4/3 - m / (M + m))))
    fallRate: Math.sqrt(G / (l * (4 / 3 - m / tot))),
    f: (t, x, F) => {
      const [, xd, th, thd] = x;
      const s = Math.sin(th), c = Math.cos(th);
      const tmp = (F + m * l * thd * thd * s) / tot;
      const thdd = (G * s - c * tmp) / (l * (4 / 3 - (m * c * c) / tot));
      const xdd = tmp - (m * l * thdd * c) / tot;
      return [xd, xdd, thd, thdd];
    },
    y: x => x[2],
  };
}

// ---------- Drone altitude (tab 8) ----------

/**
 * A quadcopter climbing or descending: thrust T follows the command with the motors' lag tauT, and
 * gravity and air drag act on the mass: m z'' = T - m g - cd z' |z'|. State: [z, z', T].
 */
export const DRONE = { m: 1.2, tauT: 0.08, cd: 0.3, Tmax: 2.2 * 1.2 * 9.81 };

export function drone({ m, tauT, cd, z0 = 1 } = DRONE) {
  return {
    x0: [z0, 0, m * G],
    hover: m * G,
    f: (t, x, Tcmd) => [x[1], (x[2] - m * G - cd * x[1] * Math.abs(x[1])) / m, (Tcmd - x[2]) / tauT],
    y: x => x[0],
  };
}

/**
 * The cart-pole linearized about upright: x' = A x + B F, with x = [x, x', theta, theta'].
 * With D = l (4/3 - m/(M + m)), the equations above give near theta = 0
 *   theta'' = (g theta - F / (M + m)) / D
 *   x''     = F / (M + m) - m l theta'' / (M + m)
 */
export function cartPoleLinear({ M, m, l } = CARTPOLE) {
  const tot = M + m, D = l * (4 / 3 - m / tot);
  return {
    A: [[0, 1, 0, 0], [0, 0, -(m * l * G) / (tot * D), 0], [0, 0, 0, 1], [0, 0, G / D, 0]],
    B: [0, 1 / tot + (m * l) / (tot * tot * D), 0, -1 / (tot * D)],
  };
}
