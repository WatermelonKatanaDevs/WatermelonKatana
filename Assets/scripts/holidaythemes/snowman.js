/*
 *   <script type="module">
 *     import { WinterSnowman } from '/scripts/holidaythemes/snowman.js';
 *     const theme = WinterSnowman.create();
 *   </script>
 */

const TAU = Math.PI * 2;
const rand = (a, b) => a + Math.random() * (b - a);
const clamp = (v, a, b) => Math.min(b, Math.max(a, v));
const MAX_FLAKES = 700;

const CSS = `
.wsm{position:fixed;right:-16px;bottom:-34px;width:clamp(84px,17vw,128px);z-index:9998;padding:0;margin:0;
  cursor:pointer;-webkit-tap-highlight-color:transparent;-webkit-appearance:none;appearance:none;font:inherit}
.wsm,.wsm:hover,.wsm:active,.wsm:focus{background:none!important;border:0!important;box-shadow:none!important;filter:none!important}
.wsm:focus:not(:focus-visible){outline:none}
.wsm:focus-visible{outline:2px solid #6cb8ff;outline-offset:-4px;border-radius:12px}
.wsm svg{display:block;width:100%;height:auto;overflow:visible;transform-origin:100% 100%;
  transform:rotate(-12deg);animation:wsm-sway 5s ease-in-out infinite}
.wsm.hop svg{animation:wsm-hop .6s ease-out}
@media (hover:hover){.wsm{transition:transform .25s ease}.wsm:hover{transform:translate(-8px,-8px)}}
.wsm-tip{display:block;position:absolute;right:58px;bottom:100%;margin-bottom:8px;padding:6px 10px;border-radius:12px;
  background:#fff;color:#223;font:600 13px/1.2 system-ui,sans-serif;white-space:nowrap;
  box-shadow:0 2px 8px rgba(0,0,0,.25);pointer-events:none;animation:wsm-bob 2s ease-in-out infinite}
.wsm-tip::after{content:"";position:absolute;right:26px;top:100%;border:6px solid transparent;border-top-color:#fff}
.wsm.used .wsm-tip{display:none}
@keyframes wsm-sway{0%,100%{transform:rotate(-15deg)}50%{transform:rotate(-9deg)}}
@keyframes wsm-hop{0%{transform:rotate(-15deg) translateY(0) scale(1,1)}
  30%{transform:rotate(-15deg) translate(-4px,-14px) scale(.96,1.05)}
  60%{transform:rotate(-15deg) translateY(0) scale(1.05,.94)}100%{transform:rotate(-15deg) translateY(0) scale(1,1)}}
@keyframes wsm-bob{0%,100%{transform:translateY(0)}50%{transform:translateY(-3px)}}
@media (prefers-reduced-motion:reduce){.wsm svg,.wsm.hop svg,.wsm-tip{animation:none}}
`;

const SNOWMAN_SVG = `
<svg viewBox="0 0 120 160" aria-hidden="true">
  <g stroke="#6b4423" stroke-width="3" stroke-linecap="round" fill="none">
    <path d="M38 80 L12 64 M20 69 L16 58 M20 69 L10 70"/>
    <path d="M82 80 L108 62 M100 67 L106 56 M100 67 L110 70"/>
  </g>
  <g fill="#fff" stroke="#c9dcee" stroke-width="1.5">
    <circle cx="60" cy="122" r="34"/><circle cx="60" cy="78" r="26"/><circle cx="60" cy="43" r="19"/>
  </g>
  <ellipse cx="60" cy="27" rx="23" ry="5.5" fill="#222"/>
  <rect x="45" y="5" width="30" height="22" rx="3" fill="#222"/>
  <rect x="45" y="18" width="30" height="5" fill="#c0392b"/>
  <g fill="#222">
    <circle cx="53" cy="40" r="2.4"/><circle cx="67" cy="40" r="2.4"/>
    <circle cx="51" cy="52" r="1.3"/><circle cx="55" cy="55" r="1.3"/><circle cx="60" cy="56.5" r="1.3"/>
    <circle cx="65" cy="55" r="1.3"/><circle cx="69" cy="52" r="1.3"/>
  </g>
  <path d="M60 44 L81 48.5 L60 51 Z" fill="#ff8c1a"/>
  <rect x="39" y="58" width="42" height="10" rx="5" fill="#d62828"/>
  <rect x="68" y="62" width="11" height="26" rx="4" fill="#d62828"/>
  <rect x="68" y="72" width="11" height="3.5" fill="#fff" opacity=".85"/>
  <g fill="#222">
    <circle cx="60" cy="82" r="2.6"/><circle cx="60" cy="94" r="2.6"/>
    <circle cx="60" cy="112" r="3"/><circle cx="60" cy="126" r="3"/>
  </g>
</svg>`;

