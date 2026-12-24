// The "table" reel style: the board in 3D perspective on a teahouse table, with
// a camera that drifts, pushes in and shakes, and pieces that act like little
// characters (they bob, blink, watch the action, hop, react and get knocked off).
// Everything is drawn as SVG per frame with our own projection: no 3D engine.
//
// Used by render.mjs when a spec has "style": "table".

import { parseFen, applyUci, START_FEN } from './board.mjs';

const FILES = 'abcdefgh';
const HEIGHT = { K: 1.55, Q: 1.45, R: 1.15, B: 1.3, N: 1.22, P: 1.0 };

// ---------- small maths ----------
const lerp = (a, b, t) => a + (b - a) * t;
const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
const ease = (t) => (t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2);
const easeOutBack = (t) => { const c = 1.7; return 1 + (c + 1) * (t - 1) ** 3 + c * (t - 1) ** 2; };
const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
const cross = (a, b) => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const norm = (a) => { const l = Math.hypot(...a); return [a[0] / l, a[1] / l, a[2] / l]; };
function rng(seed) {
  let s = 0; for (const ch of String(seed)) s = (s * 31 + ch.charCodeAt(0)) >>> 0;
  return () => { s = (s + 0x6d2b79f5) >>> 0; let t = s; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}

// ---------- camera ----------
function makeCamera(cam, W, H) {
  const target = cam.target;
  const pos = [target[0] + Math.sin(cam.yaw) * cam.dist, cam.height, target[2] + Math.cos(cam.yaw) * cam.dist];
  const f = norm(sub(target, pos));
  const r = norm(cross(f, [0, 1, 0]));
  const u = cross(r, f);
  const focal = cam.focal;
  return {
    project([x, y, z]) {
      const d = sub([x, y, z], pos);
      const zc = Math.max(0.1, dot(d, f));
      return { x: W / 2 + (focal * dot(d, r)) / zc, y: H * 0.56 - (focal * dot(d, u)) / zc, depth: zc, scale: focal / zc };
    },
  };
}

export function buildTableTimeline(spec, h) {
  const { C, FONT, esc, W, H, FPS, chrome, captionMarker } = h;
  const flipped = !!spec.flip;
  const lang = spec.lang;
  const t = spec.text;
  const eyesMode = spec.eyes || 'auto';
  const R = rng(spec.id);

  // World coordinates of a square's centre on the board top (y = 0).
  const sq = (s) => {
    const f = FILES.indexOf(s[0]); const r = Number(s[1]);
    return flipped ? [3.5 - f, 0, r - 1 - 3.5] : [f - 3.5, 0, 3.5 - (r - 1)];
  };

  // Each piece keeps a personality: its own bob phase and blink timing.
  const persona = new Map();
  const who = (id) => {
    if (!persona.has(id)) persona.set(id, { phase: R() * Math.PI * 2, blinkEvery: 2.2 + R() * 2.8, blinkAt: R() * 3 });
    return persona.get(id);
  };

  // ---------- state ----------
  let position = parseFen(spec.fen || START_FEN);
  let ids = {}; // square -> stable id, so a piece keeps its personality as it moves
  for (const s of Object.keys(position.squares)) ids[s] = s;
  const cam = { target: [0, 0, 0.6], yaw: 0, dist: 13, height: 12, focal: 1500 };
  const camGoal = { ...cam, target: [...cam.target] };
  let shake = 0;
  let time = 0;
  let flash = null; // { color, t0 }
  const frames = [];
  const effects = []; // { kind, t0, dur, ... }
  let caption = null; let badge = null; let ring = null; let arrowFx = null;
  let highlights = []; let moving = null; let victim = null;
  let look = null; // world point the pieces watch
  const expr = new Map(); // id -> expression
  let countdown = null; let cta = null;

  const setShot = (shot) => Object.assign(camGoal, shot, { target: shot.target ? [...shot.target] : camGoal.target });
  const wide = () => setShot({ target: [0, 0, 0.9], dist: 9.6, height: 7.6 });
  const closeOn = (s, k = 1) => { const p = sq(s); setShot({ target: [p[0] * 0.45 * k, 0, 0.9 + (p[2] - 0.9) * 0.45 * k], dist: 9.6 - 2.4 * k, height: 7.6 - 1.6 * k }); };

  // ---------- drawing ----------
  function drawScene() {
    // Smooth camera, idle drift and shake.
    for (const k of ['dist', 'height', 'yaw']) cam[k] = lerp(cam[k], camGoal[k], 0.07);
    for (let i = 0; i < 3; i++) cam.target[i] = lerp(cam.target[i], camGoal.target[i], 0.07);
    const view = { ...cam, target: [...cam.target], yaw: cam.yaw + 0.05 * Math.sin(time * 0.45) };
    if (shake > 0.001) { view.target[0] += (R() - 0.5) * shake; view.target[2] += (R() - 0.5) * shake; view.height += (R() - 0.5) * shake; shake *= 0.86; }
    const P = makeCamera(view, W, H);
    const poly = (pts, fill, extra = '') => `<polygon points="${pts.map((p) => { const q = P.project(p); return `${q.x.toFixed(1)},${q.y.toFixed(1)}`; }).join(' ')}" fill="${fill}" ${extra}/>`;
    let s = '';

    // Back wall: warm plaster, a band of blue tiles, and a lamp glow.
    s += `<defs><radialGradient id="lamp" cx="50%" cy="22%" r="60%"><stop offset="0" stop-color="#5a3a1c"/><stop offset="0.55" stop-color="#2a1b10"/><stop offset="1" stop-color="#120c08"/></radialGradient>`
      + `<pattern id="girih" width="90" height="90" patternUnits="userSpaceOnUse"><rect width="90" height="90" fill="#16406b"/>`
      + `<polygon points="45,8 54,30 78,30 59,45 66,69 45,56 24,69 31,45 12,30 36,30" fill="#2bb3c0"/><circle cx="45" cy="42" r="7" fill="#f2d48b"/>`
      + `<path d="M0 0 L12 12 M90 0 L78 12 M0 90 L12 78 M90 90 L78 78" stroke="#f2d48b" stroke-width="3"/></pattern>`
      + `<radialGradient id="vig" cx="50%" cy="55%" r="75%"><stop offset="0.6" stop-color="#000" stop-opacity="0"/><stop offset="1" stop-color="#000" stop-opacity="0.55"/></radialGradient>`
      + `<linearGradient id="wood" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#6b4024"/><stop offset="1" stop-color="#3d2312"/></linearGradient></defs>`;
    s += `<rect width="${W}" height="${H}" fill="url(#lamp)"/>`;
    const horizon = P.project([0, -0.35, -9]).y;
    const band = Math.min(horizon - 40, 620);
    s += `<rect x="0" y="${band - 150}" width="${W}" height="150" fill="url(#girih)" opacity="0.85"/>`
      + `<rect x="0" y="${band - 160}" width="${W}" height="10" fill="#c99a4b"/><rect x="0" y="${band}" width="${W}" height="10" fill="#c99a4b"/>`;

    // Table top with planks.
    s += poly([[-11, -0.35, -9], [11, -0.35, -9], [11, -0.35, 11], [-11, -0.35, 11]], 'url(#wood)');
    for (let x = -11; x <= 11; x += 1.6) s += poly([[x, -0.349, -9], [x + 0.03, -0.349, -9], [x + 0.03, -0.349, 11], [x, -0.349, 11]], '#2a170b', 'opacity="0.5"');

    // Board: frame, sides, squares, coordinates.
    const e = 4.45;
    s += poly([[-e, -0.35, e], [e, -0.35, e], [e, 0, e], [-e, 0, e]], '#24150b');
    s += poly([[e, -0.35, -e], [e, -0.35, e], [e, 0, e], [e, 0, -e]], '#2e1b0e');
    s += poly([[-e, -0.35, -e], [-e, -0.35, e], [-e, 0, e], [-e, 0, -e]], '#2e1b0e');
    s += poly([[-e, 0, -e], [e, 0, -e], [e, 0, e], [-e, 0, e]], '#3b2413');
    for (let f = 0; f < 8; f++) for (let r = 1; r <= 8; r++) {
      const c = sq(FILES[f] + r);
      const light = (f + r) % 2 === 1;
      s += poly([[c[0] - 0.5, 0.001, c[2] - 0.5], [c[0] + 0.5, 0.001, c[2] - 0.5], [c[0] + 0.5, 0.001, c[2] + 0.5], [c[0] - 0.5, 0.001, c[2] + 0.5]], light ? C.light : C.dark);
    }
    for (let f = 0; f < 8; f++) {
      const c = sq(FILES[f] + (flipped ? 8 : 1)); const q = P.project([c[0], 0.002, c[2] + 0.72]);
      s += `<text x="${q.x}" y="${q.y + q.scale * 0.08}" font-family="${FONT}" font-size="${(q.scale * 0.28).toFixed(1)}" font-weight="800" fill="#e8d7b0" text-anchor="middle">${FILES[f].toUpperCase()}</text>`;
    }
    for (const hl of highlights) {
      const c = sq(hl.square);
      s += poly([[c[0] - 0.5, 0.003, c[2] - 0.5], [c[0] + 0.5, 0.003, c[2] - 0.5], [c[0] + 0.5, 0.003, c[2] + 0.5], [c[0] - 0.5, 0.003, c[2] + 0.5]], hl.color);
    }
    // Arrow drawn on the board, growing from the piece to its square.
    if (arrowFx) {
      const k = ease(clamp((time - arrowFx.t0) / 0.45, 0, 1));
      const a = sq(arrowFx.from); const b = sq(arrowFx.to);
      const end = [lerp(a[0], b[0], k), 0, lerp(a[2], b[2], k)];
      const dx = end[0] - a[0]; const dz = end[2] - a[2]; const L = Math.hypot(dx, dz) || 1; const ux = dx / L; const uz = dz / L;
      const w = 0.14; const hw = 0.32; const hl = Math.min(0.45, L * 0.5); const bx = end[0] - ux * hl; const bz = end[2] - uz * hl;
      s += poly([[a[0] - uz * w, 0.01, a[2] + ux * w], [bx - uz * w, 0.01, bz + ux * w], [bx - uz * hw, 0.01, bz + ux * hw], [end[0], 0.01, end[2]], [bx + uz * hw, 0.01, bz - ux * hw], [bx + uz * w, 0.01, bz - ux * w], [a[0] + uz * w, 0.01, a[2] - ux * w]], arrowFx.color, 'opacity="0.9"');
    }
    // Ring on the board that pulses.
    if (ring) {
      const c = sq(ring.square); const pulse = 0.62 + 0.06 * Math.sin((time - ring.t0) * 7);
      const pts = []; for (let i = 0; i < 28; i++) { const a = (i / 28) * Math.PI * 2; pts.push([c[0] + Math.cos(a) * pulse, 0.012, c[2] + Math.sin(a) * pulse]); }
      s += `<polygon points="${pts.map((p) => { const q = P.project(p); return `${q.x.toFixed(1)},${q.y.toFixed(1)}`; }).join(' ')}" fill="none" stroke="${ring.color}" stroke-width="10" stroke-linejoin="round"/>`;
    }

    // Pieces, far to near.
    const sprites = [];
    for (const [square, piece] of Object.entries(position.squares)) {
      if (moving && square === moving.to) continue;
      sprites.push({ piece, id: ids[square], world: sq(square), hop: 0, squash: 0, spin: 0, alpha: 1 });
    }
    if (moving?.captured) sprites.push({ piece: moving.captured.piece, id: moving.captured.id, world: sq(moving.to), hop: 0, squash: 0, alpha: 1 });
    if (moving) {
      const k = clamp((time - moving.t0) / moving.dur, 0, 1); const e2 = ease(k);
      const a = sq(moving.from); const b = sq(moving.to);
      const dist = Math.hypot(b[0] - a[0], b[2] - a[2]);
      sprites.push({ piece: moving.piece, id: moving.id, world: [lerp(a[0], b[0], e2), 0, lerp(a[2], b[2], e2)], hop: Math.sin(Math.PI * k) * (0.35 + dist * 0.12), squash: k > 0.85 ? Math.sin(((k - 0.85) / 0.15) * Math.PI) * 0.18 : 0, alpha: 1 });
      if (moving.rook) {
        const ra = sq(moving.rook.from); const rb = sq(moving.rook.to);
        sprites.push({ piece: moving.rook.piece, id: moving.rook.id, world: [lerp(ra[0], rb[0], e2), 0, lerp(ra[2], rb[2], e2)], hop: Math.sin(Math.PI * k) * 0.3, squash: 0, alpha: 1 });
      }
    }
    if (victim) {
      const k = clamp((time - victim.t0) / 0.7, 0, 1);
      const w = sq(victim.square);
      const away = flipped ? 1 : -1;
      sprites.push({ piece: victim.piece, id: victim.id, world: [w[0] + k * 1.6 * (victim.dir || 1), 0, w[2] + k * 1.2 * away], hop: Math.sin(Math.PI * Math.min(1, k * 1.1)) * 1.6, spin: k * 540, alpha: 1 - k, squash: 0, ko: true });
    }
    const lookAt = look ? P.project(look) : null;
    sprites.map((sp) => ({ ...sp, base: P.project(sp.world) })).sort((a, b) => b.base.depth - a.base.depth).forEach((sp) => {
      const per = who(sp.id);
      const bob = sp.ko ? 0 : 0.03 * Math.sin(time * 2.4 + per.phase);
      const top = P.project([sp.world[0], (HEIGHT[sp.piece[1]] + bob) * (1 - sp.squash) + sp.hop, sp.world[2]]);
      const ground = P.project([sp.world[0], sp.hop, sp.world[2]]);
      const hgt = ground.y - top.y; const box = hgt * 1.08; const wid = box * (1 + sp.squash * 0.9);
      const sh = P.project(sp.world);
      s += `<ellipse cx="${sh.x.toFixed(1)}" cy="${sh.y.toFixed(1)}" rx="${(sh.scale * 0.34 / (1 + sp.hop)).toFixed(1)}" ry="${(sh.scale * 0.13 / (1 + sp.hop)).toFixed(1)}" fill="#000" opacity="${(0.4 * sp.alpha).toFixed(2)}"/>`;
      const x = ground.x - wid / 2; const y = ground.y - box;
      const rot = sp.spin ? ` rotate(${sp.spin.toFixed(0)} ${ground.x.toFixed(1)} ${(ground.y - box / 2).toFixed(1)})` : '';
      s += `<g opacity="${sp.alpha.toFixed(2)}" transform="${rot}"><use href="#${sp.piece}" x="${x.toFixed(1)}" y="${y.toFixed(1)}" width="${wid.toFixed(1)}" height="${box.toFixed(1)}"/>`;
      const showEyes = eyesMode === 'all' || (eyesMode === 'auto' && (Object.keys(position.squares).length <= 20 || sp.piece[1] === 'K' || sp.id === moving?.id || sp.ko || expr.has(sp.id))) || (eyesMode === 'kings' && sp.piece[1] === 'K');
      if (showEyes && eyesMode !== 'none') {
        const blink = ((time + per.blinkAt) % per.blinkEvery) < 0.12;
        s += eyes(ground.x, y + box * ({ K: 0.43, Q: 0.43, R: 0.46, B: 0.43, N: 0.37, P: 0.44 }[sp.piece[1]]), box, sp.ko ? 'ko' : expr.get(sp.id) || 'normal', blink, lookAt);
      }
      s += '</g>';
    });

    // Props: a teapot and a cup of tea with steam, so the scene keeps moving.
    const prop = (world, draw) => { const q = P.project(world); s += `<g transform="translate(${q.x.toFixed(1)} ${q.y.toFixed(1)}) scale(${(q.scale / 140).toFixed(3)})">${draw}</g>`; };
    const steam = (ox) => [0, 1, 2].map((i) => { const ph = time * 1.6 + i * 2.1; const y0 = -120 - ((time * 40 + i * 35) % 105); return `<path d="M${ox + i * 14 - 14} ${y0 + 60} q ${12 * Math.sin(ph)} -20 0 -40 q ${-12 * Math.sin(ph)} -20 0 -40" stroke="#f5ead2" stroke-width="5" fill="none" opacity="${(0.35 - ((time * 40 + i * 35) % 105) / 400).toFixed(2)}" stroke-linecap="round"/>`; }).join('');
    const sideX = 1;
    prop([2.7 * sideX, -0.35, 5.7],
      `<ellipse cx="0" cy="0" rx="78" ry="16" fill="#000" opacity="0.35"/><path d="M-62 -6 Q-70 -80 0 -88 Q70 -80 62 -6 Z" fill="#f1ede2" stroke="#1c1c1c" stroke-width="5"/>`
      + `<path d="M-48 -30 Q0 -12 48 -30" stroke="#1f6fb2" stroke-width="10" fill="none"/><circle cx="0" cy="-60" r="8" fill="#1f6fb2"/>`
      + `<path d="M58 -50 Q100 -70 104 -96" stroke="#f1ede2" stroke-width="14" fill="none" stroke-linecap="round"/><path d="M-60 -58 Q-98 -50 -84 -18" stroke="#1c1c1c" stroke-width="9" fill="none"/>`
      + `<ellipse cx="0" cy="-90" rx="30" ry="9" fill="#e4dccb" stroke="#1c1c1c" stroke-width="4"/><circle cx="0" cy="-102" r="9" fill="#1f6fb2"/>`);
    prop([-2.8 * sideX, -0.35, 5.9],
      `<ellipse cx="0" cy="0" rx="58" ry="13" fill="#000" opacity="0.35"/><path d="M-46 -60 L46 -60 Q40 -6 0 -2 Q-40 -6 -46 -60 Z" fill="#f1ede2" stroke="#1c1c1c" stroke-width="5"/>`
      + `<path d="M-40 -40 Q0 -28 40 -40" stroke="#1f6fb2" stroke-width="8" fill="none"/><ellipse cx="0" cy="-60" rx="46" ry="10" fill="#a86a2c" stroke="#1c1c1c" stroke-width="4"/>${steam(0)}`);

    // Particles and sparkles.
    for (const fx of effects) {
      const k = (time - fx.t0) / fx.dur; if (k < 0 || k > 1) continue;
      const c = P.project([...sq(fx.square).slice(0, 1), 0.5, sq(fx.square)[2]]);
      const r0 = c.scale * (0.3 + k * 1.1);
      for (let i = 0; i < fx.n; i++) {
        const a = (i / fx.n) * Math.PI * 2 + fx.seed;
        const px = c.x + Math.cos(a) * r0; const py = c.y + Math.sin(a) * r0 * 0.7 - k * 30;
        s += fx.kind === 'poof'
          ? `<circle cx="${px.toFixed(1)}" cy="${py.toFixed(1)}" r="${(c.scale * 0.12 * (1 - k * 0.6)).toFixed(1)}" fill="#f5ead2" opacity="${(0.9 * (1 - k)).toFixed(2)}"/>`
          : star(px, py, c.scale * 0.16 * Math.sin(Math.PI * k), fx.color, 1 - k * 0.5);
      }
    }
    // Badge above the piece that just moved, popping in.
    if (badge) {
      const k = clamp((time - badge.t0) / 0.35, 0, 1); const sc = easeOutBack(k);
      const c = sq(badge.square); const q = P.project([c[0] + 0.35, (HEIGHT[badge.piece?.[1]] || 1.1) + 0.25, c[2]]);
      const r = q.scale * 0.32 * sc;
      s += `<g><circle cx="${q.x}" cy="${q.y}" r="${r}" fill="${badge.color}" stroke="#fff" stroke-width="${(r * 0.14).toFixed(1)}"/><text x="${q.x}" y="${q.y + r * 0.38}" font-family="${FONT}" font-size="${(r * 1.05).toFixed(1)}" font-weight="900" fill="#fff" text-anchor="middle">${esc(badge.text)}</text></g>`;
    }
    s += `<rect width="${W}" height="${H}" fill="url(#vig)"/>`;
    if (flash) { const k = (time - flash.t0) / 0.5; if (k < 1) s += `<rect width="${W}" height="${H}" fill="${flash.color}" opacity="${(0.42 * (1 - k)).toFixed(2)}"/>`; }
    if (countdown) {
      const k = clamp((time - countdown.t0) / 0.3, 0, 1); const sc = easeOutBack(k);
      s += `<g transform="translate(${W / 2} 1640) scale(${sc.toFixed(3)})"><circle r="78" fill="#0d1712" opacity="0.8" stroke="${C.word}" stroke-width="10"/><text y="30" font-family="${FONT}" font-size="90" font-weight="900" fill="#fff" text-anchor="middle">${countdown.n}</text></g>`;
    }
    s += chrome(t.label || { uz: 'Kun xatosi', ru: 'Ошибка дня', en: 'Blunder of the day' }[lang]);
    if (caption) s += captionMarker(caption.text, caption.hl);
    if (cta) {
      const k = clamp((time - cta.t0) / 0.5, 0, 1);
      s += `<g opacity="${k.toFixed(2)}"><rect width="${W}" height="${H}" fill="#0d1712" opacity="0.82"/>`
        + `<g transform="translate(${W / 2 - 150} 520) scale(9.4)"><g fill="${C.accent}"><rect x="5" y="5" width="22" height="22" rx="2.6"/><rect x="5" y="5" width="22" height="22" rx="2.6" transform="rotate(45 16 16)"/></g></g>`
        + h.textBlock(cta.text, { y: 1020, size: 66 }) + h.textBlock(cta.sub, { y: 1300, size: 44, weight: 600, fill: C.muted })
        + `<rect x="${W / 2 - 280}" y="1420" width="560" height="120" rx="60" fill="${C.accent}"/><text x="${W / 2}" y="1500" font-family="${FONT}" font-size="58" font-weight="900" fill="${C.accentInk}" text-anchor="middle">shohmot.app</text></g>`;
    }
    return s;
  }

  function eyes(cx, cy, box, mood, blink, lookAt) {
    const rx = box * 0.085; const ry = box * 0.11; const gap = box * 0.095;
    let px = 0; let py = 0;
    if (lookAt) { const dx = lookAt.x - cx; const dy = lookAt.y - cy; const L = Math.hypot(dx, dy) || 1; px = (dx / L) * rx * 0.4; py = (dy / L) * ry * 0.3; }
    const one = (ex, side) => {
      if (mood === 'ko') return `<path d="M${ex - rx} ${cy - ry * 0.6} L${ex + rx} ${cy + ry * 0.6} M${ex + rx} ${cy - ry * 0.6} L${ex - rx} ${cy + ry * 0.6}" stroke="#111" stroke-width="${box * 0.03}" stroke-linecap="round"/>`;
      if (mood === 'happy') return `<path d="M${ex - rx} ${cy + ry * 0.2} Q${ex} ${cy - ry * 0.9} ${ex + rx} ${cy + ry * 0.2}" stroke="#111" stroke-width="${box * 0.03}" fill="none" stroke-linecap="round"/>`;
      if (blink) return `<path d="M${ex - rx} ${cy} L${ex + rx} ${cy}" stroke="#111" stroke-width="${box * 0.028}" stroke-linecap="round"/>`;
      const big = mood === 'shocked' ? 1.25 : 1; const pr = mood === 'shocked' ? 0.32 : 0.55;
      let out = `<ellipse cx="${ex}" cy="${cy}" rx="${rx * big}" ry="${ry * big}" fill="#fff" stroke="#111" stroke-width="${box * 0.022}"/>`
        + `<circle cx="${ex + px}" cy="${cy + py}" r="${rx * pr}" fill="#111"/><circle cx="${ex + px + rx * 0.2}" cy="${cy + py - ry * 0.2}" r="${rx * 0.16}" fill="#fff"/>`;
      if (mood === 'worried') out += `<path d="M${ex - rx * 1.1 * side} ${cy - ry * 1.15} L${ex + rx * 0.9 * side} ${cy - ry * 1.55}" stroke="#111" stroke-width="${box * 0.026}" stroke-linecap="round"/>`;
      if (mood === 'smug') out += `<rect x="${ex - rx * 1.1}" y="${cy - ry * 1.15}" width="${rx * 2.2}" height="${ry * 0.95}" fill="#111" opacity="0.85"/>`;
      return out;
    };
    return one(cx - gap, -1) + one(cx + gap, 1);
  }
  const star = (x, y, r, color, a) => `<path d="M${x} ${y - r} L${x + r * 0.25} ${y - r * 0.25} L${x + r} ${y} L${x + r * 0.25} ${y + r * 0.25} L${x} ${y + r} L${x - r * 0.25} ${y + r * 0.25} L${x - r} ${y} L${x - r * 0.25} ${y - r * 0.25} Z" fill="${color}" opacity="${a.toFixed(2)}"/>`;

  // ---------- timeline helpers ----------
  const tick = (sound = null) => { frames.push({ n: 1, sound, body: drawScene() }); time += 1 / FPS; };
  const wait = (sec) => { for (let i = 0, n = Math.round(sec * FPS); i < n; i++) tick(); };
  // With a voiceover, each caption is spoken: a new line waits for the last to finish.
  let capStart = 0; let capDur = 0;
  const finish = () => { if (capDur) { const left = capStart + capDur + 0.15 - time; if (left > 0) wait(left); } capDur = 0; };
  const speak = (text) => { const v = h.voice?.get(text); if (!v) return; finish(); frames.push({ n: 0, sound: { voice: text }, body: '' }); capStart = time; capDur = v.duration; };
  const say = (text, hl = C.word) => { speak(text); caption = { text, hl }; };
  function play(uci, { hl = C.last, punish = false } = {}) {
    const r = applyUci(position, uci);
    const id = ids[r.from];
    const capId = r.captured ? (ids[r.to] || (r.to[0] + r.from[1])) : null;
    look = sq(r.to);
    moving = { from: r.from, to: r.to, piece: r.piece, id, t0: time, dur: 0.42, captured: r.captured && position.squares[r.to] ? { piece: r.captured, id: capId } : null, rook: r.rookMove ? { from: r.rookMove.from, to: r.rookMove.to, piece: r.piece[0] + 'R', id: ids[r.rookMove.from] } : null };
    // The moved piece lands on the new position; the captured piece is knocked off.
    position = { squares: { ...r.position.squares }, turn: r.position.turn };
    highlights = [{ square: r.from, color: hl }, { square: r.to, color: hl }];
    const n = Math.round(0.42 * FPS);
    for (let i = 0; i < n; i++) {
      const landing = i === n - 1;
      if (landing && r.captured) { moving.captured = null; victim = { piece: r.captured, square: r.to, id: capId, t0: time, dir: R() > 0.5 ? 1 : -1 }; effects.push({ kind: 'poof', square: r.to, t0: time, dur: 0.55, n: 9, seed: R() * 6 }); if (punish) shake = 0.5; }
      tick(landing ? (r.rookMove ? 'castle' : uci.length === 5 ? 'promote' : r.captured ? 'capture' : 'move') : null);
    }
    moving = null;
    // Re-key ids to the new squares.
    const next = {};
    for (const s of Object.keys(position.squares)) next[s] = ids[s];
    next[r.to] = id; delete next[r.from];
    if (r.rookMove) { next[r.rookMove.to] = ids[r.rookMove.from]; delete next[r.rookMove.from]; }
    ids = next;
    return { ...r, id };
  }
  const clearFx = () => { badge = null; ring = null; arrowFx = null; victim = null; expr.clear(); };

  // ---------- the reel ----------
  const moves = spec.moves || [];
  const showFrom = Math.max(0, moves.length - (spec.replayLast ?? 6));
  for (const m of moves.slice(0, showFrom)) { const r = applyUci(position, m); const next = { ...ids }; next[r.to] = ids[r.from]; delete next[r.from]; if (r.rookMove) { next[r.rookMove.to] = ids[r.rookMove.from]; delete next[r.rookMove.from]; } ids = next; position = r.position; }

  // 1. Establishing shot: the camera settles over the table while the hook plays.
  wide();
  say(t.hook);
  wait(1.4);
  // 2. The last moves, the camera leaning toward each one.
  for (const m of moves.slice(showFrom)) { const r = applyUci(position, m); closeOn(r.to, 0.25); play(m); victim = null; wait(0.22); }
  const keyPos = position; const keyIds = { ...ids };
  const keyMarks = [...highlights];
  // 3. The question: push in, every piece looks around, countdown.
  setShot({ target: [0, 0, 0.6], dist: 8.6, height: 7.0 });
  say(t.question);
  look = null;
  for (const n of [3, 2, 1]) { countdown = { n, t0: time }; wait(1); }
  countdown = null;
  // 4. The blunder and what it costs.
  finish();
  if (spec.wrong) {
    const w = play(spec.wrong.move, { hl: C.bad });
    say(t.wrong, C.red);
    badge = { square: w.to, text: '??', color: C.red, piece: w.piece, t0: time };
    expr.set(w.id, 'smug');
    wait(0.9);
    for (const m of spec.wrong.line || []) {
      const r = applyUci(position, m);
      closeOn(r.to, 0.9);
      badge = null;
      const p = play(m, { hl: C.bad, punish: true });
      flash = { color: '#ff2a1a', t0: time }; shake = Math.max(shake, 0.6);
      expr.set(p.id, 'smug');
      const king = Object.entries(position.squares).find(([, pc]) => pc === (p.piece[0] === 'w' ? 'bK' : 'wK'));
      if (king) expr.set(ids[king[0]], 'shocked');
      wait(0.7);
    }
    wait(0.8);
    // Rewind to the question.
    clearFx();
    flash = { color: '#ffffff', t0: time };
    position = keyPos; ids = { ...keyIds }; highlights = keyMarks;
  }
  // 5. The right move: the arrow grows, the piece hops, sparkles.
  closeOn(spec.right.move.slice(2, 4), 0.7);
  say(t.right, C.accent);
  arrowFx = { from: spec.right.move.slice(0, 2), to: spec.right.move.slice(2, 4), color: C.accent, t0: time };
  wait(1.1);
  arrowFx = null;
  const good = play(spec.right.move, { hl: C.good });
  badge = { square: good.to, text: spec.right.badge || '!', color: '#1f9e95', piece: good.piece, t0: time };
  ring = { square: good.to, color: C.word, t0: time };
  expr.set(good.id, 'happy');
  effects.push({ kind: 'sparkle', square: good.to, t0: time, dur: 0.9, n: 7, seed: 0.4, color: '#ffe27a' });
  wait(1.0);
  for (const m of spec.right.line || []) {
    const r = applyUci(position, m);
    badge = null; ring = null;
    closeOn(r.to, 0.6);
    const p = play(m, { hl: C.good });
    expr.set(p.id, 'happy');
    wait(0.45);
  }
  wait(0.8);
  finish();
  // 6. Pull back and show where to get it.
  setShot({ dist: 13, height: 12 });
  cta = {
    t0: time,
    text: t.cta || { uz: 'Har bir xatoingizni Shohmot topadi va mashq qildiradi.', ru: 'Shohmot найдёт каждую вашу ошибку и даст её отработать.', en: 'Shohmot finds every mistake you make and drills it.' }[lang],
    sub: t.ctaSub || { uz: 'Bepul. Chess.com va Lichess uchun.', ru: 'Бесплатно. Для Chess.com и Lichess.', en: 'Free. For Chess.com and Lichess.' }[lang],
  };
  caption = null;
  frames.push({ n: 0, sound: 'end', body: '' });
  speak(cta.text);
  wait(Math.max(2.6, capDur + 0.6));
  return frames;
}
