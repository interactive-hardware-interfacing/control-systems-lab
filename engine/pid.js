// SPDX-License-Identifier: GPL-2.0-only
// A discrete-time PID controller, the way it is written on a microcontroller.
//
// Every Ts seconds:
//   e = r - y
//   P = Kp e
//   I = I + Ki Ts e                      (unless anti-windup holds it, see below)
//   D = Kd d/dt (e or -y), through a first-order filter with time constant Kd / (Kp N) (at least
//       Ts / 10, and Ts / 10 when Kp = 0), computed by the backward difference
//   u = P + I + D + feedforward, then clamped to [uMin, uMax]
//
// Options:
//   dOnMeasurement : differentiate -y instead of e, so a setpoint step does not kick the output
//   antiWindup     : 'none' or 'clamp' (conditional integration: stop integrating while the output is
//                    saturated and the error would push it further into saturation)
//   N              : derivative filter: the derivative acts like a pure D up to about N Kp / Kd rad/s
//
// The controller keeps its own memory in a closure; make a fresh one for every run.
export function pid({ Kp = 0, Ki = 0, Kd = 0, Ts, N = 10, limits = null, antiWindup = 'clamp', dOnMeasurement = true, ref, feedforward = () => 0 }) {
  let I = 0, prevSignal = null, D = 0;
  const tf = Kd > 0 && Kp > 0 ? Math.max(Kd / (Kp * N), Ts / 10) : Ts / 10; // derivative filter time constant
  const parts = { P: 0, I: 0, D: 0, u: 0 };
  const controller = (t, y) => {
    const r = ref(t);
    const e = r - y;
    const sig = dOnMeasurement ? -y : e;
    if (prevSignal === null) prevSignal = sig;
    // filtered derivative, backward Euler: D = (tf D + Kd (sig - prev)) / (tf + Ts)
    D = (tf * D + Kd * (sig - prevSignal)) / (tf + Ts);
    prevSignal = sig;
    const P = Kp * e;
    const ff = feedforward(t);
    let Inext = I + Ki * Ts * e;
    let u = P + Inext + D + ff;
    if (limits) {
      const sat = u > limits[1] ? 1 : u < limits[0] ? -1 : 0;
      if (antiWindup === 'clamp' && sat !== 0 && Math.sign(e) === sat) {
        Inext = I; // do not integrate further into the limit
        u = P + Inext + D + ff;
      }
      u = Math.min(limits[1], Math.max(limits[0], u));
    }
    I = Inext;
    parts.P = P; parts.I = I; parts.D = D; parts.u = u;
    return u;
  };
  controller.parts = parts;
  return controller;
}
