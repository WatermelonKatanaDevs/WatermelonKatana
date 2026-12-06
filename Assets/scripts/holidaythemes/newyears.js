/*
 *   <script type="module">
 *     import { NewYears } from '/scripts/holidaythemes/newyears.js';
 *     const theme = NewYears.create();
 *   </script>
*/

const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const pick = (arr) => arr[Math.floor(Math.random() * arr.length)];

const FIREWORK_COLORS = ['#ffd700', '#ffffff', '#ff4d6d', '#4dd2ff', '#b388ff', '#7dffb2', '#ffb347'];
const CONFETTI_COLORS = ['#ffd700', '#e8e8f0', '#ff6b9a', '#4dd2ff', '#b388ff', '#ffb347'];
const MAX_SPARKS = 900;
const MAX_CONFETTI = 260;

class NewYears {
  constructor() {
    this.time = 0;
    this.last = 0;
    this.running = false;
    this.rockets = [];
    this.sparks = [];
    this.confetti = [];
    this.nextLaunch = 0.6;
    this.confettiAcc = 0;

    this.canvas = document.createElement('canvas');
    this.canvas.setAttribute('aria-hidden', 'true');
    Object.assign(this.canvas.style, {
      position: 'fixed', inset: '0', width: '100%', height: '100%',
      pointerEvents: 'none', zIndex: '9999',
    });
    this.ctx = this.canvas.getContext('2d');
    document.body.appendChild(this.canvas);

    this._loop = this._loop.bind(this);
    this._onResize = () => { clearTimeout(this._rt); this._rt = setTimeout(() => this._resize(), 120); };
    this._onVis = () => {
      if (document.hidden) cancelAnimationFrame(this.raf);
      else if (this.running && !this.reduced) { this.last = performance.now(); this.raf = requestAnimationFrame(this._loop); }
    };
    this._onPointer = (e) => this._pointer(e);
    window.addEventListener('resize', this._onResize);
    document.addEventListener('visibilitychange', this._onVis);
    window.addEventListener('pointerdown', this._onPointer, { passive: true });

    this._resize();
    this.start();
  }

  get reduced() {
    return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  }

