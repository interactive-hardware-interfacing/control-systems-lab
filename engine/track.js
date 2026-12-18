// SPDX-License-Identifier: GPL-2.0-only
// Race tracks: a centreline built from straights and circular arcs, sampled every `ds` metres.
// Also: finding the nearest point on the centreline, and planning a speed profile from curvature.

/**
 * Build a track from segments: { straight: length } or { arc: radius, angle: degrees } (positive
 * angle turns left). Starts at the origin heading along +x.
 * Returns { pts: [{ s, x, y, heading, kappa }], length, closed, width }.
 */
export function buildTrack(segments, { ds = 0.5, width = 7 } = {}) {
  const pts = [];
  let x = 0, y = 0, h = 0, s = 0;
  const push = kappa => pts.push({ s, x, y, heading: h, kappa });
  for (const seg of segments) {
    if (seg.straight !== undefined) {
      const n = Math.max(1, Math.round(seg.straight / ds));
      const d = seg.straight / n;
      for (let i = 0; i < n; i++) { push(0); x += d * Math.cos(h); y += d * Math.sin(h); s += d; }
    } else {
      const R = seg.arc, ang = (seg.angle * Math.PI) / 180, len = R * Math.abs(ang);
      const kappa = Math.sign(ang) / R;
      const n = Math.max(1, Math.round(len / ds));
      const dh = ang / n, d = len / n;
      for (let i = 0; i < n; i++) {
        push(kappa);
        // exact chord of a circular arc: move along the chord at the mean heading
        const chord = 2 * R * Math.sin(Math.abs(dh) / 2);
        x += chord * Math.cos(h + dh / 2); y += chord * Math.sin(h + dh / 2);
        h += dh; s += d;
      }
    }
  }
  const gap = Math.hypot(x - pts[0].x, y - pts[0].y);
  const turn = Math.abs(Math.atan2(Math.sin(h), Math.cos(h)));
  return { pts, length: s, closed: gap < 1e-6 * Math.max(1, s) && turn < 1e-9, width, end: { x, y, heading: h } };
}

// The tracks students drive. Each is closed: its arcs turn a total of 360 degrees and it ends where it starts.
export const TRACKS = {
  oval: {
    name: 'Oval',
    segments: [{ straight: 200 }, { arc: 60, angle: 180 }, { straight: 200 }, { arc: 60, angle: 180 }],
  },
  club: {
    name: 'Club circuit',
    // A long straight, a fast left sweeper, a tight hairpin, a right-hander, a chicane, a back straight,
    // and two left corners onto the start straight. The two short straights near the end were solved
    // so the lap closes exactly (a test checks it).
    segments: [
      { straight: 200 }, { arc: 50, angle: 90 }, { straight: 40 }, { arc: 15, angle: 180 }, { straight: 25 },
      { arc: 25, angle: -90 }, { arc: 30, angle: -35 }, { arc: 30, angle: 35 }, { straight: 160 },
      { arc: 30, angle: 90 }, { straight: 0.8509 }, { arc: 20, angle: 90 }, { straight: 9.4146 },
    ],
  },
};

/** The track a tab uses, built once. */
const built = new Map();
export function track(id) {
  if (!built.has(id)) built.set(id, buildTrack(TRACKS[id].segments));
  return built.get(id);
}

/**
 * Nearest centreline point to (x, y), searching a window around index `hint` (pass the last answer;
 * the car moves a few metres between calls). Returns { i, e, s, heading, kappa }, where e is the signed
 * distance from the centreline (positive to the left of the direction of travel).
 */
export function project(tr, x, y, hint = 0, window = 120) {
  const n = tr.pts.length;
  let best = -1, bestD = Infinity;
  for (let k = -window; k <= window; k++) {
    const i = (((hint + k) % n) + n) % n;
    const p = tr.pts[i];
    const d = (p.x - x) ** 2 + (p.y - y) ** 2;
    if (d < bestD) { bestD = d; best = i; }
  }
  // refine on the segment to the next point
  const p = tr.pts[best], q = tr.pts[(best + 1) % n];
  const sx = q.x - p.x, sy = q.y - p.y, len2 = sx * sx + sy * sy;
  const a = Math.max(0, Math.min(1, ((x - p.x) * sx + (y - p.y) * sy) / len2));
  const cx = p.x + a * sx, cy = p.y + a * sy;
  const e = Math.cos(p.heading) * (y - cy) - Math.sin(p.heading) * (x - cx);
  const segLen = Math.sqrt(len2);
  return { i: best, e, s: p.s + a * segLen, heading: p.heading, kappa: p.kappa };
}

/** The centreline point a distance `ahead` further along from arc length s (wrapping round the lap). */
export function pointAhead(tr, s, ahead) {
  const L = tr.length, ds = tr.pts[1].s - tr.pts[0].s;
  const target = (((s + ahead) % L) + L) % L;
  const i = Math.min(tr.pts.length - 1, Math.floor(target / ds));
  const p = tr.pts[i], q = tr.pts[(i + 1) % tr.pts.length];
  const a = (target - p.s) / ds;
  return { x: p.x + a * (q.x - p.x), y: p.y + a * (q.y - p.y), s: target };
}

/**
 * The fastest speed profile around the track that never needs more than `lat` m/s^2 sideways,
 * `brake` m/s^2 braking or `accel` m/s^2 accelerating, capped at vMax.
 * Classic two-pass method: cap each point at sqrt(lat / |kappa|), then sweep forward limiting
 * acceleration and backward limiting braking (v^2 changes by at most 2 a ds per step). Runs over two
 * laps so the end of the lap brakes for the start.
 */
export function speedProfile(tr, { lat, brake, accel, vMax }) {
  const n = tr.pts.length, ds = tr.pts[1].s - tr.pts[0].s;
  const cap = tr.pts.map(p => Math.min(vMax, p.kappa ? Math.sqrt(lat / Math.abs(p.kappa)) : vMax));
  const v = cap.slice();
  for (let pass = 0; pass < 2; pass++) {
    for (let k = 1; k <= n; k++) { const i = k % n, j = (k - 1) % n; v[i] = Math.min(v[i], Math.sqrt(v[j] ** 2 + 2 * accel * ds)); }
    for (let k = n - 1; k >= 0; k--) { const i = k, j = (k + 1) % n; v[i] = Math.min(v[i], Math.sqrt(v[j] ** 2 + 2 * brake * ds)); }
  }
  return v;
}
