/*
 *   <script type="module">
 *     import { Halloween } from 'scripts/holidaythemes/halloween.js';
 *     const theme = Halloween.create();
 *   </script>
 */
 

const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const REST_LEN = 80;

/* One bat, drawn around (0,0). flap is -1..1. */
function drawBat(ctx, x, y, s, flap) {
  ctx.save();
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.fillStyle = '#1a0b24';
  ctx.strokeStyle = 'rgba(255,140,30,0.45)';
  ctx.lineWidth = 0.7;
  ctx.beginPath();
  ctx.ellipse(0, 0, 3, 5, 0, 0, TAU);
  ctx.fill();
  ctx.stroke();
  ctx.beginPath(); // ears
  ctx.moveTo(-2.5, -3.5); ctx.lineTo(-2, -8); ctx.lineTo(0, -4.5);
  ctx.lineTo(2, -8); ctx.lineTo(2.5, -3.5);
  ctx.fill();
  ctx.stroke();
  for (const side of [-1, 1]) {
    ctx.save();
    ctx.scale(side, 1);
    ctx.beginPath();
    ctx.moveTo(2, -2);
    ctx.quadraticCurveTo(9, -9 - 5 * flap, 16, 2 - 11 * flap);
    ctx.quadraticCurveTo(13, 3 - 5 * flap, 10, 4 - 2 * flap);
    ctx.quadraticCurveTo(7, 2, 4, 5);
    ctx.quadraticCurveTo(3, 3, 2, 3);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();
    ctx.restore();
  }
  ctx.fillStyle = '#ff7a00';
  ctx.fillRect(-2, -2, 1.2, 1.2);
  ctx.fillRect(0.8, -2, 1.2, 1.2);
  ctx.restore();
}

/* A quarter-circle cobweb anchored at (0,0), opening toward +x/+y. */
function drawWeb(ctx, size) {
  const strands = 6, rings = 5, q = Math.PI / 2;
  ctx.strokeStyle = 'rgba(235,235,245,0.5)';
  ctx.lineWidth = 1;
  ctx.lineCap = 'round';
  ctx.beginPath();
  for (let i = 0; i <= strands; i++) {
    const a = (i / strands) * q;
    ctx.moveTo(0, 0);
    ctx.lineTo(Math.cos(a) * size, Math.sin(a) * size);
  }
  for (let r = 1; r <= rings; r++) {
    const rad = (size * r) / rings;
    for (let i = 0; i < strands; i++) {
      const a0 = (i / strands) * q, a1 = ((i + 1) / strands) * q, am = (a0 + a1) / 2;
      ctx.moveTo(Math.cos(a0) * rad, Math.sin(a0) * rad);
      ctx.quadraticCurveTo(Math.cos(am) * rad * 0.86, Math.sin(am) * rad * 0.86,
        Math.cos(a1) * rad, Math.sin(a1) * rad);
    }
  }
  ctx.stroke();
}

