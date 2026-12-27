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
const MAX_SPARKS = 900, MAX_CONFETTI = 260;

const SHOW_MS = 8000; // how long one show lasts

const CSS = `
.nyf{position:fixed;right:6px;bottom:4px;width:clamp(62px,12vw,92px);z-index:10000;padding:0;margin:0;border:0;background:none;cursor:pointer;-webkit-tap-highlight-color:transparent}
.nyf:focus-visible{outline:2px solid #6cb8ff;border-radius:12px}
.nyf svg{display:block;width:100%;height:auto;overflow:visible;transform-origin:50% 100%;animation:nyf-sway 4s ease-in-out infinite}
.nyf.hop svg{animation:nyf-hop .6s ease-out}
@keyframes nyf-sway{0%,100%{transform:rotate(-22deg)}50%{transform:rotate(-14deg)}}
@keyframes nyf-hop{0%{transform:rotate(-18deg)}35%{transform:rotate(-18deg) translateY(-18px)}100%{transform:rotate(-18deg)}}
@media (prefers-reduced-motion:reduce){.nyf svg,.nyf.hop svg{animation:none}}
`;

const ROCKET_SVG = `<svg viewBox="0 0 80 150" aria-hidden="true">
  <rect x="37" y="88" width="6" height="58" rx="2" fill="#b07b45"/>
  <path d="M40 98 q14 8 8 18 t6 16" fill="none" stroke="#888" stroke-width="2.5"/>
  <rect x="24" y="42" width="32" height="56" rx="4" fill="#d62828"/>
  <path d="M24 56 L56 46 V58 L24 68Z M24 80 L56 70 V82 L24 92Z" fill="#ffd700"/>
  <path d="M40 6 L62 44 H18Z" fill="#2456c7" stroke="#fff" stroke-width="1.5"/>
  <path d="M54 132 l3-8 3 8 8 3-8 3-3 8-3-8-8-3Z" fill="#ffd700"/>
</svg>`;

