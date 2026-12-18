// SPDX-License-Identifier: GPL-2.0-only
// A car as a dynamic bicycle model: the two front wheels are lumped into one, and so are the rear.
//
// State x = [X, Y, psi, vx, vy, r, delta]: position (m), heading (rad), forward and sideways speed in
// the car's own frame (m/s), yaw rate (rad/s), and the front wheels' actual steering angle (rad).
// Inputs u = [deltaCmd, Fx]: the commanded steering angle (rad) and the total longitudinal force from
// the engine or brakes (N). The wheels follow the command with a first-order lag (tauSteer), standing
// for the steering system and the driver's hands: without it no controller could ever weave.
//
// Tyres: each axle's sideways force follows a simplified Pacejka "magic formula",
//   F = Fmax sin(S atan(B alpha)),  with B = C / (S Fmax) and shape S = 1.4,
// which starts out proportional to the slip angle (cornering stiffness C), peaks at the grip limit
// mu Fz a few degrees later, and falls to about 81% of the peak when the tyre slides. Whatever grip the
// axle spends on driving or braking is not available sideways (the friction circle):
// Fmax = sqrt((mu Fz)^2 - Fx_axle^2). Driving force goes to the rear wheels; braking is split between
// the axles in proportion to their load. Loads are static: no weight transfer. Air drag is included.

export const G = 9.81;

/** Default car: a mid-size saloon, rear-wheel drive. */
export const CAR = {
  m: 1500, Iz: 2250, L: 2.6, frontShare: 0.55, Cf: 120000, Cr: 120000, mu: 1.0, frontGrip: 1.0, rearGrip: 1.0,
  CdA: 0.7, rho: 1.2, maxSteer: (35 * Math.PI) / 180, maxDrive: 6000, maxBrake: 15000, tauSteer: 0.15,
};

/** Axle positions and static loads from the weight distribution (frontShare = fraction on the front axle). */
export function geometry(car) {
  const b = car.frontShare * car.L, a = car.L - b; // more weight on the front means the CG is nearer the front
  return { a, b, Fzf: car.m * G * car.frontShare, Fzr: car.m * G * (1 - car.frontShare) };
}

/**
 * Understeer gradient (rad of extra steering per m/s^2 of sideways acceleration), in the linear
 * range: K = (m / L) (b / Cf - a / Cr). Positive understeers, negative oversteers, zero is neutral.
 */
export function understeerGradient(car) {
  const { a, b } = geometry(car);
  return (car.m / car.L) * (b / car.Cf - a / car.Cr);
}

export const SHAPE = 1.4;

/** Tyre sideways force for slip angle alpha, cornering stiffness C and peak Fmax (magic formula). */
export function tyreForce(C, alpha, Fmax) {
  if (Fmax <= 0) return 0;
  const B = C / (SHAPE * Fmax);
  // beyond the slip angle of zero force on the far side, hold the sliding value (atan has finite range)
  return Fmax * Math.sin(SHAPE * Math.atan(B * alpha));
}

/** The slip angle (rad) at which the tyre gives its peak force: S atan(B alpha) = pi / 2. */
export function peakSlip(C, Fmax) {
  return Math.tan(Math.PI / (2 * SHAPE)) * (SHAPE * Fmax) / C;
}

/** The model as f(t, x, u) for the RK4 integrator, plus helpers for reading forces back. */
export function bicycle(car = CAR) {
  const { a, b, Fzf, Fzr } = geometry(car);
  // frontGrip and rearGrip scale the road's mu for each axle (1 = new tyres, below 1 = worn)
  const muF = car.mu * car.frontGrip, muR = car.mu * car.rearGrip;
  const split = Fx => (Fx >= 0 ? [0, Fx] : [Fx * car.frontShare, Fx * (1 - car.frontShare)]);
  const forces = (x, u) => {
    const [, , , vx, vy, r, delta] = x;
    const Fx = u[1];
    const v = Math.max(vx, 0.5); // the slip angles need forward motion; the tabs never go slower than this
    const alphaF = delta - Math.atan2(vy + a * r, v);
    const alphaR = -Math.atan2(vy - b * r, v);
    const [FxF, FxR] = split(Fx);
    const capF = Math.sqrt(Math.max(0, (muF * Fzf) ** 2 - FxF ** 2));
    const capR = Math.sqrt(Math.max(0, (muR * Fzr) ** 2 - FxR ** 2));
    // longitudinal force cannot exceed the grip either
    const fxF = Math.sign(FxF) * Math.min(Math.abs(FxF), muF * Fzf);
    const fxR = Math.sign(FxR) * Math.min(Math.abs(FxR), muR * Fzr);
    const Fyf = tyreForce(car.Cf, alphaF, capF), Fyr = tyreForce(car.Cr, alphaR, capR);
    return { alphaF, alphaR, Fyf, Fyr, fxF, fxR, capF, capR, useF: Math.hypot(Fyf, fxF) / (muF * Fzf), useR: Math.hypot(Fyr, fxR) / (muR * Fzr) };
  };
  const f = (t, x, u) => {
    const [, , psi, vx, vy, r, delta] = x;
    const F = forces(x, u);
    const drag = 0.5 * car.rho * car.CdA * vx * Math.abs(vx);
    const cd = Math.cos(delta), sd = Math.sin(delta);
    const Fxb = F.fxF * cd - F.Fyf * sd + F.fxR - drag; // body-frame forces
    const Fyb = F.fxF * sd + F.Fyf * cd + F.Fyr;
    const Mz = a * (F.fxF * sd + F.Fyf * cd) - b * F.Fyr;
    return [
      vx * Math.cos(psi) - vy * Math.sin(psi),
      vx * Math.sin(psi) + vy * Math.cos(psi),
      r,
      Fxb / car.m + vy * r,
      Fyb / car.m - vx * r,
      Mz / car.Iz,
      (u[0] - delta) / car.tauSteer,
    ];
  };
  return { f, forces, a, b, Fzf, Fzr, muF, muR, car };
}
