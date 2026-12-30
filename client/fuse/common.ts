/* Shared by Fuse's big screen and phones: DOM helpers, connection, clock, sound, the bomb, confetti. */
import '@fontsource/baloo-2/latin-600.css';
import '@fontsource/baloo-2/latin-700.css';
import '@fontsource/baloo-2/latin-800.css';
import '@fontsource/bagel-fat-one/latin-400.css';
import type { Award, FuseClientMessage, FuseServerMessage } from '../../src/game/fuse/messages';
import type { PartyRole } from '../../src/game/protocol';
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

/** Replays a CSS animation class on an element. */
export function replay(element: Element, className: string): void {
  element.classList.remove(className);
  void (element as HTMLElement).offsetWidth;
  element.classList.add(className);
}

export function ordinal(n: number): string {
  const s = ['th', 'st', 'nd', 'rd'];
  const v = n % 100;
  return n + (s[(v - 20) % 10] || s[v] || s[0]);
}

/**
 * A word in letter spans, with the prompt's letters lit. The word is letters only (the game
 * cleans every word), but it still goes through esc().
 */
export function wordHTML(word: string, prompt: string): string {
  const at = prompt ? word.indexOf(prompt) : -1;
  if (at < 0) return esc(word.toUpperCase());
  return (
    esc(word.slice(0, at).toUpperCase()) +
    `<mark>${esc(prompt.toUpperCase())}</mark>` +
    esc(word.slice(at + prompt.length).toUpperCase())
  );
}

// ---------------------------------------------------------------- clock

const clock = new GameClock();
/** The game's clock, so every screen counts down together. */
export const now = (): number => clock.now();

// ---------------------------------------------------------------- connection

export interface FuseHandlers extends Omit<PartyConnectionHandlers, 'onMessage'> {
  onMessage(message: FuseServerMessage): void;
}

export interface FuseConnection extends Omit<PartyConnection, 'send'> {
  /** Sends a message to the game. Returns false if the connection isn't up. */
  send(message: FuseClientMessage): boolean;
}

/**
 * Connects this page to a Fuse game. The page enters a game by its code (see
 * client/party/connection.ts), and says hello to it in onEntered, after connecting and after every
 * reconnect.
 */