  _resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = window.innerWidth;
    this.h = window.innerHeight;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }

  start() {
    if (this.running) return this;
    this.running = true;
    this.last = performance.now();
    if (!this.reduced) this.raf = requestAnimationFrame(this._loop);
    return this;
  }
  stop() {
    this.running = false;
    cancelAnimationFrame(this.raf);
    this.ctx.clearRect(0, 0, this.w, this.h);
    return this;
  }
  toggle() { return this.running ? this.stop() : this.start(); }
  burst() {
    if (this.reduced) return this;
    for (let i = 0; i < 6; i++) {
      setTimeout(() => this._launch(rand(this.w * 0.15, this.w * 0.85), this.h * rand(0.12, 0.45)), i * 220);
    }
    for (let i = 0; i < 60; i++) this._spawnConfetti(rand(0, this.w), rand(-80, -10));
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
    if (!this.running || this.reduced) return;
    if (e.target.closest?.('a,button,input,select,textarea,label,summary')) return;
    let ty = e.clientY;
    if (this.h - ty < 120) ty = this.h - 120;
    this._launch(e.clientX + rand(-30, 30), Math.max(40, ty));
  }

  _launch(x, ty) {
    this.rockets.push({ x, y: this.h + 10, ty, color: pick(FIREWORK_COLORS), speed: this.h * rand(0.6, 0.85) });
  }

  _explode(x, y, color) {
    const n = Math.round(clamp(this.w / 9, 45, 90));
    const ring = Math.random() < 0.3;
    const multi = Math.random() < 0.4;
    for (let i = 0; i < n; i++) {
      const a = ring ? (TAU * i) / n : Math.random() * TAU;
      const sp = ring ? 190 : rand(60, 240);
      this.sparks.push({
        x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp,
        life: 1, decay: rand(0.5, 0.95), size: rand(1.2, 2.4),
        color: multi ? pick(FIREWORK_COLORS) : color, a: 1,
      });
    }
    // brief flash at the center
    this.sparks.push({ x, y, vx: 0, vy: 0, life: 1, decay: 6, size: 24, color, a: 0.22 });
    if (this.sparks.length > MAX_SPARKS) this.sparks.splice(0, this.sparks.length - MAX_SPARKS);
  }

  _spawnConfetti(x, y) {
    if (this.confetti.length >= MAX_CONFETTI) return;
    this.confetti.push({
      x, y, vy: rand(70, 150), sway: rand(20, 60), phase: rand(0, TAU),
      rot: rand(0, TAU), vr: rand(-6, 6), w: rand(5, 9), h: rand(8, 14), color: pick(CONFETTI_COLORS),
    });
  }

  _loop(now) {
    if (!this.running) return;
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.time += dt;
    this._render(dt);
    this.raf = requestAnimationFrame(this._loop);
  }

  _render(dt) {
    const { ctx, w, h, time: t } = this;
    ctx.clearRect(0, 0, w, h);

    // automatic launches
    this.nextLaunch -= dt;
    if (this.nextLaunch <= 0) {
      this._launch(rand(w * 0.15, w * 0.85), h * rand(0.12, 0.42));
      if (Math.random() < 0.25) this._launch(rand(w * 0.15, w * 0.85), h * rand(0.12, 0.42));
      this.nextLaunch = rand(0.9, 1.9);
    }

    // confetti
    this.confettiAcc += clamp(w / 40, 8, 36) * dt;
    while (this.confettiAcc >= 1) { this.confettiAcc -= 1; this._spawnConfetti(rand(0, w), -12); }
    ctx.globalAlpha = 1;
    for (let i = this.confetti.length - 1; i >= 0; i--) {
      const c = this.confetti[i];
      c.y += c.vy * dt;
      c.x += Math.sin(t * 2 + c.phase) * c.sway * dt;
      c.rot += c.vr * dt;
      if (c.y > h + 20) { this.confetti.splice(i, 1); continue; }
      ctx.save();
      ctx.translate(c.x, c.y);
      ctx.rotate(c.rot);
      ctx.scale(1, Math.cos(c.rot * 1.7 + c.phase));
      ctx.fillStyle = c.color;
      ctx.fillRect(-c.w / 2, -c.h / 2, c.w, c.h);
      ctx.restore();
    }

    // rockets
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.y -= r.speed * dt;
      if (Math.random() < 0.6) {
        this.sparks.push({ x: r.x + rand(-1, 1), y: r.y + 4, vx: rand(-12, 12), vy: rand(20, 70), life: 0.7, decay: 2.4, size: 1.2, color: '#ffd9a0', a: 0.9 });
      }
      if (r.y <= r.ty) { this._explode(r.x, r.y, r.color); this.rockets.splice(i, 1); continue; }
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(r.x, r.y); ctx.lineTo(r.x, r.y + 14); ctx.stroke();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(r.x, r.y); ctx.lineTo(r.x + 0.01, r.y); ctx.stroke();
    }

    // sparks (drawn as short streaks)
    const drag = Math.pow(0.25, dt);
    for (let i = this.sparks.length - 1; i >= 0; i--) {
      const s = this.sparks[i];
      s.life -= s.decay * dt;
      if (s.life <= 0) { this.sparks.splice(i, 1); continue; }
      s.vx *= drag;
      s.vy = s.vy * drag + 90 * dt;
      s.x += s.vx * dt;
      s.y += s.vy * dt;
      ctx.globalAlpha = s.life * (0.65 + 0.35 * Math.random()) * s.a;
      ctx.strokeStyle = s.color;
      ctx.lineWidth = s.size * 2;
      ctx.beginPath();
      ctx.moveTo(s.x - s.vx * 0.035, s.y - s.vy * 0.035);
      ctx.lineTo(s.x + 0.01, s.y);
      ctx.stroke();
    }
    ctx.globalAlpha = 1;
    ctx.globalCompositeOperation = 'source-over';
  }
}

export const NewYears = { create: () => new NewYears() };

if (typeof window !== 'undefined') window.NewYears = NewYears;
export default NewYears;