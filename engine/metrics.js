// SPDX-License-Identifier: GPL-2.0-only
// Step-response measurements and the textbook formulas they are compared with.

/**
 * Measure a step response y(t) that starts at y0 and heads for yf.
 * Returns times in the same units as t:
 *   t63      first time y covers 63.2% of the way (one time constant for a first-order system)
 *   rise     10% to 90% rise time
 *   peak, peakTime, overshoot (percent of the step; 0 if it never passes yf)
 *   settling time after which y stays within `band` (default 2%) of the step size around yf;
 *            null if it has not settled by the end of the record
 */
export function stepInfo(t, y, { y0 = y[0], yf = y[y.length - 1], band = 0.02 } = {}) {
  const span = yf - y0;
  if (span === 0) return { t63: null, rise: null, peak: y0, peakTime: 0, overshoot: 0, settling: 0 };
  const frac = v => (v - y0) / span;
  const cross = level => {
    for (let i = 1; i < t.length; i++) {
      const a = frac(y[i - 1]), b = frac(y[i]);
      if (a < level && b >= level) return t[i - 1] + ((level - a) / (b - a)) * (t[i] - t[i - 1]);
    }
    return null;
  };
  let pk = 0;
  for (let i = 1; i < y.length; i++) if (frac(y[i]) > frac(y[pk])) pk = i;
  const t10 = cross(0.1), t90 = cross(0.9);
  let settling = 0;
  for (let i = t.length - 1; i >= 0; i--) {
    if (Math.abs(frac(y[i]) - 1) > band) {
      settling = i === t.length - 1 ? null : interpolateExit(t, y, i, yf, span, band);
      break;
    }
  }
  return {
    t63: cross(1 - Math.exp(-1)),
    rise: t10 !== null && t90 !== null ? t90 - t10 : null,
    peak: y[pk], peakTime: t[pk],
    overshoot: Math.max(0, (frac(y[pk]) - 1) * 100),
    settling,
  };
}

// The time between samples i and i + 1 where |y - yf| falls to band * |span|.
function interpolateExit(t, y, i, yf, span, band) {
  const lim = band * Math.abs(span);
  const a = Math.abs(y[i] - yf), b = Math.abs(y[i + 1] - yf);
  if (a === b) return t[i + 1];
  return t[i] + ((a - lim) / (a - b)) * (t[i + 1] - t[i]);
}

/** Percent overshoot of an underdamped second-order system: 100 exp(-zeta pi / sqrt(1 - zeta^2)). */
export function overshootFormula(zeta) {
  return zeta >= 1 ? 0 : 100 * Math.exp((-zeta * Math.PI) / Math.sqrt(1 - zeta * zeta));
}

/** The damping ratio that gives a percent overshoot (inverse of overshootFormula). */
export function zetaForOvershoot(pct) {
  if (pct <= 0) return 1;
  const l = Math.log(pct / 100);
  return -l / Math.sqrt(Math.PI * Math.PI + l * l);
}

/** Exact unit-step response of wn^2 / (s^2 + 2 zeta wn s + wn^2), from rest, for any zeta > 0. */
export function secondOrderStep(zeta, wn, t) {
  if (zeta < 1) {
    const wd = wn * Math.sqrt(1 - zeta * zeta);
    return 1 - Math.exp(-zeta * wn * t) * (Math.cos(wd * t) + (zeta / Math.sqrt(1 - zeta * zeta)) * Math.sin(wd * t));
  }
  if (zeta === 1) return 1 - Math.exp(-wn * t) * (1 + wn * t);
  const r = Math.sqrt(zeta * zeta - 1);
  const p1 = -wn * (zeta - r), p2 = -wn * (zeta + r);
  return 1 + (p2 * Math.exp(p1 * t) - p1 * Math.exp(p2 * t)) / (p1 - p2);
}

/** Count how many times an on/off controller switched after time `from`, from sim.uChanges. */
export function countSwitches(uChanges, from = 0) {
  return uChanges.filter(([t], i) => i > 0 && t >= from).length;
}
