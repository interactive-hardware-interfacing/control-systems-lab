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

Unit C's analysis tools (engine/linear.js) are checked the same way: closed-loop poles against
numpy.roots, Bode magnitude and phase against scipy.signal.freqs, gain and phase margins against
crossings found here with brentq, closed-loop step responses against scipy.signal.step, and
Ackermann pole placement on the linearized cart-pole against scipy.signal.place_poles. Closed-loop
poles are those of the loop without its delay, as on tab 10.

Unit D's MPC plans are quadratic programs: each must be feasible, cost no more than SciPy's SLSQP
finds, and pass an optimality certificate (multipliers on the active limits from SciPy's nnls).
With a long horizon and no active limits, the first planned force must be the LQR feedback from
scipy.linalg.solve_discrete_are.
"""
import json
import math
import os
import subprocess
import sys

import numpy as np
from scipy import integrate, linalg, signal
from scipy.optimize import brentq, minimize, nnls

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
    if kind == "dcmotor":
        R, L, Kt, Ke, J, b, tS = p["R"], p["L"], p["Kt"], p["Ke"], p["J"], p["b"], p["tauS"]
        # states i, w, theta, sensor; inputs: voltage and a constant load torque
        A = [[-R / L, -Ke / L, 0, 0], [Kt / J, -b / J, 0, 0], [0, 1, 0, 0], [0, 1 / tS, 0, -1 / tS]]
        B = [[1 / L, 0], [0, -1 / J], [0, 0], [0, 0]]
        return A, B, [[0, 0, 0, 1]], [[0, 0]], [0, 0, 0, 0]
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


def check(name, err, tol=1e-6):
    print(f"{'ok ' if err < tol else 'BAD'} {err:.1e}  {name}")
    if err >= tol:
        failures.append(name)


def order(z):
    """Sort roots by real part, then imaginary part, treating real parts equal to 1e-9 as equal, so that
    a conjugate pair whose real parts differ in the last digit still comes out in the same order."""
    z = np.asarray(z, dtype=complex)
    scale = max(np.max(np.abs(z)), 1e-300)
    return np.array(sorted(z, key=lambda v: (round(v.real / scale, 9), v.imag)))


def cplx(ps):
    return order([complex(re, im) for re, im in ps])


def margins_ref(num, den, delay):
    """Gain and phase crossovers found independently: brentq on |L| = 1 and on the unwrapped phase = -180."""
    L = lambda w: np.polyval(num, 1j * w) / np.polyval(den, 1j * w) * np.exp(-1j * w * delay)
    ws = np.logspace(-3, 5, 20001)
    mag = np.abs(L(ws))
    ph = np.unwrap(np.angle(L(ws)))
    i = np.where(np.diff(np.sign(mag - 1)))[0]
    wc = brentq(lambda w: abs(L(w)) - 1, ws[i[0]], ws[i[0] + 1], xtol=1e-14) if len(i) else None
    j = np.where(np.diff(np.sign(ph + np.pi)))[0]
    def phase(w):  # the exact phase, on the branch of the unwrapped grid next to w
        near = np.interp(w, ws, ph)
        return near + np.angle(L(w) * np.exp(-1j * near))
    w180 = brentq(lambda w: phase(w) + np.pi, ws[j[0]], ws[j[0] + 1], xtol=1e-14) if len(j) else None
    pm = 180 + np.degrees(phase(wc)) if wc else None
    gm = 1 / abs(L(w180)) if w180 else None
    return wc, pm, w180, gm


for c in cases:
    if c["kind"] == "analysis":
        p, num, den = c["params"], np.array(c["num"]), np.array(c["den"])
        name = f"analysis {p['loop']} K {p['K']} delay {p['delay']}"
        # closed-loop poles against numpy.roots
        ref = order(np.roots(np.polyadd(den, num)))
        check(name + ": closed-loop poles", np.max(np.abs(cplx(c["poles"]) - ref)) / np.max(np.abs(ref)), 1e-8)
        # Bode magnitude and phase against scipy.signal.freqs (the delay adds -w T to the phase)
        b = c["bode"]
        w = np.array([pt["w"] for pt in b])
        _, H = signal.freqs(num, den, worN=w)
        db = 20 * np.log10(np.abs(H))
        ph = np.degrees(np.unwrap(np.angle(H)) - w * p["delay"])
        ph += 360 * np.round((b[0]["phase"] - ph[0]) / 360)  # same branch as the engine
        check(name + ": Bode magnitude", np.max(np.abs(db - [pt["mag"] for pt in b])) / np.ptp(db))
        check(name + ": Bode phase", np.max(np.abs(ph - [pt["phase"] for pt in b])) / np.ptp(ph))
        # margins
        wc, pm, w180, gm = margins_ref(num, den, p["delay"])
        m = c["margins"]
        check(name + ": phase margin and crossover", max(abs(m["pm"] - pm) / 180, abs(m["wc"] - wc) / wc), 1e-6)
        if gm is None or m["gm"] is None:  # no -180 crossing: an infinite gain margin, which both must agree on
            check(name + ": no phase crossover (infinite gain margin)", 0 if gm is None and m["gm"] is None else 1)
        else:
            check(name + ": gain margin and crossover", max(abs(m["gm"] - gm) / gm, abs(m["w180"] - w180) / w180), 1e-6)
        # the closed-loop step response (no delay in the step: the tab uses a Pade model for that) against scipy.signal.step
        if p["delay"] == 0:
            t = np.array(c["t"])
            _, y = signal.step((num, np.polyadd(den, num)), T=t)
            check(name + ": closed-loop step response", np.max(np.abs(np.array(c["y"]) - y)) / np.ptp(y))
        continue
    if c["kind"] == "qp":
        # an MPC plan: the same quadratic program solved again by SciPy's SLSQP, from a different start
        P, q, G, h, z = (np.array(c[k], dtype=float) for k in ("P", "q", "G", "h", "z"))
        sol = minimize(lambda v: 0.5 * v @ P @ v + q @ v, np.zeros(len(q)), jac=lambda v: P @ v + q, method="SLSQP",
                       constraints=[{"type": "ineq", "fun": lambda v: h - G @ v, "jac": lambda v: -G}],
                       options={"ftol": 1e-15, "maxiter": 2000})
        cost = lambda v: 0.5 * v @ P @ v + q @ v
        name = f"MPC plan {json.dumps(c['params'])}"
        check(name + ": feasible", max(0, np.max(G @ z - h)), 1e-7)
        check(name + ": cost no worse than SciPy's", max(0, cost(z) - cost(sol.x)) / (1 + abs(cost(sol.x))), 1e-8)
        # optimality certificate: on the constraints active at z, multipliers lambda >= 0 found by SciPy's
        # non-negative least squares must make the gradient vanish (P z + q + G_A' lambda = 0). The problem is
        # strictly convex, so this proves z is the unique minimum.
        grad = P @ z + q
        active = (h - G @ z) <= 1e-6 * (1 + np.abs(h))
        if active.any():
            lam, resid = nnls(G[active].T, -grad)
        else:
            resid = np.linalg.norm(grad)
        check(name + f": optimal ({int(active.sum())} limit{'' if active.sum() == 1 else 's'} active)", resid / (1 + np.linalg.norm(q)), 1e-7)
        continue
    if c["kind"] == "lqr":
        A, B = np.array(c["A"]), np.array(c["B"]).reshape(-1, 1)
        Q, R = np.diag([1.0, c["params"]["qv"]]), np.array([[c["params"]["R"]]])
        S = linalg.solve_discrete_are(A, B, Q, R)
        K = np.linalg.solve(R + B.T @ S @ B, B.T @ S @ A)
        err = max(abs(u - (-(K @ np.array(x))[0])) / (1 + abs(u)) for x, u in c["u"])
        check(f"MPC with a long horizon and no active limits is LQR {json.dumps(c['params'])}", err, 1e-6)
        continue
    if c["kind"] == "placement":
        A, B, K = np.array(c["A"]), np.array(c["B"]).reshape(-1, 1), np.array(c["K"])
        want = cplx(c["poles"])
        name = f"pole placement on the cart-pole, radius {c['params']['w']}"
        check(name + ": open-loop eigenvalues", np.max(np.abs(cplx(c["eig"]) - order(linalg.eigvals(A)))) / np.max(np.abs(want)), 1e-8)
        got = order(linalg.eigvals(A - B @ K.reshape(1, -1)))
        check(name + ": eig(A - BK)", np.max(np.abs(got - want)) / np.max(np.abs(want)), 1e-8)
        ref = signal.place_poles(A, B, want).gain_matrix.ravel()  # single input: the gain is unique
        check(name + ": gains against scipy.signal.place_poles", np.max(np.abs(K - ref)) / np.max(np.abs(ref)), 1e-8)
        continue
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
    if c["kind"] in ("cartpole", "drone"):
        p = c["params"]
        if c["kind"] == "cartpole":
            M, m, l, F = p["M"], p["m"], p["l"], p["F"]

            def f(tt, x):
                _, xd, th, thd = x
                s, co = math.sin(th), math.cos(th)
                tmp = (F + m * l * thd * thd * s) / (M + m)
                thdd = (G * s - co * tmp) / (l * (4 / 3 - m * co * co / (M + m)))
                return [xd, tmp - m * l * thdd * co / (M + m), thd, thdd]
            x0, idx = [0, 0, p["theta0"], 0], 2
        else:
            m, tau, cd, T = p["m"], p["tauT"], p["cd"], p["T"]

            def f(tt, x):
                return [x[1], (x[2] - m * G - cd * x[1] * abs(x[1])) / m, (T - x[2]) / tau]
            x0, idx = [p["z0"], 0, m * G], 0
        sol = integrate.solve_ivp(f, (0, t[-1]), x0, t_eval=t, method="DOP853", rtol=1e-11, atol=1e-12)
        ref = sol.y[idx]
    elif c["kind"] == "car":
        p = c["params"]
        sol = integrate.solve_ivp(car_rhs(p, c["input"]), (0, t[-1]), [p["v0"], 0, p["F0"]], t_eval=t,
                                  method="DOP853", rtol=1e-11, atol=1e-11, max_step=0.05)
        ref = sol.y[0]
    else:
        A, B, C, D, x0 = (np.array(m, dtype=float) for m in linear(c["kind"], c["params"]))
        extra = {"room": [c["params"].get("Tout")], "dcmotor": [c["params"].get("load")]}.get(c["kind"], [])
        u = np.array([float(c["input"])] + extra)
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
    print(f"\nFAILED: {len(failures)} check(s) differ from SciPy")
    sys.exit(1)
print(f"\nall {len(cases)} cases match SciPy (plant simulations, and Unit C's poles, Bode plots, margins, step responses and pole placement, and Unit D's MPC plans)")
