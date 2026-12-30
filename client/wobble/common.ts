/* Shared client helpers: connection, clock, sound, dice board, confetti. */
import '@fontsource/baloo-2/latin-500.css';
import '@fontsource/baloo-2/latin-600.css';
import '@fontsource/baloo-2/latin-700.css';
import '@fontsource/baloo-2/latin-800.css';
import '@fontsource/bagel-fat-one/latin-400.css';
import type { PartyRole } from '../../src/game/protocol';
import type { WobbleClientMessage, WobbleServerMessage } from '../../src/game/wobble/messages';
import { GameClock } from '../party/clock';
import { connectParty } from '../party/connection';
import type { PartyConnection, PartyConnectionHandlers } from '../party/connection';

// ---------------------------------------------------------------- DOM

/** The element matching a selector, which the page must have. */
export function $<T extends Element = HTMLElement>(
  selector: string,
  root: ParentNode = document
): T {
  const found = root.querySelector<T>(selector);
  if (!found) throw new Error(`Missing ${selector}`);
  return found;
}

export const $$ = <T extends Element = HTMLElement>(
  selector: string,
  root: ParentNode = document
): T[] => [...root.querySelectorAll<T>(selector)];

const ENTITIES: Record<string, string> = {
  '&': '&amp;',
  '<': '&lt;',
  '>': '&gt;',
  '"': '&quot;',
  "'": '&#39;',
};

