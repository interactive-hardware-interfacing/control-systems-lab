// SPDX-License-Identifier: GPL-2.0-only
// Prints the engine's simulations of each plant as JSON, with the parameters used, for check.py to
// compare against SciPy solving the same equations.
//   node tests/reference/engine-dump.mjs
import { simulate, rk4Step } from '../../engine/sim.js';
import { bicycle, CAR } from '../../engine/vehicle.js';
import * as P from '../../engine/plants.js';
import { flatRoadForce } from '../../engine/plants.js';

const cases = [];
const add = (kind, params, plant, input, tEnd, dt) => {
  const sim = simulate(plant, () => input, { tEnd, dt, points: 400 });
  cases.push({ kind, params, input, t: sim.t, y: sim.y, x: sim.x });
};

for (const [R, C] of [[1e3, 1e-6], [10e3, 100e-6]]) add('rc', { R, C }, P.rc({ R, C }), 5, 6 * R * C, R * C / 1000);
for (const p of [{ R: 2, Kt: 0.05, Ke: 0.05, J: 2e-5, b: 1e-5 }, { R: 8, Kt: 0.12, Ke: 0.12, J: 2e-4, b: 1e-5 }]) {
  const pl = P.motorSpeed(p); add('motor', p, pl, 12, 6 * pl.tau, pl.tau / 1000);
}
for (const p of [{ m: 1, c: 0.5, k: 25 }, { m: 1, c: 8, k: 25 }, { m: 2, c: 20, k: 10 }]) add('msd', p, P.massSpringDamper(p), 10, 8, 1e-3);
for (const p of [{ R: 5, L: 0.1, C: 1e-4 }, { R: 60, L: 0.1, C: 1e-4 }, { R: 200, L: 0.05, C: 1e-4 }]) add('rlc', p, P.seriesRLC(p), 1, 0.15, 1e-5);
{
  const p = { Cr: 4e5, Rw: 0.01, P: 2500, Tout: 5, T0: 19, Ch: 1.5e5, Rh: 0.004, Th0: 19 };
  add('room', p, P.room({ ...p, radiator: true }), 1, 4 * 3600, 1);
}
{
  // the car under a fixed engine force, over a hill: nonlinear, so SciPy's ODE solver is the reference
  const road = { start: 250, ramp: 60, length: 350, grade: 0.06 };
  const m = 1600, F0 = flatRoadForce({ m: 1200 }, 100 / 3.6);
  add('car', { m, road, F0, v0: 100 / 3.6, CdA: 0.7, rho: 1.2, Crr: 0.012, tauEngine: 0.5 }, P.car({ m, road, v0: 100 / 3.6, F0 }), F0, 50, 0.01);
}
{
  // the track car, open loop: a steering command and engine or brake force held fixed, from 20 m/s.
  // Hard enough steering to push the tyres past their peak, so the nonlinear part is exercised.
  for (const [steer, Fx, carOpts] of [[0.03, 800, { mu: 1 }], [0.12, 0, { mu: 0.6, frontShare: 0.45 }], [0.04, -3000, { mu: 0.8, rearGrip: 0.85 }]]) {
    const car = { ...CAR, ...carOpts };
    const m = bicycle(car);
    let x = [0, 0, 0, 20, 0, 0, 0];
    const t = [], X = [];
    const dt = 0.002;
    for (let k = 0; k <= 3000; k++) {
      if (k % 10 === 0) { t.push(k * dt); X.push(x.slice()); }
      x = rk4Step(m.f, k * dt, x, [steer, Fx], dt);
      // stay where the model is used: the tabs stop a run once the car is 45 degrees to its path
      if (Math.abs(Math.atan2(x[4], x[3])) > Math.PI / 4 || x[3] < 1) throw new Error(`reference case ${steer}/${Fx} leaves the model's range`);
    }
    cases.push({ kind: 'bicycle', params: { ...car, steer, Fx }, input: Fx, t, states: X });
  }
}
process.stdout.write(JSON.stringify(cases));