class Halloween {
  constructor() {
    this.time = 0;
    this.last = 0;
    this.running = false;
    this.bats = [];
    this.nextBat = 1.5;
    this.spider = { state: 'rest', len: REST_LEN, max: 260, wait: 0, x: 0 };

    this.canvas = document.createElement('canvas');
    this.canvas.setAttribute('aria-hidden', 'true');
    Object.assign(this.canvas.style, {
      position: 'fixed', inset: '0', width: '100%', height: '100%',
      pointerEvents: 'none', zIndex: '9999',
    });
    this.ctx = this.canvas.getContext('2d');
    document.body.appendChild(this.canvas);

    this._loop = this._loop.bind(this);
    this._onResize = () => { clearTimeout(this._rt); this._rt = setTimeout(() => this._rebuild(), 120); };
    this._onVis = () => {
      if (document.hidden) cancelAnimationFrame(this.raf);
      else if (this.running && !this.reduced) { this.last = performance.now(); this.raf = requestAnimationFrame(this._loop); }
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
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
    this.spider.x = clamp(this.w * 0.82, 60, Math.max(60, this.w - 60));
    this.spider.max = Math.min(this.h * 0.55, 320);
    if (!this.running || this.reduced) this._render(0);
  }

  start() {
    if (this.running) return this;
    this.running = true;
    this.last = performance.now();
    if (this.reduced) this._render(0);
    else this.raf = requestAnimationFrame(this._loop);
    return this;
  }
  stop() { this.running = false; cancelAnimationFrame(this.raf); return this; }
  toggle() { return this.running ? this.stop() : this.start(); }
  burst() {
    if (this.reduced) return this;
    for (let i = 0; i < 8; i++) setTimeout(() => this._spawnBat(), i * 150);
    return this;
  }
  destroy() {
    this.stop();
    clearTimeout(this._rt);
    window.removeEventListener('resize', this._onResize);
    document.removeEventListener('visibilitychange', this._onVis);
    window.removeEventListener('pointerdown', this._onPointer);
    this.canvas.remove();
  }

  _pointer(e) {
    const s = this.spider;
    if (this.reduced || s.state !== 'rest') return;
    if (Math.hypot(e.clientX - s.x, e.clientY - s.len) < 50) {
      s.state = 'drop';
      for (let i = 0; i < 5; i++) this._spawnBat(s.x, s.len);
    }
  }

  /* Edge-to-edge flyer, or (with x,y) a bat flushed out of a spot */
  _spawnBat(x, y) {
    if (this.bats.length >= 24) return;
    const dir = Math.random() < 0.5 ? 1 : -1;
    if (x === undefined) {
      this.bats.push({ x: dir > 0 ? -30 : this.w + 30, y0: rand(50, this.h * 0.45), vx: dir * rand(90, 170), vy: 0, s: rand(1.1, 2), phase: rand(0, TAU), amp: rand(18, 34) });
    } else {
      const vx = dir * rand(60, 160);
      this.bats.push({ x, y0: y, vx, vy: rand(-90, -20), s: rand(1.1, 1.8), phase: rand(0, TAU), amp: rand(8, 18) });
    }
  }

  _loop(now) {
    if (!this.running) return;
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.time += dt;
    this._render(dt);
    this.raf = requestAnimationFrame(this._loop);
  }

  _updateSpider(dt) {
    const s = this.spider;
    if (s.state === 'rest') s.len = REST_LEN + Math.sin(this.time * 1.5) * 6;
    else if (s.state === 'drop') {
      s.len += 420 * dt;
      if (s.len >= s.max) { s.len = s.max; s.state = 'wait'; s.wait = 0.9; }
    } else if (s.state === 'wait') {
      s.wait -= dt;
      if (s.wait <= 0) s.state = 'climb';
    } else {
      s.len -= 140 * dt;
      if (s.len <= REST_LEN) { s.len = REST_LEN; s.state = 'rest'; }
    }
  }

  _drawSpider(still) {
    const { ctx, spider: s, time: t } = this;
    const moving = s.state === 'drop' || s.state === 'climb';
    ctx.strokeStyle = 'rgba(235,235,245,0.7)';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(s.x, 0);
    ctx.lineTo(s.x, s.len - 8);
    ctx.stroke();

    ctx.save();
    ctx.translate(s.x, s.len);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    // legs: orange rim underneath, dark leg on top (readable on light and dark pages)
    for (const [color, width] of [['rgba(255,140,30,0.5)', 3.8], ['#1a0b24', 2.2]]) {
      ctx.strokeStyle = color;
      ctx.lineWidth = width;
      for (const side of [-1, 1]) {
        for (let i = 0; i < 4; i++) {
          const wig = still ? 0 : Math.sin(t * (moving ? 18 : 3) + i * 1.3 + side) * (moving ? 5 : 1.5);
          ctx.beginPath();
          ctx.moveTo(side * 4, 0);
          ctx.lineTo(side * (16 + i * 2), -12 + i * 7 + wig * 0.4);
          ctx.lineTo(side * (24 + i * 3), -2 + i * 10 + wig);
          ctx.stroke();
        }
      }
    }
    ctx.fillStyle = '#1a0b24';
    ctx.strokeStyle = 'rgba(255,140,30,0.5)';
    ctx.lineWidth = 1;
    ctx.beginPath(); ctx.ellipse(0, 9, 9, 11, 0, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.beginPath(); ctx.arc(0, -5, 6.5, 0, TAU); ctx.fill(); ctx.stroke();
    ctx.fillStyle = '#ff7a00';
    ctx.beginPath(); ctx.ellipse(0, 9, 2.5, 4, 0, 0, TAU); ctx.fill();
    ctx.fillStyle = '#ff2b2b';
    ctx.beginPath(); ctx.arc(-2.6, -6, 1.5, 0, TAU); ctx.arc(2.6, -6, 1.5, 0, TAU); ctx.fill();
    ctx.restore();
  }

  _render(dt) {
    const { ctx, w, h, time: t, spider: s } = this;
    const still = this.reduced;
    ctx.clearRect(0, 0, w, h);

    const ws = clamp(w * 0.16, 70, 150);
    ctx.save(); drawWeb(ctx, ws); ctx.restore();
    ctx.save(); ctx.translate(w, 0); ctx.scale(-1, 1); drawWeb(ctx, ws); ctx.restore();

    if (still) { s.state = 'rest'; s.len = REST_LEN; } else this._updateSpider(dt);
    this._drawSpider(still);
    if (still) return;

    this.nextBat -= dt;
    if (this.nextBat <= 0) { this._spawnBat(); this.nextBat = rand(3, 7); }
    for (let i = this.bats.length - 1; i >= 0; i--) {
      const b = this.bats[i];
      b.x += b.vx * dt;
      b.y0 += b.vy * dt;
      const y = b.y0 + Math.sin(t * 1.8 + b.phase) * b.amp;
      if (b.x < -80 || b.x > w + 80 || b.y0 < -80) { this.bats.splice(i, 1); continue; }
      drawBat(ctx, b.x, y, b.s, Math.sin(t * 16 + b.phase));
    }
  }
}

export const Halloween = { create: () => new Halloween() };

if (typeof window !== 'undefined') window.Halloween = Halloween;
export default Halloween;