export function connect(role: PartyRole, handlers: FuseHandlers): FuseConnection {
  return connectParty(role, {
    ...handlers,
    onEntered(party) {
      clock.reset();
      handlers.onEntered(party);
    },
    onMessage(data) {
      if (!data || typeof data !== 'object') return;
      const message = data as FuseServerMessage;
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
  type?: BiquadFilterType;
}

class Sound {
  ctx: AudioContext | null = null;
  private out: GainNode | null = null;
  muted = (() => {
    try {
      return localStorage.getItem('fuse.muted') === '1';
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
      localStorage.setItem('fuse.muted', m ? '1' : '0');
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

  noise(
    dur: number,
    { vol = 0.2, at = 0, freq = 2000, q = 1, type = 'bandpass' }: NoiseOptions = {}
  ): void {
    const { ctx, out } = this;
    if (!ctx || !out || !this.ready()) return;
    const t = ctx.currentTime + at;
    const len = Math.ceil(ctx.sampleRate * dur);
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len) ** 2;
    const src = ctx.createBufferSource();
    src.buffer = buf;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    f.Q.value = q;
    const g = ctx.createGain();
    g.gain.value = vol;
    src.connect(f).connect(g).connect(out);
    src.start(t);
  }

  /** A key on the phone's keyboard. */
  key(): void {
    this.tone(1400 + Math.random() * 300, 0.03, { type: 'triangle', vol: 0.08 });
  }

  /** The bomb's clock: alternate tick and tock. */
  tick(tock: boolean): void {
    this.tone(tock ? 620 : 900, 0.05, { type: 'square', vol: 0.05 });
    this.noise(0.03, { vol: 0.08, freq: tock ? 2500 : 3800, q: 6 });
  }

  /** The fuse fizzing. */
  fizz(): void {
    this.noise(0.5, { vol: 0.05, freq: 6000, q: 0.6, type: 'highpass' });
  }

  /** A word passes the bomb: brighter for longer words. */
  good(len: number): void {
    const notes = [0, 4, 7, 12, 16, 19];
    const n = Math.min(notes.length, Math.max(3, len - 2));
    for (let k = 0; k < n; k++) {
      this.tone(587.33 * Math.pow(2, notes[k] / 12), 0.18, {
        type: 'triangle',
        vol: 0.18,
        at: k * 0.05,
      });
    }
  }

  bad(): void {
    this.tone(220, 0.14, { type: 'square', vol: 0.08, slide: 0.7 });
    this.tone(165, 0.2, { type: 'square', vol: 0.08, at: 0.1, slide: 0.6 });
  }

  whoosh(): void {
    this.noise(0.3, { vol: 0.18, freq: 1200, q: 0.8 });
  }

  boom(): void {
    this.noise(1.6, { vol: 0.9, freq: 900, q: 0.4, type: 'lowpass' });
    this.noise(0.4, { vol: 0.5, freq: 3000, q: 0.5 });
    this.tone(110, 0.9, { type: 'sine', vol: 0.6, slide: 0.35 });
    this.tone(55, 1.2, { type: 'triangle', vol: 0.4, slide: 0.6 });
  }

  /** A life lost: a sad slide down, and a low thud as well when it was the last one. */
  lose(out = false): void {
    [392, 370, 349].forEach((f, k) =>
      this.tone(f, k === 2 ? 0.6 : 0.24, {
        type: 'triangle',
        vol: 0.2,
        at: k * 0.26,
        slide: k === 2 ? 0.75 : 0.97,
      })
    );
    if (out) this.tone(98, 0.9, { type: 'sine', vol: 0.4, at: 0.78, slide: 0.5 });
  }

  /** A life earned from the bonus letters. */
  life(): void {
    [0, 7, 12, 16, 19, 24].forEach((s, k) =>
      this.tone(659.25 * Math.pow(2, s / 12), 0.25, { type: 'sine', vol: 0.16, at: k * 0.07 })
    );
  }

  pop(): void {
    this.tone(600, 0.08, { vol: 0.2, slide: 1.8 });
  }

  count(): void {
    this.tone(660, 0.18, { type: 'triangle', vol: 0.22 });
  }

  go(): void {
    [0, 4, 7, 12].forEach((s, k) =>
      this.tone(523.25 * Math.pow(2, s / 12), 0.35, { type: 'triangle', vol: 0.18, at: k * 0.03 })
    );
  }

  /** Your turn, on a phone. */
  yours(): void {
    this.tone(880, 0.1, { type: 'triangle', vol: 0.2 });
    this.tone(1175, 0.16, { type: 'triangle', vol: 0.2, at: 0.09 });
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

// ---------------------------------------------------------------- drawings

/**
 * A player's buddy in their colour. Both are interpolated unescaped only because the game accepts
 * just its own emoji and assigns colours itself.
 */
export const avatarHTML = (p: { color?: string; avatar?: string }, extra = ''): string =>
  `<span class="avatar ${extra}" style="--c:${p.color || '#fff'}"><span>${p.avatar || '🙂'}</span></span>`;

const HEART =
  'M12 21 C2 14 0 8 4 4.5 C7.5 1.5 11 3.5 12 6 C13 3.5 16.5 1.5 20 4.5 C24 8 22 14 12 21 Z';

/** `count` hearts, the first `full` of them full. */
export function heartsHTML(full: number, count: number): string {
  let out = '';
  for (let i = 0; i < count; i++) {
    out += `<svg class="heart ${i < full ? 'full' : 'empty'}" viewBox="0 0 24 24" aria-hidden="true"><path d="${HEART}"/></svg>`;
  }
  return out;
}

/** Hearts for a life just lost: `left` full, then the one that's going, then any empty. */
export function lostHeartsHTML(left: number, max: number): string {
  return heartsHTML(left, Math.max(max, left + 1)).replace(
    /class="heart empty"/,
    'class="heart full lost"'
  );
}

/**
 * The bomb: an ink-black ball with a glint, a cap, and a fuse with a spark on the end. The
 * spark and fuse animate in CSS (common.css), and stop under reduced motion.
 */
export const BOMB_SVG = `<svg class="bomb-art" viewBox="0 0 200 200" aria-hidden="true">
  <path class="fuse-cord" d="M112 40 C118 16 146 10 160 26" fill="none" stroke-linecap="round"/>
  <g transform="translate(162 26)"><g class="spark">
    <path d="M0 -20 L5 -6 L19 -8 L8 2 L14 15 L0 7 L-14 15 L-8 2 L-19 -8 L-5 -6 Z"/>
    <circle r="5"/>
  </g></g>
  <rect class="cap" x="80" y="36" width="40" height="26" rx="7" transform="rotate(10 100 49)"/>
  <circle class="body" cx="100" cy="120" r="70"/>
  <ellipse class="glint" cx="68" cy="88" rx="16" ry="10" transform="rotate(-35 68 88)"/>
</svg>`;

/** The burst when the bomb goes off. */
export const BURST_SVG = `<svg class="burst-art" viewBox="-100 -100 200 200" aria-hidden="true">
  <path class="b1" d="M0 -96 L18 -40 L74 -66 L44 -14 L96 4 L42 22 L66 78 L12 44 L-10 96 L-22 42 L-78 70 L-46 14 L-96 -8 L-42 -24 L-66 -78 L-14 -42 Z"/>
  <path class="b2" d="M0 -62 L12 -26 L48 -42 L28 -8 L62 4 L26 14 L42 50 L8 28 L-6 62 L-14 26 L-50 44 L-30 8 L-62 -6 L-28 -16 L-42 -50 L-10 -28 Z"/>
</svg>`;

/** The logo: the bomb, and Fuse in display type. */
export const logoHTML = (): string =>
  `<span class="logo-bomb">${BOMB_SVG}</span><span class="logo-word">Fuse</span>`;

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
  const colors = ['#ffc93c', '#ff6fb5', '#3ae3a4', '#4dd8ff', '#fff5e6', '#ff8a3d', '#c9a7ff'];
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

/** Says why a word was turned down, in a few words. */
/** Seconds, to a tenth: "0.3 s". */
const seconds = (ms: number): string => (ms < 100 ? 'under 0.1 s' : `${(ms / 1000).toFixed(1)} s`);

/**
 * How a highlight of the match reads: its title, the big part (a word, as HTML, or a count) and a
 * line saying what it means. Whose it is goes with it, as each screen sees fit.
 */
export function awardParts(award: Award): { title: string; big: string; detail: string } {
  const word = wordHTML(award.word, award.prompt);
  switch (award.kind) {
    case 'closest':
      return { title: 'Closest shave', big: word, detail: `${seconds(award.value)} to spare` };
    case 'quickest':
      return { title: 'Quickest draw', big: word, detail: `in ${seconds(award.value)}` };
    case 'hardest':
      return {
        title: 'Hardest letters',
        big: word,
        detail: `${award.prompt.toUpperCase()} is in ${award.value.toLocaleString('en-GB')} words`,
      };
    case 'heckled':
      return {
        title: 'Most heckled',
        big: `${award.value} reactions`,
        detail: 'while holding the bomb',
      };
  }
}

export function verdictText(result: string, prompt: string): string {
  const letters = prompt.toUpperCase();
  switch (result) {
    case 'noprompt':
      return `Needs ${letters}`;
    case 'short':
      return `Longer than ${letters}`;
    case 'invalid':
      return 'Not in the dictionary';
    case 'used':
      return 'Already played';
    default:
      return '';
  }
}
