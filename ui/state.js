// SPDX-License-Identifier: GPL-2.0-only
// Cleaning a tab's settings that arrive in a link. A link can be old (made before a tab changed),
// edited by hand, or made up, and a value no control could produce (a horizon of a million steps, a
// sample time of a nanosecond) can stall the page for minutes. So every setting is checked against
// what the tab's own controls allow before the tab sees it.
//
// A tab declares `limits`: for each key either [min, max] or [min, max, 'int'] for a number, or a
// list of strings for a choice. Keys the tab does not have are dropped; a value of the wrong kind,
// a number that is not finite, or a choice not on the list falls back to the default; numbers are
// clamped into range. Nested settings (lists of runs, per-plant gains) are cleaned by the tab's own
// `sanitize(state)`, using the same helpers.

export const kindOf = v => (v === null ? 'null' : Array.isArray(v) ? 'array' : typeof v);

const MAX_TEXT = 200; // free text (a typed guess): long enough for anything a student types

/** One value against its default and its limit. */
export function cleanValue(v, dflt, lim) {
  if (dflt !== null && kindOf(v) !== kindOf(dflt)) return dflt;
  if (typeof v === 'number') {
    if (!Number.isFinite(v)) return dflt;
    if (Array.isArray(lim) && typeof lim[0] === 'number') {
      let x = Math.min(lim[1], Math.max(lim[0], v));
      if (lim[2] === 'int') x = Math.round(x);
      return x;
    }
    return v;
  }
  if (typeof v === 'string') {
    if (Array.isArray(lim) && typeof lim[0] === 'string') return lim.includes(v) ? v : dflt;
    return v.slice(0, MAX_TEXT);
  }
  return v;
}

/** The defaults, overlaid with every acceptable value from `state`. */
export function cleanState(base, state, limits = {}) {
  if (kindOf(state) !== 'object') return { ...base };
  const out = {};
  for (const k of Object.keys(base)) {
    out[k] = Object.hasOwn(state, k) ? cleanValue(state[k], base[k], limits[k]) : base[k];
  }
  return out;
}

/**
 * A list of objects from a link (a tab's run history), each cleaned against `base` and `limits`, plus
 * extra fields that are kept only if they are finite numbers, booleans or short strings.
 */
export function cleanList(list, base, limits, { extra = [], max = 8 } = {}) {
  if (!Array.isArray(list)) return [];
  return list.filter(e => kindOf(e) === 'object').slice(0, max).map(e => {
    const out = cleanState(base, e, limits);
    for (const k of extra) {
      const v = e[k];
      if ((typeof v === 'number' && Number.isFinite(v)) || typeof v === 'boolean' || (typeof v === 'string' && v.length <= 40)) out[k] = v;
    }
    return out;
  });
}
