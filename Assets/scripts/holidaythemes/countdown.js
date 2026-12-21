/*!
   <script type="module">
     import { NewYearsCountdown } from 'scripts/holidaythemes/countdown.js';
    const countdown = NewYearsCountdown.create();
   </script>
 */

const CSS = `
.dcd{position:fixed;left:calc(12px + env(safe-area-inset-left,0px));bottom:calc(12px + env(safe-area-inset-bottom,0px));
  z-index:9998;box-sizing:border-box;padding:14px 16px 12px;border-radius:14px;overflow:hidden;
  pointer-events:none;user-select:none;-webkit-user-select:none;
  background:var(--palette-background-container,#222);color:var(--palette-textcolor,#e0e0e0);
  border:1px solid rgba(255,255,255,.12);box-shadow:0 6px 24px rgba(0,0,0,.45);
  font-family:var(--title-font,'Fugaz One',sans-serif);font-weight:var(--title-font-weight,400);line-height:1}
.dcd-bar{position:absolute;left:0;right:0;top:0;height:4px;
  background:linear-gradient(90deg,var(--spill-color1,#de6c83),var(--spill-color2,#ff2e58),var(--spill-color3,#2cf6b3),var(--spill-color4,#00b377))}
.dcd-title{margin-top:2px;margin-bottom:9px;font-size:.72rem;letter-spacing:.1em;text-transform:uppercase;
  color:var(--palette-midtone,#ff9c9c);white-space:nowrap}
.dcd-year{color:var(--palette-accent,#b9ff8d)}
.dcd-row{display:flex;align-items:flex-start;font-size:clamp(1.5rem,6.5vw,2.1rem)}
.dcd-u{display:flex;flex-direction:column;align-items:center}
.dcd-n{color:var(--palette-secondary,#2cf6be);text-shadow:0 0 14px rgba(44,246,190,.35);white-space:nowrap}
.dcd-u.s .dcd-n{color:var(--palette-primary,#de6c83);text-shadow:0 0 14px rgba(222,108,131,.35)}
.dcd-l{margin-top:6px;font-size:.58rem;letter-spacing:.12em;text-transform:uppercase;color:var(--palette-midtone,#ff9c9c)}
.dcd-sep{width:.4em;text-align:center;position:relative;top:-.06em;color:var(--palette-midtone,#ff9c9c)}
.dcd-d{display:inline-block;width:.62em;text-align:center}
.dcd-cheer{display:none;font-size:clamp(1.4rem,6vw,1.9rem);color:var(--palette-secondary,#2cf6be);
  text-shadow:0 0 14px rgba(44,246,190,.35);white-space:nowrap}
.dcd.party .dcd-row{display:none}
.dcd.party .dcd-cheer{display:block}
`;

const DIGIT = '<span class="dcd-d"></span>';
const unit = (cls, label) => '<div class="dcd-u ' + cls + '"><div class="dcd-n"></div><div class="dcd-l">' + label + '</div></div>';
const SEP = '<span class="dcd-sep">:</span>';


function setDigits(el, str) {
  if (el.children.length !== str.length) el.innerHTML = DIGIT.repeat(str.length);
  for (let i = 0; i < str.length; i++) {
    const c = el.children[i];
    if (c.textContent !== str[i]) c.textContent = str[i];
  }
}

class Countdown {
  constructor() {
    if (!document.getElementById('dcd-style')) {
      const style = document.createElement('style');
      style.id = 'dcd-style';
      style.textContent = CSS;
      document.head.appendChild(style);
    }

    this.running = false;
    this.party = null;
    this.year = 0;
    this.key = '';

    this.el = document.createElement('div');
    this.el.className = 'dcd';
    this.el.setAttribute('role', 'timer');
    this.el.innerHTML =
      '<div class="dcd-bar"></div>' +
      '<div class="dcd-title" aria-hidden="true"><span class="dcd-lead"></span> <span class="dcd-year"></span></div>' +
      '<div class="dcd-row" aria-hidden="true">' +
        unit('d', 'days') + SEP + unit('h', 'hrs') + SEP + unit('m', 'min') + SEP + unit('s', 'sec') +
      '</div>' +
      '<div class="dcd-cheer" aria-hidden="true">Happy New Year!</div>';
    document.body.appendChild(this.el);

    const n = (c) => this.el.querySelector('.dcd-u.' + c + ' .dcd-n');
    this.n = { d: n('d'), h: n('h'), m: n('m'), s: n('s') };
    this.leadEl = this.el.querySelector('.dcd-lead');
    this.yearEl = this.el.querySelector('.dcd-year');

    this._onVis = () => {
      clearTimeout(this.t);
      if (!document.hidden && this.running) { this._tick(); this._schedule(); }
    };
    document.addEventListener('visibilitychange', this._onVis);

    this.start();
  }

  start() {
    this.running = true;
    this.el.style.display = '';
    this._tick();
    this._schedule();
    return this;
  }
  stop() {
    this.running = false;
    clearTimeout(this.t);
    this.el.style.display = 'none';
    return this;
  }
  toggle() { return this.running ? this.stop() : this.start(); }
  destroy() {
    this.stop();
    document.removeEventListener('visibilitychange', this._onVis);
    this.el.remove();
    if (!document.querySelector('.dcd')) document.getElementById('dcd-style')?.remove();
  }

  
  _schedule() {
    clearTimeout(this.t);
    this.t = setTimeout(() => { this._tick(); this._schedule(); }, 1000 - (Date.now() % 1000) + 8);
  }

  _tick() {
    const now = new Date();
    const y = now.getFullYear();
    const party = now.getMonth() === 0 && now.getDate() === 1; // all of January 1 is celebration time
    const year = party ? y : y + 1;

    if (party !== this.party) {
      this.party = party;
      this.el.classList.toggle('party', party);
      this.leadEl.textContent = party ? 'Welcome to' : 'Countdown to';
    }
    if (year !== this.year) { this.year = year; this.yearEl.textContent = year; }

    if (party) {
      this._label('party' + year, 'Happy New Year ' + year + '!');
      return;
    }


    const total = Math.max(0, Math.ceil((new Date(y + 1, 0, 1) - now) / 1000));
    const d = Math.floor(total / 86400);
    const h = Math.floor((total % 86400) / 3600);
    const m = Math.floor((total % 3600) / 60);
    const s = total % 60;
    const two = (v) => String(v).padStart(2, '0');
    setDigits(this.n.d, String(d));
    setDigits(this.n.h, two(h));
    setDigits(this.n.m, two(m));
    setDigits(this.n.s, two(s));


    this._label(d + ':' + h + ':' + m,
      d + (d === 1 ? ' day, ' : ' days, ') + h + (h === 1 ? ' hour, ' : ' hours, ') +
      m + (m === 1 ? ' minute' : ' minutes') + ' until New Year ' + year);
  }

  _label(key, text) {
    if (key === this.key) return;
    this.key = key;
    this.el.setAttribute('aria-label', text);
  }
}

export const NewYearsCountdown = { create: () => new Countdown() };

if (typeof window !== 'undefined') window.NewYearsCountdown = NewYearsCountdown;
export default NewYearsCountdown;