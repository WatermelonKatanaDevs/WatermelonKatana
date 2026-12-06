/* Vibecoded christmas lights for the christmas season.
 *   <script type="module">
 *     import { ChristmasLights } from './christmas-lights.min-classic.js';
 *     const lights = ChristmasLights.create();
 *   </script>
 *
 */

const TAU = Math.PI * 2;
const COLORS = ['#ff3b3b', '#2ecc71', '#ffd23f', '#3b8bff', '#ff8c1a'];
const WIRE = '#12361c';
const BULB = 14;      // bulb width (px)
const SPACING = 46;   // px between bulbs
const SWAG = 260;     // px width of each drooping swag
const SAG = 34;       // px each swag droops
const STRIP = 230;    // height of the lights strip at the top of the screen (px)
const STEADY = 0.85;  // constant brightness of every bulb (0..1)
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));


const sprites = new Map();
function glow(color) {
  let s = sprites.get(color);
  if (s) return s;
  s = document.createElement('canvas');
  s.width = s.height = 96;
  const c = s.getContext('2d');
  c.fillStyle = color;
  c.fillRect(0, 0, 96, 96);
  c.globalCompositeOperation = 'destination-in';
  const g = c.createRadialGradient(48, 48, 0, 48, 48, 48);
  g.addColorStop(0, 'rgba(0,0,0,1)');
  g.addColorStop(0.25, 'rgba(0,0,0,0.55)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  c.fillStyle = g;
  c.fillRect(0, 0, 96, 96);
  sprites.set(color, s);
  return s;
}


function layout(w) {
  const swags = [], bulbs = [];
  const x0 = -10, x1 = w + 10, y = 8;
  const n = Math.max(1, Math.round((x1 - x0) / SWAG));
  for (let k = 0; k < n; k++) {
    const a = x0 + ((x1 - x0) * k) / n;
    const b = x0 + ((x1 - x0) * (k + 1)) / n;
    const cx = (a + b) / 2, cy = y + SAG * 2; // control point = 2x the visible droop
    swags.push({ a, b, cx, cy, y });
    const count = Math.max(2, Math.floor((b - a + SAG) / SPACING));
    for (let j = 0; j < count; j++) {
      const t = (j + 0.5) / count, u = 1 - t;
      bulbs.push({
        x: u * u * a + 2 * u * t * cx + t * t * b,
        y: u * u * y + 2 * u * t * cy + t * t * y,
        color: COLORS[bulbs.length % COLORS.length],
        pulse: 0,
        cx: 0, cy: 0,
      });
    }
  }
  return { swags, bulbs };
}

class Lights {
  constructor() {
    this.running = false;
    this.active = false;   // true only while a pop animation is playing
    this.last = 0;
    this.particles = [];

    this.canvas = document.createElement('canvas');
    this.canvas.setAttribute('aria-hidden', 'true');
    Object.assign(this.canvas.style, {
      position: 'fixed', top: '0', left: '0',
      pointerEvents: 'none', zIndex: '9999',
    });
    this.ctx = this.canvas.getContext('2d');
    document.body.appendChild(this.canvas);

    this._loop = this._loop.bind(this);
    this._onResize = () => {
      clearTimeout(this._rt);
      // only rebuild when the width changes (phones fire resize while scrolling as the browser bar hides)
      this._rt = setTimeout(() => { if (document.documentElement.clientWidth !== this.w) this._rebuild(); }, 120);
    };
    this._onVis = () => {
      if (!document.hidden) return;
      cancelAnimationFrame(this.raf);
      this.active = false;
      this.particles.length = 0;
      this.bulbs.forEach((b) => { b.pulse = 0; });
      this._render(0);
    };
    this._onPointer = (e) => this._pointer(e);

    window.addEventListener('resize', this._onResize);
    document.addEventListener('visibilitychange', this._onVis);
    window.addEventListener('pointerdown', this._onPointer, { passive: true });

    this._rebuild();
    this.start();
  }

  get reduced() {
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  }

  _rebuild() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = document.documentElement.clientWidth;
    this.h = STRIP;
    this.canvas.style.width = this.w + 'px';
    this.canvas.style.height = this.h + 'px';
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    Object.assign(this, layout(this.w));
    this._render(0);
  }

  start() {
    this.running = true;
    this.canvas.style.display = '';
    this._render(0);
    return this;
  }
  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.active = false;
    this.canvas.style.display = 'none';
    return this;
  }
  toggle() { return this.running ? this.stop() : this.start(); }
  burst() { this.bulbs.forEach((b, i) => setTimeout(() => this._pop(b, false), i * 18)); return this; }
  destroy() {
    this.stop();
    clearTimeout(this._rt);
    window.removeEventListener('resize', this._onResize);
    document.removeEventListener('visibilitychange', this._onVis);
    window.removeEventListener('pointerdown', this._onPointer);
    this.canvas.remove();
  }

  _pointer(e) {
    if (!this.running) return;
    // convert the click to canvas coordinates
    const r = this.canvas.getBoundingClientRect();
    const px = e.clientX - r.left, py = e.clientY - r.top;
    let best = null, bestD = 30;
    for (const b of this.bulbs) {
      const d = Math.hypot(b.cx - px, b.cy - py);
      if (d < bestD) { best = b; bestD = d; }
    }
    if (best) this._pop(best, true);
  }

  /* A pop is the only thing that animates; the loop stops again when it finishes */
  _pop(b, big) {
    if (!this.running || this.reduced || document.hidden) return;
    b.pulse = 1;
    for (let i = 0; i < (big ? 14 : 4); i++) {
      const a = Math.random() * TAU, s = 40 + Math.random() * 120;
      this.particles.push({ x: b.cx, y: b.cy, vx: Math.cos(a) * s, vy: Math.sin(a) * s - 30, life: 1, color: b.color });
    }
    if (this.particles.length > 300) this.particles.splice(0, this.particles.length - 300);
    if (!this.active) {
      this.active = true;
      this.last = performance.now();
      this.raf = requestAnimationFrame(this._loop);
    }
  }

  _loop(now) {
    if (!this.active) return;
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this._render(dt);
    if (this.particles.length || this.bulbs.some((b) => b.pulse > 0)) {
      this.raf = requestAnimationFrame(this._loop);
    } else {
      this.active = false;
    }
  }

  _render(dt) {
    const { ctx, w, h } = this;
    ctx.clearRect(0, 0, w, h);

    // wire
    ctx.lineCap = 'round';
    ctx.strokeStyle = WIRE;
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    for (const s of this.swags) {
      ctx.moveTo(s.a, s.y);
      ctx.quadraticCurveTo(s.cx, s.cy, s.b, s.y);
    }
    ctx.stroke();

    const socket = BULB * 0.55, body = BULB * 1.5;
    const lit = [];

    for (const b of this.bulbs) {
      b.pulse = Math.max(0, b.pulse - dt * 1.6);
      const level = clamp(STEADY + b.pulse); // steady glow; only a pop brightens it briefly
      b.cx = b.x;
      b.cy = b.y + socket + body / 2;

      ctx.save();
      ctx.translate(b.x, b.y);
      ctx.fillStyle = '#1d2b22';
      ctx.fillRect(-BULB * 0.2, -1, BULB * 0.4, socket + 1);
      ctx.globalAlpha = 0.28 + 0.72 * level;
      ctx.fillStyle = b.color;
      ctx.beginPath();
      ctx.ellipse(0, socket + body / 2, BULB * 0.5, body / 2, 0, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = level * 0.65;
      ctx.fillStyle = '#fff';
      ctx.beginPath();
      ctx.ellipse(0, socket + body / 2, BULB * 0.2, body * 0.28, 0, 0, TAU);
      ctx.fill();
      ctx.globalAlpha = 0.35;
      ctx.beginPath();
      ctx.ellipse(-BULB * 0.2, socket + body * 0.3, BULB * 0.08, body * 0.2, 0, 0, TAU);
      ctx.fill();
      ctx.restore();

      lit.push([b, level]);
    }

    // additive glows + pop sparks
    ctx.save();
    ctx.globalCompositeOperation = 'lighter';
    for (const [b, level] of lit) {
      const r = BULB * (2.3 + level * 1.7);
      ctx.globalAlpha = clamp(level * 0.8);
      ctx.drawImage(glow(b.color), b.cx - r, b.cy - r, r * 2, r * 2);
    }
    for (let i = this.particles.length - 1; i >= 0; i--) {
      const p = this.particles[i];
      p.life -= dt * 1.5;
      if (p.life <= 0) { this.particles.splice(i, 1); continue; }
      p.vy += 260 * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      ctx.globalAlpha = p.life;
      const r = 8 * p.life + 2;
      ctx.drawImage(glow(p.color), p.x - r, p.y - r, r * 2, r * 2);
    }
    ctx.restore();
  }
}

export const ChristmasLights = {
  create: () => new Lights(),
};

if (typeof window !== 'undefined') window.ChristmasLights = ChristmasLights;
export default ChristmasLights;