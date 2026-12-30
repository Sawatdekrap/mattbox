/* Shared by Slapdash's big screen and phones: DOM helpers, connection, clock, sound, the icons. */
import '@fontsource/baloo-2/latin-600.css';
import '@fontsource/baloo-2/latin-700.css';
import '@fontsource/baloo-2/latin-800.css';
import '@fontsource/bagel-fat-one/latin-400.css';
import type {
  ModeId,
  SlapdashClientMessage,
  SlapdashServerMessage,
} from '../../src/game/slapdash/messages';
import { ECHO_LIVES, LOOKS } from '../../src/game/slapdash/shared';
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

// ---------------------------------------------------------------- clock

const clock = new GameClock();
/** The game's clock, so every screen counts down together. */
export const now = (): number => clock.now();

// ---------------------------------------------------------------- connection

export interface SlapdashHandlers extends Omit<PartyConnectionHandlers, 'onMessage'> {
  onMessage(message: SlapdashServerMessage): void;
}

export interface SlapdashConnection extends Omit<PartyConnection, 'send'> {
  /** Sends a message to the game. Returns false if the connection isn't up. */
  send(message: SlapdashClientMessage): boolean;
}

/**
 * Connects this page to a Slapdash game. The page enters a game by its code (see
 * client/party/connection.ts), and says hello to it in onEntered, after connecting and after every
 * reconnect.
 */
