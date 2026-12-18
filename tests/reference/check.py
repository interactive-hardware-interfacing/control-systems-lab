# SPDX-License-Identifier: GPL-2.0-only
"""Compare the engine's plant simulations with SciPy solving the same equations independently.

  python3 tests/reference/check.py

The track car (a dynamic bicycle model with magic-formula tyres) is written out again here from its
documented equations and solved with solve_ivp, at hard steering that takes the tyres past their peak.
Linear plants (RC, DC motor speed, mass-spring-damper, series RLC, the heated room) are written
here as state-space matrices from their physical parameters and solved exactly with the matrix
exponential (scipy.linalg.expm): for a constant input u,
  x(t) = e^(At) x0 + integral_0^t e^(As) ds B u,
with the integral taken from the exponential of an augmented matrix (Van Loan's method). The car is nonlinear, so it is solved with
scipy.integrate.solve_ivp at tight tolerances. Exits 1 if any trajectory differs by more than
1e-6 of its range.
"""
import json
import math
import os
import subprocess
import sys

import numpy as np
from scipy import integrate, linalg

HERE = os.path.dirname(os.path.abspath(__file__))
cases = json.loads(subprocess.run(["node", os.path.join(HERE, "engine-dump.mjs")], check=True,
                                  capture_output=True, text=True).stdout)
G = 9.81
failures = []


def linear(kind, p):
    """(A, B, C, D, x0) for the plant, with input u (and, for the room, outside temperature)."""
    if kind == "rc":
        tau = p["R"] * p["C"]
        return [[-1 / tau]], [[1 / tau]], [[1]], [[0]], [0]
    if kind == "motor":
        R, Kt, Ke, J, b = p["R"], p["Kt"], p["Ke"], p["J"], p["b"]
        return [[-(b + Kt * Ke / R) / J]], [[Kt / (R * J)]], [[1]], [[0]], [0]
    if kind == "msd":
        m, c, k = p["m"], p["c"], p["k"]
        return [[0, 1], [-k / m, -c / m]], [[0], [1 / m]], [[1, 0]], [[0]], [0, 0]
    if kind == "rlc":
        R, L, C = p["R"], p["L"], p["C"]
        return [[0, 1 / C], [-1 / L, -R / L]], [[0], [1 / L]], [[1, 0]], [[0]], [0, 0]
    if kind == "room":
        Cr, Rw, P, Ch, Rh = p["Cr"], p["Rw"], p["P"], p["Ch"], p["Rh"]
        A = [[-(1 / Rh + 1 / Rw) / Cr, 1 / (Rh * Cr)], [1 / (Rh * Ch), -1 / (Rh * Ch)]]
        B = [[0, 1 / (Rw * Cr)], [P / Ch, 0]]  # inputs: heater on/off, outside temperature
        return A, B, [[1, 0]], [[0, 0]], [p["T0"], p["Th0"]]
    raise ValueError(kind)


def grade(s, road):
    up, top = road["start"], road["start"] + road["ramp"]
    down, end = top + road["length"], top + road["length"] + road["ramp"]
    smooth = lambda a: a * a * (3 - 2 * a)
    if s <= up or s >= end:
        return 0.0
    if s < top:
        return road["grade"] * smooth((s - up) / road["ramp"])
    if s <= down:
        return road["grade"]
    return road["grade"] * (1 - smooth((s - down) / road["ramp"]))


def car_rhs(p, u):
    m, road = p["m"], p["road"]

    def f(t, x):
        v, s, F = x
        th = math.atan(grade(s, road))
        resist = 0.5 * p["rho"] * p["CdA"] * v * abs(v) + p["Crr"] * m * G * math.cos(th) * math.tanh(v / 0.5)
        return [(F - resist - m * G * math.sin(th)) / m, v, (u - F) / p["tauEngine"]]
    return f


SHAPE = 1.4


