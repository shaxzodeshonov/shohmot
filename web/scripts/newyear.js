// The New Year look (1 December to 14 January): falling snow, the countdown
// to midnight and the switch that turns it all off. Base.astro's inline script
// decides before the first paint and sets <html data-season="newyear">.
import { tr } from './tr.mjs';

const KEY = 'shohmot-season';
const root = document.documentElement;
const calm = matchMedia('(prefers-reduced-motion: reduce)');
const inSeason = (d) => d.getMonth() === 11 || (d.getMonth() === 0 && d.getDate() < 15);
const isOn = () => root.dataset.season === 'newyear';

// ---------- snow ----------
// A quiet canvas behind the page: few flakes, 30 frames a second, and nothing
// at all while the tab is hidden, so Stockfish keeps its processor.
let canvas = null;
let frame = 0;
let flakes = [];

function size() {
  if (!canvas) return;
  canvas.width = innerWidth;
  canvas.height = innerHeight;
  // Fewer on the boards' pages, where people are thinking.
  const room = document.body.classList.contains('rv-page') ? 45000 : 21000;
  const n = Math.min(70, Math.round((innerWidth * innerHeight) / room));
  flakes = Array.from({ length: n }, () => {
    const near = Math.random();
    return { x: Math.random() * innerWidth, y: Math.random() * innerHeight, r: 2 + near * 4, v: 14 + near * 34, sway: 6 + Math.random() * 16, p: Math.random() * 6.28, o: 0.35 + near * 0.55 };
  });
}

// One soft flake, drawn once and stamped everywhere: a crisp dot next to a
// word would read as a stray full stop.
let flake = null;
function sprite(color) {
  if (flake && flake.color === color) return flake.image;
  const image = document.createElement('canvas');
  image.width = image.height = 32;
  const g = image.getContext('2d');
  const fade = g.createRadialGradient(16, 16, 0, 16, 16, 16);
  fade.addColorStop(0, `rgb(${color} / 1)`);
  fade.addColorStop(0.35, `rgb(${color} / .7)`);
  fade.addColorStop(1, `rgb(${color} / 0)`);
  g.fillStyle = fade;
  g.fillRect(0, 0, 32, 32);
  flake = { color, image };
  return image;
}

let last = 0;
function fall(now) {
  frame = requestAnimationFrame(fall);
  const dt = now - last;
  if (dt < 32) return;
  last = now;
  const s = Math.min(dt, 100) / 1000;
  const g = canvas.getContext('2d');
  g.clearRect(0, 0, canvas.width, canvas.height);
  const image = sprite(root.dataset.theme === 'light' ? '130 170 188' : '255 255 255');
  for (const f of flakes) {
    f.y += f.v * s;
    f.p += s * 0.8;
    if (f.y > canvas.height + 8) { f.y = -8; f.x = Math.random() * canvas.width; }
    g.globalAlpha = f.o;
    g.drawImage(image, f.x + Math.sin(f.p) * f.sway - f.r, f.y - f.r, f.r * 2, f.r * 2);
  }
}

// Not on the app's own screens on a phone: they stay plain.
const inApp = matchMedia('(max-width: 56.25em)');
const plain = () => root.dataset.auth === 'in' && inApp.matches;
inApp.addEventListener('change', () => snow());

function snow() {
  const want = isOn() && !plain() && !calm.matches && !document.hidden;
  if (want && !canvas) {
    canvas = document.createElement('canvas');
    canvas.className = 'ny-snow';
    canvas.setAttribute('aria-hidden', 'true');
    document.body.prepend(canvas);
    size();
  }
  if (want && !frame) { last = performance.now(); frame = requestAnimationFrame(fall); }
  if (!want && frame) { cancelAnimationFrame(frame); frame = 0; }
  if (canvas && (!isOn() || plain() || calm.matches)) { canvas.remove(); canvas = null; }
}

// ---------- the countdown ----------
export function untilNewYear(now) {
  const year = now.getFullYear() + 1;
  let s = Math.max(0, Math.ceil((new Date(year, 0, 1) - now) / 1000));
  const d = Math.floor(s / 86400); s -= d * 86400;
  const h = Math.floor(s / 3600); s -= h * 3600;
  return { year, d, h, m: Math.floor(s / 60), s: s % 60 };
}

let ticking = 0;
function tick() {
  clearTimeout(ticking);
  const clocks = document.querySelectorAll('[data-ny-clock]');
  if (!clocks.length || !isOn() || document.hidden) return;
  const now = new Date();
  const greeting = now.getMonth() === 0;
  const left = untilNewYear(now);
  const say = greeting ? tr('Happy New Year {y}!', { y: now.getFullYear() }) : tr('{y} is coming', { y: left.year });
  for (const c of clocks) {
    c.hidden = false;
    const h = c.querySelector('[data-ny-say]');
    if (h.textContent !== say) h.textContent = say;
    c.querySelector('[data-ny-time]').hidden = greeting;
    for (const b of c.querySelectorAll('[data-u]')) b.textContent = b.dataset.u === 'd' ? left.d : String(left[b.dataset.u]).padStart(2, '0');
  }
  if (!greeting) ticking = setTimeout(tick, 1000 - (Date.now() % 1000) + 5);
}

// ---------- on and off ----------
function apply() {
  let off = false;
  try { off = localStorage.getItem(KEY) === 'off'; } catch { /* blocked storage: on */ }
  const season = inSeason(new Date());
  if (season && !off) root.dataset.season = 'newyear'; else delete root.dataset.season;
  for (const el of document.querySelectorAll('[data-season-only]')) el.hidden = !season;
  for (const el of document.querySelectorAll('[data-season-toggle]')) el.checked = isOn();
  snow();
  tick();
}

document.addEventListener('change', (e) => {
  if (!(e.target instanceof HTMLInputElement) || !e.target.matches('[data-season-toggle]')) return;
  try { if (e.target.checked) localStorage.removeItem(KEY); else localStorage.setItem(KEY, 'off'); } catch { /* blocked storage */ }
  apply();
  document.dispatchEvent(new Event('shohmot:season')); // theme.js: the browser's bar follows
});
document.addEventListener('visibilitychange', () => { snow(); tick(); });
addEventListener('storage', (e) => { if (e.key === KEY) apply(); });
addEventListener('resize', size);
calm.addEventListener('change', snow);
apply();