export function connect(role: PartyRole, handlers: SlapdashHandlers): SlapdashConnection {
  return connectParty(role, {
    ...handlers,
    onEntered(party) {
      clock.reset();
      handlers.onEntered(party);
    },
    onMessage(data) {
      if (!data || typeof data !== 'object') return;
      const message = data as SlapdashServerMessage;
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
  // Keeps the state, which says whether this entry is the back button's (guard.ts).
  history.replaceState(history.state, '', url);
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
      return localStorage.getItem('slapdash.muted') === '1';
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
      localStorage.setItem('slapdash.muted', m ? '1' : '0');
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

  /** A pad's note, from low to high up a five-note scale. */
  note(index: number, long = false): void {
    const scale = [0, 2, 4, 7, 9];
    const step = index % 10;
    const semitones = scale[step % 5] + 12 * Math.floor(step / 5);
    const freq = 329.63 * Math.pow(2, semitones / 12);
    this.tone(freq, long ? 0.45 : 0.3, { type: 'triangle', vol: 0.3 });
    this.tone(freq * 2, 0.15, { type: 'sine', vol: 0.08 });
  }

  /** An icon slapped. Each look has its own pitch. */
  slap(look: number): void {
    this.noise(0.05, { vol: 0.25, freq: 1800, q: 0.8 });
    this.tone(440 * Math.pow(2, (look % 12) / 12), 0.12, {
      type: 'triangle',
      vol: 0.22,
      slide: 1.5,
    });
  }

  bad(): void {
    this.tone(220, 0.14, { type: 'square', vol: 0.08, slide: 0.7 });
    this.tone(165, 0.2, { type: 'square', vol: 0.08, at: 0.1, slide: 0.6 });
  }

  good(at = 0): void {
    [0, 4, 7, 12].forEach((s, k) =>
      this.tone(523.25 * Math.pow(2, s / 12), 0.2, {
        type: 'triangle',
        vol: 0.16,
        at: at + k * 0.06,
      })
    );
  }

  /** The team got one wrong: a game show's two-blast buzzer. */
  wrong(): void {
    for (const [at, dur] of [
      [0, 0.2],
      [0.26, 0.55],
    ]) {
      this.tone(147, dur, { type: 'sawtooth', vol: 0.2, at });
      this.tone(156, dur, { type: 'square', vol: 0.12, at });
    }
  }

  /** Someone's out: wup, wup, wuuup, on a muted trombone. */
  lose(): void {
    this.wup(311, 0.26, 0);
    this.wup(294, 0.26, 0.3);
    this.wup(277, 0.75, 0.6);
  }

  /** One sagging brass note. The filter opening and closing is what says "wup". */
  private wup(freq: number, dur: number, at: number): void {
    const { ctx, out } = this;
    if (!ctx || !out || !this.ready()) return;
    const t = ctx.currentTime + at;
    const o = ctx.createOscillator();
    const f = ctx.createBiquadFilter();
    const g = ctx.createGain();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(freq, t);
    o.frequency.exponentialRampToValueAtTime(freq * 0.88, t + dur);
    f.type = 'lowpass';
    f.Q.value = 4;
    f.frequency.setValueAtTime(250, t);
    f.frequency.exponentialRampToValueAtTime(1500, t + 0.09);
    f.frequency.exponentialRampToValueAtTime(250, t + dur);
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(0.3, t + 0.03);
    g.gain.setValueAtTime(0.3, t + dur * 0.6);
    g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
    o.connect(f).connect(g).connect(out);
    o.start(t);
    o.stop(t + dur + 0.02);
  }

  /** Every icon at once. */
  flash(): void {
    this.noise(0.25, { vol: 0.35, freq: 2600, q: 0.6 });
    [0, 7, 12].forEach(s =>
      this.tone(587.33 * Math.pow(2, s / 12), 0.4, { type: 'square', vol: 0.06 })
    );
  }

  /** A heartbeat, for the wait. */
  thump(): void {
    this.tone(70, 0.16, { type: 'sine', vol: 0.5, slide: 0.6 });
    this.tone(62, 0.18, { type: 'sine', vol: 0.35, at: 0.2, slide: 0.6 });
  }

  tick(): void {
    this.tone(880, 0.06, { type: 'square', vol: 0.06 });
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

// ---------------------------------------------------------------- the icons

/**
 * The 24 icons, on a 100-unit square. One flat colour, with details cut out of it (`cut`, in the
 * tile's own background), so they read upside down and from across a table.
 */
const ICONS: Record<string, string> = {
  star: '<path d="M50 6 L63 36 L95 39 L71 60 L78 92 L50 75 L22 92 L29 60 L5 39 L37 36 Z"/>',
  drop: '<path d="M50 5 C66 30 82 46 82 64 A32 32 0 0 1 18 64 C18 46 34 30 50 5 Z"/>',
  bolt: '<path d="M60 4 L18 56 H44 L36 96 L82 40 H55 Z"/>',
  moon: '<path d="M62 8 A44 44 0 1 0 93 66 A36 36 0 0 1 62 8 Z"/>',
  leaf: '<path d="M90 10 C40 8 10 34 14 72 C15 80 18 84 18 84 C60 96 94 66 90 10 Z"/><path class="cut-line" d="M10 92 C30 66 48 48 68 34"/>',
  fish: '<path d="M6 50 C22 22 54 20 72 44 L95 24 V76 L72 56 C54 80 22 78 6 50 Z"/><circle class="cut" cx="28" cy="45" r="5.5"/>',
  anchor:
    '<path class="line" d="M50 32 V88 M30 44 H70 M12 58 C14 80 32 90 50 90 C68 90 86 80 88 58"/><circle class="line thin" cx="50" cy="19" r="10"/>',
  heart:
    '<path d="M50 92 C12 64 2 44 8 27 C15 7 40 7 50 28 C60 7 85 7 92 27 C98 44 88 64 50 92 Z"/>',
  bell: '<path d="M50 8 C28 8 22 28 22 46 C22 62 16 68 10 76 H90 C84 68 78 62 78 46 C78 28 72 8 50 8 Z"/><path d="M38 82 H62 A12 12 0 0 1 38 82 Z"/>',
  ghost:
    '<path d="M16 92 V46 C16 -4 84 -4 84 46 V92 L70 80 L59 92 L50 80 L41 92 L30 80 Z"/><circle class="cut" cx="38" cy="42" r="7"/><circle class="cut" cx="62" cy="42" r="7"/>',
  boat: '<path d="M8 64 H92 C88 82 76 92 62 92 H38 C24 92 12 82 8 64 Z"/><path d="M46 6 V56 H12 Z"/><path d="M54 20 V56 H82 Z"/>',
  mushroom:
    '<path d="M6 54 C6 -6 94 -6 94 54 Z"/><path d="M36 60 H64 L68 94 H32 Z"/><circle class="cut" cx="34" cy="34" r="7"/><circle class="cut" cx="62" cy="26" r="8"/>',
  cherry:
    '<circle cx="27" cy="72" r="21"/><circle cx="73" cy="72" r="21"/><path class="line thin" d="M27 54 C32 34 46 18 66 10 C62 28 66 42 73 54"/>',
  cloud: '<path d="M26 82 A21 21 0 0 1 22 41 A29 29 0 0 1 77 38 A22 22 0 0 1 76 82 Z"/>',
  crown:
    '<path d="M6 26 L28 48 L50 12 L72 48 L94 26 L86 72 H14 Z"/><path d="M14 78 H86 V90 H14 Z"/>',
  gem: '<path d="M26 12 H74 L95 40 L50 94 L5 40 Z"/><path class="cut-line" d="M8 40 H92 M34 40 L50 84 L66 40 L50 16 Z"/>',
  cactus: '<path class="line fat" d="M50 88 V20 M50 62 H24 V40 M50 50 H76 V28"/>',
  rocket:
    '<path d="M50 4 C72 20 74 48 68 70 H32 C26 48 28 20 50 4 Z"/><path d="M27 50 L10 76 L30 72 Z M73 50 L90 76 L70 72 Z M40 76 H60 L50 97 Z"/><circle class="cut" cx="50" cy="38" r="9"/>',
  umbrella:
    '<path d="M4 54 C6 -4 94 -4 96 54 C86 44 74 44 66 54 C58 44 42 44 34 54 C26 44 14 44 4 54 Z"/><path class="line thin" d="M50 48 V82 C50 96 70 96 70 82"/>',
  flower:
    '<circle cx="50" cy="22" r="18"/><circle cx="77" cy="41" r="18"/><circle cx="67" cy="73" r="18"/><circle cx="33" cy="73" r="18"/><circle cx="23" cy="41" r="18"/><circle cx="50" cy="50" r="22"/><circle class="cut" cx="50" cy="50" r="12"/>',
  note: '<path d="M34 14 L88 4 V26 L46 34 V76 H34 Z"/><path d="M76 20 H88 V66 H76 Z"/><ellipse cx="30" cy="78" rx="18" ry="14"/><ellipse cx="72" cy="68" rx="18" ry="14"/>',
  key: '<path fill-rule="evenodd" d="M28 22 A28 28 0 1 0 53 62 H66 V76 H78 V62 H96 V46 H55 A28 28 0 0 0 28 22 Z M28 40 A10 10 0 1 1 28 60 A10 10 0 0 1 28 40 Z"/>',
  house:
    '<path d="M50 6 L96 48 H84 V92 H16 V48 H4 Z"/><path class="cut" d="M41 92 V62 H59 V92 Z"/>',
  cat: '<path d="M12 6 L36 24 H64 L88 6 V56 C88 80 70 94 50 94 C30 94 12 80 12 56 Z"/><circle class="cut" cx="34" cy="50" r="7"/><circle class="cut" cx="66" cy="50" r="7"/><path class="cut" d="M42 66 H58 L50 75 Z"/>',
};

/**
 * One lit tile: `look`'s icon in `tint`'s colours, either of which can be missing in a trick. Only
 * ever our own drawings and colours, so it's safe as HTML.
 */
export function tileHTML(look: number | null, tint: number | null = look, extra = ''): string {
  const icon = look === null ? '' : (ICONS[LOOKS[look]?.icon ?? ''] ?? '');
  const colours = tint === null ? undefined : LOOKS[tint];
  return (
    `<span class="tile ${colours?.neon ? 'neon' : ''} ${extra}" style="--c:${colours?.color ?? '#fff4e3'}">` +
    `<svg viewBox="-4 -4 108 108" aria-hidden="true">${icon}</svg></span>`
  );
}

/** Each mode's icon, ink on a badge in the mode's own colour (`--c`, in common.css). */
const MODE_ICONS: Record<ModeId, string> = {
  // A stopwatch.
  rush: '<path d="M38 2 H62 V14 H56 V22 H44 V14 H38 Z"/><path class="line" d="M78 24 L85 31"/><circle cx="50" cy="59" r="37"/><path class="cut-line" d="M50 38 V60 L64 68"/>',
  // One hop, echoing outwards.
  echo: '<circle cx="18" cy="50" r="15"/><path class="line" d="M42 28 A31 31 0 0 1 42 72 M60 14 A51 51 0 0 1 60 86 M79 3 A69 69 0 0 1 79 97"/>',
  // Knocked out.
  elimination:
    '<circle cx="50" cy="50" r="45"/><path class="cut-line" d="M25 31 L41 47 M41 31 L25 47 M59 31 L75 47 M75 31 L59 47 M33 72 C40 62 60 62 67 72"/>',
};
export const modeIconHTML = (mode: ModeId): string =>
  `<span class="mode-icon ${mode}"><svg viewBox="0 0 100 100" aria-hidden="true">${MODE_ICONS[mode]}</svg></span>`;

/** The team's lives in Echo: full hearts, then empty ones. */
export const heartsHTML = (lives: number): string =>
  `<span class="hearts" role="img" aria-label="${lives} ${lives === 1 ? 'life' : 'lives'} left">` +
  Array.from(
    { length: ECHO_LIVES },
    (_, index) =>
      `<svg class="${index < lives ? '' : 'gone'}" viewBox="0 0 100 100" aria-hidden="true">${ICONS.heart}</svg>`
  ).join('') +
  '</span>';

/** The logo: two pads, slapped down at an angle, and the name. */
export const logoHTML = (): string =>
  `<span class="logo-pads">${tileHTML(0)}${tileHTML(1)}</span><span class="logo-word">Slapdash</span>`;

export const listNames = (names: readonly string[]): string =>
  names.length < 2 ? (names[0] ?? '') : `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;

export const seconds = (ms: number): string => `${(ms / 1000).toFixed(2)}s`;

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