def bicycle_rhs(p):
    """The track car (engine/vehicle.js) written out again from its documented equations."""
    m, Iz, L, share = p["m"], p["Iz"], p["L"], p["frontShare"]
    b = share * L
    a = L - b
    Fzf, Fzr = m * G * share, m * G * (1 - share)
    muF, muR = p["mu"] * p["frontGrip"], p["mu"] * p["rearGrip"]
    Cf, Cr, tau = p["Cf"], p["Cr"], p["tauSteer"]

    def tyre(C, alpha, Fmax):
        if Fmax <= 0:
            return 0.0
        B = C / (SHAPE * Fmax)
        return Fmax * math.sin(SHAPE * math.atan(B * alpha))

    def f(t, x):
        X, Y, psi, vx, vy, r, d = x
        Fx = p["Fx"]
        FxF, FxR = (0.0, Fx) if Fx >= 0 else (Fx * share, Fx * (1 - share))
        v = max(vx, 0.5)
        aF = d - math.atan2(vy + a * r, v)
        aR = -math.atan2(vy - b * r, v)
        capF = math.sqrt(max(0.0, (muF * Fzf) ** 2 - FxF ** 2))
        capR = math.sqrt(max(0.0, (muR * Fzr) ** 2 - FxR ** 2))
        fxF = math.copysign(min(abs(FxF), muF * Fzf), FxF)
        fxR = math.copysign(min(abs(FxR), muR * Fzr), FxR)
        Fyf, Fyr = tyre(Cf, aF, capF), tyre(Cr, aR, capR)
        drag = 0.5 * p["rho"] * p["CdA"] * vx * abs(vx)
        Fxb = fxF * math.cos(d) - Fyf * math.sin(d) + fxR - drag
        Fyb = fxF * math.sin(d) + Fyf * math.cos(d) + Fyr
        Mz = a * (fxF * math.sin(d) + Fyf * math.cos(d)) - b * Fyr
        return [vx * math.cos(psi) - vy * math.sin(psi), vx * math.sin(psi) + vy * math.cos(psi), r,
                Fxb / m + vy * r, Fyb / m - vx * r, Mz / Iz, (p["steer"] - d) / tau]
    return f


for c in cases:
    if c["kind"] == "bicycle":
        p, t = c["params"], np.array(c["t"])
        sol = integrate.solve_ivp(bicycle_rhs(p), (0, t[-1]), [0, 0, 0, 20, 0, 0, 0], t_eval=t,
                                  method="DOP853", rtol=1e-11, atol=1e-11, max_step=0.01)
        ours = np.array(c["states"]).T
        err = max(np.max(np.abs(ours[i] - sol.y[i])) / max(np.ptp(sol.y[i]), 1e-9) for i in range(7))
        name = f"bicycle steer {p['steer']} Fx {p['Fx']} mu {p['mu']} front {p['frontShare']} rear grip {p['rearGrip']}"
        print(f"{'ok ' if err < 1e-6 else 'BAD'} {err:.1e}  {name}")
        if err >= 1e-6:
            failures.append(name)
        continue
    t, y = np.array(c["t"]), np.array(c["y"])
    if c["kind"] == "car":
        p = c["params"]
        sol = integrate.solve_ivp(car_rhs(p, c["input"]), (0, t[-1]), [p["v0"], 0, p["F0"]], t_eval=t,
                                  method="DOP853", rtol=1e-11, atol=1e-11, max_step=0.05)
        ref = sol.y[0]
    else:
        A, B, C, D, x0 = (np.array(m, dtype=float) for m in linear(c["kind"], c["params"]))
        u = np.array([float(c["input"])] + ([c["params"]["Tout"]] if c["kind"] == "room" else []))
        n, k = A.shape[0], B.shape[1]
        ref = []
        for tt in t:
            # expm([[A, B], [0, 0]] t) = [[e^(At), integral e^(As) ds B], [0, I]]
            M = linalg.expm(np.block([[A, B], [np.zeros((k, n)), np.zeros((k, k))]]) * tt)
            x = M[:n, :n] @ x0 + M[:n, n:] @ u
            ref.append((C @ x)[0])
        ref = np.array(ref)
    span = max(np.ptp(ref), 1e-12)
    err = np.max(np.abs(y - ref)) / span
    name = f"{c['kind']} {json.dumps({k: v for k, v in c['params'].items() if k != 'road'})}"
    print(f"{'ok ' if err < 1e-6 else 'BAD'} {err:.1e}  {name}")
    if err >= 1e-6:
        failures.append(name)

if failures:
    print(f"\nFAILED: {len(failures)} plant(s) differ from SciPy")
    sys.exit(1)
print(f"\nall {len(cases)} plant simulations match SciPy")
