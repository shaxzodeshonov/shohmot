// Turned-wood chess pieces for the table style, drawn in 3D with the scene's own
// camera: each piece is a lathe profile (radius by height). Every ring of the
// profile is projected, the silhouette joins their left and right edges, the base
// and the collars get elliptical rims, and a cylindrical gradient shades the body
// like polished wood. Crowns (cross, coronet, crenels, mitre) and the knight's head
// are added on top. No 3D engine.

// [radius, height] in board squares, bottom to top. `cap` marks a flat top face.
const PROFILES = {
  P: { pts: [[0.31, 0], [0.31, 0.06], [0.26, 0.1], [0.24, 0.14], [0.16, 0.2], [0.115, 0.42], [0.17, 0.47], [0.17, 0.51], [0.1, 0.54]], ball: [0.7, 0.165] },
  R: { pts: [[0.34, 0], [0.34, 0.07], [0.28, 0.11], [0.27, 0.15], [0.2, 0.21], [0.165, 0.72], [0.22, 0.77], [0.245, 0.81], [0.245, 1.02]], cap: true, crenels: true },
  B: { pts: [[0.32, 0], [0.32, 0.07], [0.27, 0.11], [0.25, 0.15], [0.155, 0.23], [0.11, 0.6], [0.185, 0.65], [0.185, 0.69], [0.1, 0.72], [0.145, 0.77], [0.17, 0.87], [0.155, 0.98], [0.11, 1.07], [0.05, 1.14], [0.0, 1.17]], ball: [1.21, 0.055], slit: true },
  Q: { pts: [[0.35, 0], [0.35, 0.07], [0.29, 0.11], [0.27, 0.16], [0.165, 0.25], [0.12, 0.8], [0.2, 0.86], [0.2, 0.9], [0.13, 0.94], [0.17, 1.06], [0.225, 1.22], [0.225, 1.26]], cap: true, coronet: true, ball: [1.38, 0.07] },
  K: { pts: [[0.36, 0], [0.36, 0.07], [0.3, 0.11], [0.28, 0.16], [0.17, 0.26], [0.125, 0.84], [0.21, 0.9], [0.21, 0.94], [0.135, 0.98], [0.175, 1.1], [0.215, 1.24], [0.19, 1.29], [0.13, 1.34], [0.06, 1.37], [0, 1.38]], cross: true },
  N: { pts: [[0.33, 0], [0.33, 0.07], [0.28, 0.11], [0.26, 0.16], [0.23, 0.23], [0.23, 0.28]], cap: true, head: true },
};
// Where the eyes sit (height, in squares).
export const EYE_AT = { P: 0.71, R: 0.55, B: 0.9, Q: 1.0, K: 1.04, N: 0.78 };
export const TOP_AT = { P: 0.9, R: 1.04, B: 1.28, Q: 1.46, K: 1.62, N: 1.2 };

export function pieceDefs() {
  const g = (id, stops) => `<linearGradient id="${id}" x1="0" y1="0" x2="1" y2="0">${stops.map(([o, c]) => `<stop offset="${o}" stop-color="${c}"/>`).join('')}</linearGradient>`;
  return g('pw', [[0, '#8f7a5c'], [0.18, '#d9c9a8'], [0.36, '#fbf3e0'], [0.55, '#e8dbbd'], [0.85, '#b29d7a'], [1, '#7d6a4e']])
    + g('pb', [[0, '#0c0a09'], [0.2, '#2b2420'], [0.36, '#5b4c42'], [0.52, '#2f2723'], [0.85, '#15110f'], [1, '#070606']])
    + g('pwTop', [[0, '#e3d4b3'], [0.4, '#fff8e8'], [1, '#cdbb98']])
    + g('pbTop', [[0, '#2a221e'], [0.4, '#6a594d'], [1, '#1d1815']]);
}

const f = (n) => n.toFixed(1);