/** Escapes text for an HTML template. Every name from a player goes through this or textContent. */
export const esc = (text: unknown): string => String(text).replace(/[&<>"']/g, c => ENTITIES[c]);

export const reducedMotion = matchMedia('(prefers-reduced-motion: reduce)').matches;

/** Makes the browser lay out now, so a CSS animation class removed and added again replays. */
export function reflow(element: HTMLElement): void {
  void element.offsetWidth;
}

// ---------------------------------------------------------------- clock

const clock = new GameClock();
/** The game's clock, so every screen counts down together. */
export const now = (): number => clock.now();

export function fmtTime(ms: number): string {
  const s = Math.max(0, Math.ceil(ms / 1000));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

export const fmtDuration = (sec: number): string =>
  sec < 60 ? `${sec} sec` : sec % 60 ? `${Math.floor(sec / 60)}m ${sec % 60}s` : `${sec / 60} min`;

const NUMBER_WORDS = [
  'zero',
  'one',
  'two',
  'three',
  'four',
  'five',
  'six',
  'seven',
  'eight',
  'nine',
  'ten',
  'eleven',
  'twelve',
  'thirteen',
  'fourteen',
  'fifteen',
  'sixteen',
];
export const lenName = (len: number): string =>
  `${(NUMBER_WORDS[len] ?? String(len)).replace(/^./, c => c.toUpperCase())}-letter words`;

export function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

// ---------------------------------------------------------------- connection

export interface WobbleHandlers extends Omit<PartyConnectionHandlers, 'onMessage'> {
  onMessage(message: WobbleServerMessage): void;
}

export interface WobbleConnection extends Omit<PartyConnection, 'send'> {
  /** Sends a message to the game. Returns false if the connection isn't up. */
  send(message: WobbleClientMessage): boolean;
}

/**
 * Connects this page to a Wobble game. The page enters a game by its code (see
 * client/party/connection.ts), and says hello to it in onEntered, after connecting and after every
 * reconnect.
 */
export function connect(role: PartyRole, handlers: WobbleHandlers): WobbleConnection {
  return connectParty(role, {
    ...handlers,
    onEntered(party) {
      clock.reset();
      handlers.onEntered(party);
    },
    onMessage(data) {
      if (!data || typeof data !== 'object') return;
      const message = data as WobbleServerMessage;
      if ('now' in message) clock.sync(message.now);
      handlers.onMessage(message);
    },
  });
}

export const partyCodeFromUrl = (): string =>
  (new URLSearchParams(location.search).get('code') || '').toUpperCase().replace(/[^A-Z]/g, '');

/** Puts the code in the address bar, so a reload goes back to the same game. */
export function rememberCodeInUrl(code: string | null): void {
  const url = new URL(location.href);
  if (code) url.searchParams.set('code', code);
  else url.searchParams.delete('code');
  url.searchParams.delete('name');
  history.replaceState(null, '', url);
}

// ---------------------------------------------------------------- sound
// Everything is synthesised; no audio files to load.

interface ToneOptions {
  type?: OscillatorType;
  vol?: number;
  at?: number;
  slide?: number;
  attack?: number;
}

interface NoiseOptions {
  vol?: number;
  at?: number;
  freq?: number;
  q?: number;
}

class Sound {
  ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  muted = (() => {
    try {
      return localStorage.getItem('wobble.muted') === '1';
    } catch {
      return false;
    }
  })();

  unlock(): void {
    if (!this.ctx) {
      const AC =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!AC) return;
      this.ctx = new AC();
      this.out = this.ctx.createGain();
      this.out.gain.value = 0.55;
      this.out.connect(this.ctx.destination);
    }
    if (this.ctx.state === 'suspended') void this.ctx.resume();
  }

  setMuted(m: boolean): void {
    this.muted = m;
    try {
      localStorage.setItem('wobble.muted', m ? '1' : '0');
    } catch {
      /* storage unavailable; the choice just isn't remembered */
    }
  }

  ready(): boolean {
    return !!this.ctx && !this.muted && this.ctx.state === 'running';
  }

  tone(
    freq: number,
    dur: number,
    { type = 'sine', vol = 0.25, at = 0, slide = 0, attack = 0.005 }: ToneOptions = {}
  ): void {
    const { ctx, out } = this;
    if (!ctx || !out || !this.ready()) return;
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator();
    const g = ctx.createGain();
    o.type = type;
    o.frequency.setValueAtTime(freq, t);
    if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(vol, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  noise(dur: number, { vol = 0.2, at = 0, freq = 2000, q = 1 }: NoiseOptions = {}): void {
    const { ctx, out } = this;
    if (!ctx || !out || !this.ready()) return;
    const t = ctx.currentTime + at;
    const len = Math.ceil(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = 'bandpass';
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.value = vol;
    src.connect(f).connect(g).connect(out);
    src.start(t);
  }

  /** Pentatonic steps so any drag sounds like a tune. */
  blip(i: number): void {
    const steps = [0, 2, 4, 7, 9];
    const semis = steps[i % 5] + 12 * Math.floor(i / 5);
    this.tone(440 * Math.pow(2, (semis + 3) / 12), 0.09, { type: 'triangle', vol: 0.18 });
  }

  good(len: number): void {
    const notes = [0, 4, 7, 12, 16, 19, 24];
    const n = Math.min(notes.length, Math.max(3, len - 1));
    for (let k = 0; k < n; k++) {
      this.tone(523.25 * Math.pow(2, notes[k] / 12), 0.22, {
        type: 'triangle',
        vol: 0.2,
        at: k * 0.055,
      });
    }
  }

  bad(): void {
    this.tone(220, 0.16, { type: 'square', vol: 0.09, slide: 0.7 });
    this.tone(165, 0.24, { type: 'square', vol: 0.09, at: 0.12, slide: 0.6 });
  }

  meh(): void {
    this.tone(392, 0.1, { type: 'triangle', vol: 0.15 });
    this.tone(392, 0.12, { type: 'triangle', vol: 0.15, at: 0.13 });
  }

  pop(): void {
    this.tone(600, 0.08, { vol: 0.25, slide: 1.8 });
  }

  tick(urgent: boolean): void {
    this.tone(urgent ? 1320 : 880, 0.04, { type: 'square', vol: 0.06 });
  }

  count(): void {
    this.tone(660, 0.18, { type: 'triangle', vol: 0.22 });
  }

  go(): void {
    [0, 4, 7, 12].forEach((s, k) =>
      this.tone(523.25 * Math.pow(2, s / 12), 0.35, { type: 'triangle', vol: 0.18, at: k * 0.03 })
    );
  }

  rattle(dur: number): void {
    for (let t = 0; t < dur; t += 0.045 + Math.random() * 0.05) {
      this.noise(0.05, { vol: 0.35, at: t, freq: 1800 + Math.random() * 2400, q: 4 });
    }
  }

  buzzer(): void {
    this.tone(196, 0.7, { type: 'sawtooth', vol: 0.12 });
    this.tone(233, 0.7, { type: 'sawtooth', vol: 0.1 });
  }

  whoosh(): void {
    this.noise(0.35, { vol: 0.25, freq: 900, q: 0.7 });
  }

  ding(len = 4): void {
    const f = 660 * Math.pow(2, Math.min(12, (len - 3) * 2) / 12);
    this.tone(f, 0.4, { type: 'sine', vol: 0.22 });
    this.tone(f * 2, 0.25, { type: 'sine', vol: 0.06 });
  }

  fanfare(): void {
    const seq = [0, 4, 7, 12, 7, 12, 16];
    seq.forEach((s, k) =>
      this.tone(392 * Math.pow(2, s / 12), k === seq.length - 1 ? 0.8 : 0.16, {
        type: 'triangle',
        vol: 0.2,
        at: k * 0.13,
      })
    );
  }
}

export const sound = new Sound();
// iOS only lets audio start from certain gestures, so listen to all of them.
for (const ev of ['pointerdown', 'touchend', 'click', 'keydown']) {
  addEventListener(ev, () => sound.unlock(), { passive: true });
}

/** A short buzz on phones that can. */
export function buzz(pattern: number | number[]): void {
  if (navigator.vibrate) navigator.vibrate(pattern);
}

// ---------------------------------------------------------------- dice board

/** A die's face. Tiles come from the game's own dice, never from players. */
export const tileHTML = (t: string | null | undefined): string =>
  t === 'QU' ? '<span>Q<small>u</small></span>' : `<span>${t || ''}</span>`;

/** Builds n*n dice inside `board` (letters optional, for countdown blanks). */
export function buildBoard(board: HTMLElement, n: number, tiles: string[] | null): HTMLElement[] {
  board.style.setProperty('--n', String(n));
  board.innerHTML = '';
  const dice: HTMLElement[] = [];
  for (let i = 0; i < n * n; i++) {
    const d = document.createElement('div');
    d.className = 'die' + (tiles ? '' : ' blank');
    d.dataset.i = String(i);
    d.innerHTML = tileHTML(tiles && tiles[i]);
    d.style.setProperty('--d', `${(Math.random() * 0.25).toFixed(3)}s`);
    d.style.setProperty('--r', `${(Math.random() * 16 - 8).toFixed(1)}deg`);
    board.appendChild(d);
    dice.push(d);
  }
  const svg = document.createElementNS('http://www.w3.org/2000/svg', 'svg');
  svg.setAttribute('class', 'path');
  board.appendChild(svg);
  return dice;
}

export function setLetters(dice: HTMLElement[], tiles: string[], roll: boolean): void {
  dice.forEach((d, i) => {
    d.innerHTML = tileHTML(tiles[i]);
    d.classList.remove('blank');
    if (roll && !reducedMotion) {
      d.classList.remove('roll');
      reflow(d);
      d.classList.add('roll');
    }
  });
}

/** Gap and padding shrink a little on big boards so tiles stay finger-sized. */
export function boardMetrics(n: number): { gap: number; pad: number } {
  const gap = n <= 6 ? 0.12 : n <= 12 ? 0.1 : 0.08;
  return { gap, pad: 0.22 };
}

/** Largest tile size that fits the board into w x h; sets CSS vars. */
export function fitBoard(
  board: HTMLElement,
  n: number,
  w: number,
  h: number,
  maxTile = 140
): number {
  const { gap, pad } = boardMetrics(n);
  const units = n + (n - 1) * gap + 2 * pad;
  const t = Math.max(8, Math.min(maxTile, Math.floor(Math.min(w, h) / units)));
  board.style.setProperty('--t', `${t}px`);
  board.style.setProperty('--gap', `${(t * gap).toFixed(2)}px`);
  board.style.setProperty('--pad', `${(t * pad).toFixed(2)}px`);
  return t;
}

/** Centre of die i in board-local pixels. */
export function dieCenter(
  board: HTMLElement,
  n: number,
  i: number
): { x: number; y: number; t: number } {
  const t = parseFloat(board.style.getPropertyValue('--t'));
  const { gap, pad } = boardMetrics(n);
  const r = Math.floor(i / n);
  const c = i % n;
  return { x: t * pad + c * t * (1 + gap) + t / 2, y: t * pad + r * t * (1 + gap) + t / 2, t };
}

export interface PathOptions {
  /** Stroke width as a fraction of a die. */
  width?: number;
  /** Draws the path on over this many ms. */
  animate?: number;
}

let pathMasks = 0;

/**
 * The parts of the dice the path has to stay off: the faces it joins, and the ones it squeezes
 * between on a diagonal. The faces it joins leave out the shaded lip along the bottom, so the path
 * runs right up to the face.
 */
function pathCutouts(board: HTMLElement, n: number, path: readonly number[]): string {
  const joined = new Set(path);
  const beside = new Set<number>();
  path.slice(1).forEach((to, k) => {
    const from = path[k];
    for (const i of [Math.floor(from / n) * n + (to % n), Math.floor(to / n) * n + (from % n)])
      if (!joined.has(i)) beside.add(i);
  });
  const cut = (i: number, top: number, bottom: number) => {
    const { x, y, t } = dieCenter(board, n, i);
    // A hair smaller than the die, so no gap shows between it and the path.
    const inset = 0.5;
    const w = t - inset * 2;
    const h = t * (bottom - top) - inset * 2;
    return `<rect x="${(x - t / 2 + inset).toFixed(1)}" y="${(y - t / 2 + t * top + inset).toFixed(1)}" width="${w.toFixed(1)}" height="${h.toFixed(1)}" rx="${(t * 0.24).toFixed(1)}" />`;
  };
  // A pressed die has sunk by 0.05 of its size, and has a thinner lip than a raised one (.die.on).
  const dice = board.querySelectorAll('.die');
  const joinedCuts = [...joined].map(i =>
    dice[i]?.classList.contains('on') ? cut(i, 0.05, 1) : cut(i, 0, 0.91)
  );
  return [...joinedCuts, ...[...beside].map(i => cut(i, 0, 1))].join('');
}

/**
 * The path is drawn over the dice's shadows but cut away from their faces, so it shows as chunky
 * links in the gaps and never covers a letter. Mark the dice `on` before calling this.
 */
export function drawPath(
  board: HTMLElement,
  n: number,
  path: readonly number[] | null,
  color = '#fff',
  opts: PathOptions = {}
): void {
  const svg = board.querySelector('svg.path');
  if (!svg) return;
  if (!path || path.length < 2) {
    svg.innerHTML = '';
    return;
  }
  const pts = path.map(i => dieCenter(board, n, i));
  const t = pts[0].t;
  const coords = pts.map(p => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join(' ');
  const width = Math.max(4, t * (opts.width || 0.36));
  pathMasks += 1;
  const id = `path-mask-${pathMasks}`;
  const { gap, pad } = boardMetrics(n);
  const size = (t * (n + (n - 1) * gap + 2 * pad)).toFixed(1);
  const area = `x="0" y="0" width="${size}" height="${size}"`;
  svg.innerHTML =
    `<mask id="${id}" maskUnits="userSpaceOnUse" ${area}><rect ${area} fill="#fff" />` +
    `<g fill="#000">${pathCutouts(board, n, path)}</g></mask>` +
    `<g mask="url(#${id})"><polyline points="${coords}" style="stroke:${color};stroke-width:${width}px" /></g>`;
  if (opts.animate && !reducedMotion) {
    svg.querySelectorAll('polyline').forEach(pl => {
      const len = pl.getTotalLength();
      pl.style.strokeDasharray = String(len);
      pl.style.strokeDashoffset = String(len);
      pl.getBoundingClientRect();
      pl.style.transition = `stroke-dashoffset ${opts.animate}ms ease-out`;
      pl.style.strokeDashoffset = '0';
    });
  }
}

export const adjacent = (a: number, b: number, n: number): boolean =>
  Math.abs(Math.floor(a / n) - Math.floor(b / n)) <= 1 && Math.abs((a % n) - (b % n)) <= 1;

/**
 * A player's buddy in their colour. Both are interpolated unescaped only because the game accepts
 * just its own emoji and assigns colours itself.
 */
export const avatarHTML = (p: { color?: string; avatar?: string }, extra = ''): string =>
  `<span class="avatar ${extra}" style="--c:${p.color || '#fff'}"><span>${p.avatar || '🙂'}</span></span>`;

export const logoHTML = (word = 'WOBBLE'): string =>
  [...word].map(ch => `<span class="die"><span>${ch}</span></span>`).join('');

// ---------------------------------------------------------------- confetti

interface Bit {
  x: number;
  y: number;
  vx: number;
  vy: number;
  w: number;
  h: number;
  r: number;
  vr: number;
  color: string;
}

export function confetti(amount = 160, origin?: { x: number; y: number }): void {
  if (reducedMotion) return;
  const c = document.createElement('canvas');
  c.className = 'confetti';
  const dpr = Math.min(2, devicePixelRatio || 1);
  c.width = innerWidth * dpr;
  c.height = innerHeight * dpr;
  const ctx = c.getContext('2d');
  if (!ctx) return;
  document.body.appendChild(c);
  ctx.scale(dpr, dpr);
  const colors = ['#ffc93c', '#ff5da2', '#34e0a1', '#4dd8ff', '#fff7e8', '#ff8a3d', '#c9a7ff'];
  const ox = origin ? origin.x : innerWidth / 2;
  const oy = origin ? origin.y : innerHeight * 0.35;
  const parts = Array.from({ length: amount }, (): Bit => {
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
  const frame = (time: number): void => {
    const age = time - start;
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
  };
  frame(start);
}
