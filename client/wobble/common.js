/* Shared client helpers: connection, clock, sound, dice board, confetti. */
import '@fontsource/baloo-2/latin-500.css';
import '@fontsource/baloo-2/latin-600.css';
import '@fontsource/baloo-2/latin-700.css';
import '@fontsource/baloo-2/latin-800.css';
import '@fontsource/bagel-fat-one/latin-400.css';
import { connectParty } from '../party/connection';

(function () {
  'use strict';
  const W = (window.W = {});

  W.$ = (sel, root = document) => root.querySelector(sel);
  W.$$ = (sel, root = document) => [...root.querySelectorAll(sel)];
  W.esc = (s) =>
    String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
  W.reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

  // ------------------------------------------------------------ clock

  let offset = 0;
  W.syncClock = (serverNow) => {
    if (serverNow) offset = serverNow - Date.now();
  };
  W.now = () => Date.now() + offset;
  W.fmtTime = (ms) => {
    const s = Math.max(0, Math.ceil(ms / 1000));
    return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  };
  W.fmtDuration = (sec) => (sec < 60 ? `${sec} sec` : sec % 60 ? `${Math.floor(sec / 60)}m ${sec % 60}s` : `${sec / 60} min`);

  const NUMBER_WORDS = ['zero', 'one', 'two', 'three', 'four', 'five', 'six', 'seven', 'eight', 'nine', 'ten',
    'eleven', 'twelve', 'thirteen', 'fourteen', 'fifteen', 'sixteen'];
  W.lenName = (len) => `${(NUMBER_WORDS[len] || len).toString().replace(/^./, (c) => c.toUpperCase())}-letter words`;
  W.ordinal = (n) => {
    const s = ['th', 'st', 'nd', 'rd'];
    const v = n % 100;
    return n + (s[(v - 20) % 10] || s[v] || s[0]);
  };
  W.points = (len) => (len <= 4 ? 1 : len === 5 ? 2 : len === 6 ? 3 : len === 7 ? 5 : 11 + (len - 8) * 4);

  // ------------------------------------------------------------ connection

  // One socket to the game server, which hosts many Wobble games at once. The page enters a
  // game by its code (see client/party/connection.ts), and says hello to it in onEntered, after
  // connecting and after every reconnect.
  W.connect = function ({ role, onMessage, onEntered, onStatus, onError, onFatal }) {
    return connectParty(role, {
      onMessage(msg) {
        if (!msg || typeof msg !== 'object') return;
        if (msg.now) W.syncClock(msg.now);
        onMessage(msg);
      },
      onEntered,
      onStatus,
      onError,
      onFatal,
    });
  };

  W.partyCodeFromUrl = () => (new URLSearchParams(location.search).get('code') || '').toUpperCase().replace(/[^A-Z]/g, '');

  // Puts the code in the address bar, so a reload goes back to the same game.
  W.rememberCodeInUrl = (code) => {
    const url = new URL(location.href);
    if (code) url.searchParams.set('code', code);
    else url.searchParams.delete('code');
    url.searchParams.delete('name');
    history.replaceState(null, '', url);
  };

  // ------------------------------------------------------------ sound
  // Everything is synthesised; no audio files to load.

  const Sound = (W.sound = {
    ctx: null,
    muted: (() => {
      try {
        return localStorage.getItem('wobble.muted') === '1';
      } catch {
        return false;
      }
    })(),
    unlock() {
      if (!this.ctx) {
        const AC = window.AudioContext || window.webkitAudioContext;
        if (!AC) return;
        this.ctx = new AC();
        this.out = this.ctx.createGain();
        this.out.gain.value = 0.55;
        this.out.connect(this.ctx.destination);
      }
      if (this.ctx.state === 'suspended') this.ctx.resume();
    },
    setMuted(m) {
      this.muted = m;
      try {
        localStorage.setItem('wobble.muted', m ? '1' : '0');
      } catch {
        /* storage unavailable; the choice just isn't remembered */
      }
    },
    ready() {
      return this.ctx && !this.muted && this.ctx.state === 'running';
    },
    tone(freq, dur, { type = 'sine', vol = 0.25, at = 0, slide = 0, attack = 0.005 } = {}) {
      if (!this.ready()) return;
      const t = this.ctx.currentTime + at;
      const o = this.ctx.createOscillator();
      const g = this.ctx.createGain();
      o.type = type;
      o.frequency.setValueAtTime(freq, t);
      if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
      g.gain.setValueAtTime(0.0001, t);
      g.gain.exponentialRampToValueAtTime(vol, t + attack);
      g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
      o.connect(g).connect(this.out);
      o.start(t);
      o.stop(t + dur + 0.02);
    },
    noise(dur, { vol = 0.2, at = 0, freq = 2000, q = 1 } = {}) {
      if (!this.ready()) return;
      const t = this.ctx.currentTime + at;
      const len = Math.ceil(this.ctx.sampleRate * dur);
      const buf = this.ctx.createBuffer(1, len, this.ctx.sampleRate);
      const d = buf.getChannelData(0);
      for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
      const src = this.ctx.createBufferSource();
      src.buffer = buf;
      const f = this.ctx.createBiquadFilter();
      f.type = 'bandpass';
      f.frequency.value = freq;
      f.Q.value = q;
      const g = this.ctx.createGain();
      g.gain.value = vol;
      src.connect(f).connect(g).connect(this.out);
      src.start(t);
    },
    // Pentatonic steps so any drag sounds like a tune.
    blip(i) {
      const steps = [0, 2, 4, 7, 9];
      const semis = steps[i % 5] + 12 * Math.floor(i / 5);
      this.tone(440 * Math.pow(2, (semis + 3) / 12), 0.09, { type: 'triangle', vol: 0.18 });
    },
    good(len) {
      const notes = [0, 4, 7, 12, 16, 19, 24];
      const n = Math.min(notes.length, Math.max(3, len - 1));
      for (let k = 0; k < n; k++) {
        this.tone(523.25 * Math.pow(2, notes[k] / 12), 0.22, { type: 'triangle', vol: 0.2, at: k * 0.055 });
      }
    },
    bad() {
      this.tone(220, 0.16, { type: 'square', vol: 0.09, slide: 0.7 });
      this.tone(165, 0.24, { type: 'square', vol: 0.09, at: 0.12, slide: 0.6 });
    },
    meh() {
      this.tone(392, 0.1, { type: 'triangle', vol: 0.15 });
      this.tone(392, 0.12, { type: 'triangle', vol: 0.15, at: 0.13 });
    },
    pop() {
      this.tone(600, 0.08, { vol: 0.25, slide: 1.8 });
    },
    tick(urgent) {
      this.tone(urgent ? 1320 : 880, 0.04, { type: 'square', vol: 0.06 });
    },
    count() {
      this.tone(660, 0.18, { type: 'triangle', vol: 0.22 });
    },
    go() {
      [0, 4, 7, 12].forEach((s, k) => this.tone(523.25 * Math.pow(2, s / 12), 0.35, { type: 'triangle', vol: 0.18, at: k * 0.03 }));
    },
    rattle(dur) {
      for (let t = 0; t < dur; t += 0.045 + Math.random() * 0.05) {
        this.noise(0.05, { vol: 0.35, at: t, freq: 1800 + Math.random() * 2400, q: 4 });
      }
    },
    buzzer() {
      this.tone(196, 0.7, { type: 'sawtooth', vol: 0.12 });
      this.tone(233, 0.7, { type: 'sawtooth', vol: 0.1 });
    },
    whoosh() {
      this.noise(0.35, { vol: 0.25, freq: 900, q: 0.7 });
    },
    ding(len = 4) {
      const f = 660 * Math.pow(2, Math.min(12, (len - 3) * 2) / 12);
      this.tone(f, 0.4, { type: 'sine', vol: 0.22 });
      this.tone(f * 2, 0.25, { type: 'sine', vol: 0.06 });
    },
    fanfare() {
      const seq = [0, 4, 7, 12, 7, 12, 16];
      seq.forEach((s, k) => this.tone(392 * Math.pow(2, s / 12), k === seq.length - 1 ? 0.8 : 0.16, { type: 'triangle', vol: 0.2, at: k * 0.13 }));
    },
  });
  // iOS only lets audio start from certain gestures, so listen to all of them.
  ['pointerdown', 'touchend', 'click', 'keydown'].forEach((ev) => addEventListener(ev, () => Sound.unlock(), { passive: true }));

  W.buzz = (pattern) => {
    if (navigator.vibrate) navigator.vibrate(pattern);
  };

  // ------------------------------------------------------------ dice board

  W.tileHTML = (t) => (t === 'QU' ? '<span>Q<small>u</small></span>' : `<span>${t || ''}</span>`);

  // Builds n*n dice inside `board` (letters optional, for countdown blanks).
  W.buildBoard = function (board, n, tiles) {
    board.style.setProperty('--n', n);
    board.innerHTML = '';
    const dice = [];
    for (let i = 0; i < n * n; i++) {
      const d = document.createElement('div');
      d.className = 'die' + (tiles ? '' : ' blank');
      d.dataset.i = i;
      d.innerHTML = W.tileHTML(tiles && tiles[i]);
      d.style.setProperty('--d', `${(Math.random() * 0.25).toFixed(3)}s`);
      d.style.setProperty('--r', `${(Math.random() * 16 - 8).toFixed(1)}deg`);
      board.appendChild(d);
      dice.push(d);
    }
    const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
    svg.setAttribute('class', 'path');
    board.appendChild(svg);
    return dice;
  };

  W.setLetters = function (dice, tiles, roll) {
    dice.forEach((d, i) => {
      d.innerHTML = W.tileHTML(tiles[i]);
      d.classList.remove('blank');
      if (roll && !W.reducedMotion) {
        d.classList.remove('roll');
        void d.offsetWidth;
        d.classList.add('roll');
      }
    });
  };

  // Gap and padding shrink a little on big boards so tiles stay finger-sized.
  W.boardMetrics = (n) => {
    const gap = n <= 6 ? 0.12 : n <= 12 ? 0.1 : 0.08;
    return { gap, pad: 0.22 };
  };

  // Largest tile size that fits the board into w x h; sets CSS vars.
  W.fitBoard = function (board, n, w, h, maxTile = 140) {
    const { gap, pad } = W.boardMetrics(n);
    const units = n + (n - 1) * gap + 2 * pad;
    const t = Math.max(8, Math.min(maxTile, Math.floor(Math.min(w, h) / units)));
    board.style.setProperty('--t', `${t}px`);
    board.style.setProperty('--gap', `${(t * gap).toFixed(2)}px`);
    board.style.setProperty('--pad', `${(t * pad).toFixed(2)}px`);
    return t;
  };

  // Centre of die i in board-local pixels.
  W.dieCenter = function (board, n, i) {
    const t = parseFloat(board.style.getPropertyValue('--t'));
    const { gap, pad } = W.boardMetrics(n);
    const r = Math.floor(i / n);
    const c = i % n;
    return { x: t * pad + c * t * (1 + gap) + t / 2, y: t * pad + r * t * (1 + gap) + t / 2, t };
  };

  // The path sits beneath the dice, so it shows as chunky links in the gaps
  // and never covers a letter.
  W.drawPath = function (board, n, path, color = '#fff', opts = {}) {
    const svg = board.querySelector('svg.path');
    if (!svg) return;
    if (!path || path.length < 2) {
      svg.innerHTML = '';
      return;
    }
    const pts = path.map((i) => W.dieCenter(board, n, i));
    const t = pts[0].t;
    const coords = pts.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
    const width = Math.max(4, t * (opts.width || 0.36));
    svg.innerHTML = `<polyline points="${coords}" style="stroke:${color};stroke-width:${width}px" />`;
    if (opts.animate && !W.reducedMotion) {
      svg.querySelectorAll('polyline').forEach((pl) => {
        const len = pl.getTotalLength();
        pl.style.strokeDasharray = len;
        pl.style.strokeDashoffset = len;
        pl.getBoundingClientRect();
        pl.style.transition = `stroke-dashoffset ${opts.animate}ms ease-out`;
        pl.style.strokeDashoffset = 0;
      });
    }
  };

  W.adjacent = (a, b, n) => Math.abs(Math.floor(a / n) - Math.floor(b / n)) <= 1 && Math.abs((a % n) - (b % n)) <= 1;

  W.avatarHTML = (p, extra = '') =>
    `<span class="avatar ${extra}" style="--c:${p.color || '#fff'}"><span>${p.avatar || '🙂'}</span></span>`;

  W.logoHTML = (word = 'WOBBLE') => [...word].map((ch) => `<span class="die"><span>${ch}</span></span>`).join('');

  // ------------------------------------------------------------ confetti

  W.confetti = function (amount = 160, origin) {
    if (W.reducedMotion) return;
    const c = document.createElement('canvas');
    c.className = 'confetti';
    const dpr = Math.min(2, devicePixelRatio || 1);
    c.width = innerWidth * dpr;
    c.height = innerHeight * dpr;
    document.body.appendChild(c);
    const ctx = c.getContext('2d');
    ctx.scale(dpr, dpr);
    const colors = ['#ffc93c', '#ff5da2', '#34e0a1', '#4dd8ff', '#fff7e8', '#ff8a3d', '#c9a7ff'];
    const ox = origin ? origin.x : innerWidth / 2;
    const oy = origin ? origin.y : innerHeight * 0.35;
    const parts = Array.from({ length: amount }, () => {
      const a = Math.random() * Math.PI * 2;
      const v = 6 + Math.random() * 10;
      return {
        x: ox,
        y: oy,
        vx: Math.cos(a) * v,
        vy: Math.sin(a) * v - 7,
        w: 6 + Math.random() * 8,
        h: 8 + Math.random() * 10,
        r: Math.random() * Math.PI,
        vr: (Math.random() - 0.5) * 0.4,
        color: colors[(Math.random() * colors.length) | 0],
      };
    });
    const start = performance.now();
    (function frame(now) {
      const age = now - start;
      ctx.clearRect(0, 0, innerWidth, innerHeight);
      for (const p of parts) {
        p.vy += 0.35;
        p.vx *= 0.985;
        p.x += p.vx;
        p.y += p.vy;
        p.r += p.vr;
        ctx.save();
        ctx.translate(p.x, p.y);
        ctx.rotate(p.r);
        ctx.globalAlpha = Math.max(0, 1 - age / 3200);
        ctx.fillStyle = p.color;
        ctx.fillRect(-p.w / 2, -p.h / 2, p.w, p.h * Math.abs(Math.cos(p.r * 2)));
        ctx.restore();
      }
      if (age < 3200) requestAnimationFrame(frame);
      else c.remove();
    })(start);
  };
})();