// P: the camera's project(); world: [x, 0, z]; piece: 'wK'; o: { lift, squash, scale }
export function drawPiece3D(P, world, piece, o = {}) {
  const lift = o.lift || 0; const sq = o.squash || 0;
  const white = piece[0] === 'w'; const kind = piece[1];
  const prof = PROFILES[kind];
  const body = white ? 'url(#pw)' : 'url(#pb)';
  const top = white ? 'url(#pwTop)' : 'url(#pbTop)';
  const line = white ? '#5e4d37' : '#000';
  const rim = white ? 'rgba(90,70,45,0.55)' : 'rgba(255,235,210,0.18)';
  const [x, , z] = world;
  const hy = (y) => lift + y * (1 - sq);
  // A ring at height y with radius r -> screen ellipse.
  const ring = (r, y) => {
    const c = P.project([x, hy(y), z]);
    const a = (P.project([x + r, hy(y), z]).x - P.project([x - r, hy(y), z]).x) / 2 * (1 + sq * 0.8);
    const b = Math.abs(P.project([x, hy(y), z + r]).y - P.project([x, hy(y), z - r]).y) / 2;
    return { cx: c.x, cy: c.y, a, b };
  };
  const rings = prof.pts.map(([r, y]) => ring(r, y));
  // Silhouette: front half of the base, up the right side, across the top, down the left.
  const base = rings[0];
  let d = `M${f(base.cx - base.a)} ${f(base.cy)} A${f(base.a)} ${f(base.b)} 0 0 0 ${f(base.cx + base.a)} ${f(base.cy)}`;
  for (const rg of rings.slice(1)) d += ` L${f(rg.cx + rg.a)} ${f(rg.cy)}`;
  const last = rings[rings.length - 1];
  if (prof.cap) d += ` A${f(last.a)} ${f(last.b)} 0 0 0 ${f(last.cx - last.a)} ${f(last.cy)}`;
  for (const rg of rings.slice(0, -1).reverse()) d += ` L${f(rg.cx - rg.a)} ${f(rg.cy)}`;
  d += ' Z';
  let s = `<path d="${d}" fill="${body}" stroke="${line}" stroke-width="${f(Math.max(1.2, base.a * 0.03))}" stroke-linejoin="round"/>`;
  // Rims where the profile turns outward (base top, collars): the front half of the ring.
  prof.pts.forEach(([r], i) => {
    if (i === 0 || i === prof.pts.length - 1) return;
    const prev = prof.pts[i - 1][0]; const next = prof.pts[i + 1][0];
    if (r >= prev && r > next) { const rg = rings[i]; s += `<path d="M${f(rg.cx - rg.a)} ${f(rg.cy)} A${f(rg.a)} ${f(rg.b)} 0 0 0 ${f(rg.cx + rg.a)} ${f(rg.cy)}" fill="none" stroke="${rim}" stroke-width="${f(Math.max(1, rg.a * 0.05))}"/>`; }
  });
  if (prof.cap) s += `<ellipse cx="${f(last.cx)}" cy="${f(last.cy)}" rx="${f(last.a)}" ry="${f(last.b)}" fill="${top}" stroke="${line}" stroke-width="${f(Math.max(1, last.a * 0.03))}"/>`;
  if (prof.crenels) {
    // Four notches cut into the front of the rook's top.
    for (const ang of [-0.95, -0.32, 0.32, 0.95]) {
      const nx = last.cx + Math.sin(ang) * last.a; const ny = last.cy + Math.cos(ang) * last.b;
      const w = last.a * 0.22; const h = last.a * 0.32;
      s += `<rect x="${f(nx - w / 2)}" y="${f(ny - h * 0.15)}" width="${f(w)}" height="${f(h)}" fill="${white ? '#7a6447' : '#000'}" opacity="0.85"/>`;
    }
    s += `<ellipse cx="${f(last.cx)}" cy="${f(last.cy)}" rx="${f(last.a * 0.62)}" ry="${f(last.b * 0.62)}" fill="${white ? '#a8916c' : '#0a0807'}"/>`;
  }
  const ball = (y, r) => {
    const c = P.project([x, hy(y), z]); const rr = (P.project([x + r, hy(y), z]).x - P.project([x - r, hy(y), z]).x) / 2;
    const id = white ? 'pw' : 'pb';
    return `<circle cx="${f(c.x)}" cy="${f(c.y)}" r="${f(rr)}" fill="url(#${id})" stroke="${line}" stroke-width="${f(Math.max(1, rr * 0.06))}"/>`
      + `<circle cx="${f(c.x - rr * 0.35)}" cy="${f(c.y - rr * 0.4)}" r="${f(rr * 0.22)}" fill="#fff" opacity="${white ? 0.6 : 0.25}"/>`;
  };
  if (prof.coronet) {
    const rg = last; const n = 7;
    const pts = [...Array(n)].map((_, i) => { const a = (i / n) * Math.PI * 2; return { x: rg.cx + Math.sin(a) * rg.a * 0.92, y: rg.cy - Math.cos(a) * rg.b * 0.92 - rg.a * 0.12, back: Math.cos(a) > 0 }; });
    const bump = (p) => `<circle cx="${f(p.x)}" cy="${f(p.y)}" r="${f(rg.a * 0.16)}" fill="${body}" stroke="${line}" stroke-width="1.2"/>`;
    s = pts.filter((p) => p.back).map(bump).join('') + s + pts.filter((p) => !p.back).map(bump).join('');
  }
  if (prof.ball) s += ball(prof.ball[0], prof.ball[1]);
  if (prof.slit) {
    const a = ring(0.15, 0.86); const b2 = ring(0.15, 1.02);
    s += `<path d="M${f(a.cx - a.a * 0.15)} ${f(a.cy)} L${f(b2.cx + b2.a * 0.45)} ${f(b2.cy)}" stroke="${white ? '#6d5a40' : '#000'}" stroke-width="${f(Math.max(1.2, a.a * 0.12))}" stroke-linecap="round"/>`;
  }
  if (prof.cross) {
    const c0 = P.project([x, hy(1.36), z]); const c1 = P.project([x, hy(1.64), z]); const arm = P.project([x, hy(1.53), z]);
    const w = (P.project([x + 0.05, hy(1.5), z]).x - P.project([x - 0.05, hy(1.5), z]).x);
    const aw = w * 3.2;
    const fill = white ? 'url(#pwTop)' : 'url(#pbTop)';
    s += `<rect x="${f(c1.x - w / 2)}" y="${f(c1.y)}" width="${f(w)}" height="${f(c0.y - c1.y)}" rx="${f(w * 0.2)}" fill="${fill}" stroke="${line}" stroke-width="1.2"/>`
      + `<rect x="${f(arm.x - aw / 2)}" y="${f(arm.y - w / 2)}" width="${f(aw)}" height="${f(w)}" rx="${f(w * 0.2)}" fill="${fill}" stroke="${line}" stroke-width="1.2"/>`;
  }
  if (prof.head) {
    // The knight's head: a carved profile standing on the base, shaded like the body.
    const footL = P.project([x - 0.2, hy(0.28), z]); const footR = P.project([x + 0.2, hy(0.28), z]);
    const hTop = P.project([x, hy(1.18), z]);
    const W = footR.x - footL.x; const Hh = footL.y - hTop.y; const ox = footL.x; const oy = hTop.y;
    const dir = white ? 1 : -1; const cx0 = ox + W / 2;
    const X = (u) => f(cx0 + (u - 0.5) * W * 1.25 * dir); const Y = (v) => f(oy + v * Hh);
    const head = `M${X(0.12)} ${Y(1)} C${X(0.1)} ${Y(0.7)} ${X(0.3)} ${Y(0.55)} ${X(0.34)} ${Y(0.42)} C${X(0.2)} ${Y(0.45)} ${X(0.02)} ${Y(0.4)} ${X(0.0)} ${Y(0.3)} C${X(-0.02)} ${Y(0.22)} ${X(0.25)} ${Y(0.1)} ${X(0.4)} ${Y(0.06)} L${X(0.46)} ${Y(-0.04)} L${X(0.56)} ${Y(0.05)} C${X(0.85)} ${Y(0.12)} ${X(1.0)} ${Y(0.45)} ${X(0.9)} ${Y(1)} Z`;
    s += `<path d="${head}" fill="${body}" stroke="${line}" stroke-width="${f(Math.max(1.2, W * 0.03))}" stroke-linejoin="round"/>`
      + `<path d="M${X(0.5)} ${Y(0.08)} C${X(0.78)} ${Y(0.2)} ${X(0.86)} ${Y(0.55)} ${X(0.8)} ${Y(0.95)}" stroke="${white ? '#8c7656' : '#000'}" stroke-width="${f(W * 0.06)}" fill="none" stroke-linecap="round"/>`;
  }
  return s;
}

// Screen point and size for the eyes of a piece.
export function eyeAnchor(P, world, piece, o = {}) {
  const lift = o.lift || 0; const sq = o.squash || 0;
  const y = lift + EYE_AT[piece[1]] * (1 - sq);
  const c = P.project([world[0], y, world[2]]);
  const r = { P: 0.13, R: 0.17, B: 0.12, Q: 0.14, K: 0.14, N: 0.15 }[piece[1]];
  const w = (P.project([world[0] + r, y, world[2]]).x - P.project([world[0] - r, y, world[2]]).x);
  const shift = piece[1] === 'N' ? (piece[0] === 'w' ? -w * 0.25 : w * 0.25) : 0;
  return { x: c.x + shift, y: c.y, size: w };
}