class Winter {
  constructor() {
    this.flakes = [];
    this.snowing = false;
    this.level = 0;       // 0..1, ramps snowfall in and out
    this.looping = false;
    this.time = 0;
    this.last = 0;
    this.acc = 0;

    if (!document.getElementById('wsm-style')) {
      const style = document.createElement('style');
      style.id = 'wsm-style';
      style.textContent = CSS;
      document.head.appendChild(style);
    }

    this.canvas = document.createElement('canvas');
    this.canvas.setAttribute('aria-hidden', 'true');
    Object.assign(this.canvas.style, {
      position: 'fixed', inset: '0', width: '100%', height: '100%',
      pointerEvents: 'none', zIndex: '9997',
    });
    this.ctx = this.canvas.getContext('2d');
    document.body.appendChild(this.canvas);

    this.btn = document.createElement('button');
    this.btn.type = 'button';
    this.btn.className = 'wsm';
    this.btn.setAttribute('aria-label', 'Snowman. Activate to start snowing.');
    this.btn.setAttribute('aria-pressed', 'false');
    this.btn.innerHTML = '<span class="wsm-tip">Click me! \u2744</span>' + SNOWMAN_SVG;
    document.body.appendChild(this.btn);

    this._loop = this._loop.bind(this);
    this._onClick = () => {
      this.btn.classList.remove('hop');
      void this.btn.offsetWidth; // restart the animation
      this.btn.classList.add('hop');
      clearTimeout(this._hopT);
      this._hopT = setTimeout(() => this.btn.classList.remove('hop'), 650);
      this.toggle();
    };
    this._onResize = () => { clearTimeout(this._rt); this._rt = setTimeout(() => this._resize(), 120); };
    this._onVis = () => {
      if (document.hidden) { cancelAnimationFrame(this.raf); this.looping = false; }
      else if (this.snowing || this.flakes.length) this._ensureLoop();
    };
    this.btn.addEventListener('click', this._onClick);
    window.addEventListener('resize', this._onResize);
    document.addEventListener('visibilitychange', this._onVis);

    this._resize();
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

  snow() {
    if (this.snowing) return this;
    this.snowing = true;
    this.btn.classList.add('used');
    this.btn.setAttribute('aria-pressed', 'true');
    this.btn.setAttribute('aria-label', 'Snowman. Activate to stop the snow.');
    // seed a few flakes so it starts snowing right away
    const seed = this.reduced ? 12 : 40;
    for (let i = 0; i < seed; i++) this._spawn(rand(0, this.h * 0.5));
    this._ensureLoop();
    return this;
  }
  stopSnow() {
    if (!this.snowing) return this;
    this.snowing = false;
    this.btn.setAttribute('aria-pressed', 'false');
    this.btn.setAttribute('aria-label', 'Snowman. Activate to start snowing.');
    return this;
  }
  toggle() { return this.snowing ? this.stopSnow() : this.snow(); }
  destroy() {
    cancelAnimationFrame(this.raf);
    this.looping = false;
    clearTimeout(this._rt);
    clearTimeout(this._hopT);
    this.btn.removeEventListener('click', this._onClick);
    window.removeEventListener('resize', this._onResize);
    document.removeEventListener('visibilitychange', this._onVis);
    this.btn.remove();
    this.canvas.remove();
    document.getElementById('wsm-style')?.remove();
  }

  _spawn(y = -10) {
    if (this.flakes.length >= MAX_FLAKES) return;
    const r = rand(1.2, 3.6);
    this.flakes.push({
      x: rand(-20, this.w + 20), y, r,
      vy: rand(30, 70) * (0.5 + (r / 3.6) * 0.8),
      phase: rand(0, TAU), sway: this.reduced ? 0 : rand(10, 28), a: rand(0.6, 0.95),
    });
  }

  _ensureLoop() {
    if (this.looping) return;
    this.looping = true;
    this.last = performance.now();
    this.raf = requestAnimationFrame(this._loop);
  }

  _loop(now) {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.time += dt;
    const { ctx, w, h, time: t } = this;

    // ramp snowfall up while snowing, down after stopping
    this.level = this.snowing ? Math.min(1, this.level + dt * 0.5) : Math.max(0, this.level - dt * 0.5);
    const rate = clamp(w * 0.05, 20, 90) * this.level * (this.reduced ? 0.35 : 1);
    this.acc += rate * dt;
    while (this.acc >= 1) { this.acc -= 1; this._spawn(); }

    ctx.clearRect(0, 0, w, h);
    ctx.fillStyle = '#fff';
    ctx.strokeStyle = 'rgba(120,160,210,0.35)';
    ctx.lineWidth = 0.8;
    const wind = this.reduced ? 0 : Math.sin(t * 0.25) * 14;
    for (let i = this.flakes.length - 1; i >= 0; i--) {
      const f = this.flakes[i];
      f.y += f.vy * dt;
      f.x += (Math.sin(t * 0.9 + f.phase) * f.sway + wind) * dt;
      if (f.y > h + 10) { this.flakes.splice(i, 1); continue; }
      ctx.globalAlpha = f.a;
      ctx.beginPath();
      ctx.arc(f.x, f.y, f.r, 0, TAU);
      ctx.fill();
      ctx.stroke();
    }
    ctx.globalAlpha = 1;

    // once the snow has stopped and the last flake has landed, stop animating
    if (!this.snowing && this.flakes.length === 0) {
      ctx.clearRect(0, 0, w, h);
      this.looping = false;
      return;
    }
    this.raf = requestAnimationFrame(this._loop);
  }
}

export const WinterSnowman = { create: () => new Winter() };

if (typeof window !== 'undefined') window.WinterSnowman = WinterSnowman;
export default WinterSnowman;