class Fireworks {
  constructor() {
    Object.assign(this, { time: 0, last: 0, running: false, rockets: [], sparks: [], confetti: [], nextLaunch: 0.6, confettiAcc: 0 });
    this.canvas = document.createElement('canvas');
    this.canvas.setAttribute('aria-hidden', 'true');
    Object.assign(this.canvas.style, { position: 'fixed', inset: '0', width: '100%', height: '100%', pointerEvents: 'none', zIndex: '9999' });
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
    if (!document.getElementById('nyf-style')) {
      const style = document.createElement('style');
      style.id = 'nyf-style';
      style.textContent = CSS;
      document.head.appendChild(style);
    }
    this.firing = false;
    this.timers = [];
    this.btn = document.createElement('button');
    this.btn.type = 'button';
    this.btn.className = 'nyf';
    this.btn.setAttribute('aria-label', 'Fireworks');
    this.btn.setAttribute('aria-pressed', 'false');
    this.btn.innerHTML = ROCKET_SVG;
    document.body.appendChild(this.btn);
    this.btn.addEventListener('click', () => {
      this.btn.classList.remove('hop');
      void this.btn.offsetWidth;
      this.btn.classList.add('hop');
      this.toggle();
    });
    this.btn.addEventListener('animationend', (e) => {
      if (e.animationName === 'nyf-hop') this.btn.classList.remove('hop'); // back to rocking
    });
    this._resize();
  }
  get reduced() { return window.matchMedia?.('(prefers-reduced-motion: reduce)').matches; }
  _resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 2);
    this.w = window.innerWidth; this.h = window.innerHeight;
    this.canvas.width = Math.round(this.w * dpr);
    this.canvas.height = Math.round(this.h * dpr);
    this.ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  }
  start() {
    if (this.firing || this.reduced) return this;
    this.firing = true;
    this.btn.setAttribute('aria-pressed', 'true');
    this.burst();
    this.timers.push(setTimeout(() => this.stop(), SHOW_MS));
    if (!this.running) {
      this.running = true;
      this.last = performance.now();
      this.raf = requestAnimationFrame(this._loop);
    }
    return this;
  }
  stop() {   // no new launches; what is in the air fades out
    this.firing = false;
    this.timers.forEach(clearTimeout);
    this.timers = [];
    this.btn.setAttribute('aria-pressed', 'false');
    return this;
  }
  toggle() { return this.firing ? this.stop() : this.start(); }
  destroy() {
    this.stop();
    this.running = false;
    cancelAnimationFrame(this.raf);
    clearTimeout(this._rt);
    window.removeEventListener('resize', this._onResize);
    document.removeEventListener('visibilitychange', this._onVis);
    window.removeEventListener('pointerdown', this._onPointer);
    this.btn.remove();
    this.canvas.remove();
    document.getElementById('nyf-style')?.remove();
  }
  burst() {
    if (this.reduced) return this;
    for (let i = 0; i < 6; i++) this.timers.push(setTimeout(() => this._launch(rand(this.w * 0.15, this.w * 0.85), this.h * rand(0.12, 0.45)), i * 220));
    for (let i = 0; i < 60; i++) this._spawnConfetti(rand(0, this.w), rand(-80, -10));
    return this;
  }
  _pointer(e) {
    if (!this.firing || this.reduced) return;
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
    const ring = Math.random() < 0.3, multi = Math.random() < 0.4;
    for (let i = 0; i < n; i++) {
      const a = ring ? (TAU * i) / n : Math.random() * TAU;
      const sp = ring ? 190 : rand(60, 240);
      this.sparks.push({ x, y, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, life: 1, decay: rand(0.5, 0.95), size: rand(1.2, 2.4), color: multi ? pick(FIREWORK_COLORS) : color, a: 1 });
    }
    this.sparks.push({ x, y, vx: 0, vy: 0, life: 1, decay: 6, size: 24, color, a: 0.22 });
    if (this.sparks.length > MAX_SPARKS) this.sparks.splice(0, this.sparks.length - MAX_SPARKS);
  }
  _spawnConfetti(x, y) {
    if (this.confetti.length >= MAX_CONFETTI) return;
    this.confetti.push({ x, y, vy: rand(70, 150), sway: rand(20, 60), phase: rand(0, TAU), rot: rand(0, TAU), vr: rand(-6, 6), w: rand(5, 9), h: rand(8, 14), color: pick(CONFETTI_COLORS) });
  }
  _loop(now) {
    if (!this.running) return;
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.time += dt;
    this._render(dt);
    if (!this.firing && !this.rockets.length && !this.sparks.length && !this.confetti.length) {
      this.running = false;
      return;
    }
    this.raf = requestAnimationFrame(this._loop);
  }
  _render(dt) {
    const { ctx, w, h, time: t } = this;
    ctx.clearRect(0, 0, w, h);
    if (this.firing) this.nextLaunch -= dt;
    if (this.nextLaunch <= 0) {
      this._launch(rand(w * 0.15, w * 0.85), h * rand(0.12, 0.42));
      if (Math.random() < 0.25) this._launch(rand(w * 0.15, w * 0.85), h * rand(0.12, 0.42));
      this.nextLaunch = rand(0.9, 1.9);
    }
    if (this.firing) this.confettiAcc += clamp(w / 40, 8, 36) * dt;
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
    ctx.globalCompositeOperation = 'lighter';
    ctx.lineCap = 'round';
    for (let i = this.rockets.length - 1; i >= 0; i--) {
      const r = this.rockets[i];
      r.y -= r.speed * dt;
      if (Math.random() < 0.6) this.sparks.push({ x: r.x + rand(-1, 1), y: r.y + 4, vx: rand(-12, 12), vy: rand(20, 70), life: 0.7, decay: 2.4, size: 1.2, color: '#ffd9a0', a: 0.9 });
      if (r.y <= r.ty) { this._explode(r.x, r.y, r.color); this.rockets.splice(i, 1); continue; }
      ctx.globalAlpha = 0.9;
      ctx.strokeStyle = r.color;
      ctx.lineWidth = 2.5;
      ctx.beginPath(); ctx.moveTo(r.x, r.y); ctx.lineTo(r.x, r.y + 14); ctx.stroke();
      ctx.strokeStyle = '#fff';
      ctx.lineWidth = 3;
      ctx.beginPath(); ctx.moveTo(r.x, r.y); ctx.lineTo(r.x + 0.01, r.y); ctx.stroke();
    }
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

export const NewYears = { create: () => new Fireworks() };

if (typeof window !== 'undefined') window.NewYears = NewYears;
export default NewYears;