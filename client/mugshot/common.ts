/* Shared by Mugshot's big screen and phones: DOM helpers, connection, clock, sound, icons, confetti. */
import '@fontsource/baloo-2/latin-600.css';
import '@fontsource/baloo-2/latin-700.css';
import '@fontsource/baloo-2/latin-800.css';
import '@fontsource/bagel-fat-one/latin-400.css';
import type { MugshotClientMessage, MugshotServerMessage } from '../../src/game/mugshot/messages';
import { PARTY_KINDS } from '../../src/game/protocol';
import type { PartyRole } from '../../src/game/protocol';
import { connectParty } from '../party/connection';
import type { PartyConnection, PartyConnectionHandlers } from '../party/connection';
import { drawMugshot, LOGO_FACE } from './face';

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

// ---------------------------------------------------------------- clock

let offset = 0;
function syncClock(serverNow: number): void {
  if (serverNow) offset = serverNow - Date.now();
}
/** The game's clock, so every screen counts down together. */
export const now = (): number => Date.now() + offset;

// ---------------------------------------------------------------- connection

export interface MugshotHandlers extends Omit<PartyConnectionHandlers, 'onMessage'> {
  onMessage(message: MugshotServerMessage): void;
}

export interface MugshotConnection extends Omit<PartyConnection, 'send'> {
  /** Sends a message to the game. Returns false if the connection isn't up. */
  send(message: MugshotClientMessage): boolean;
}

/**
 * Connects this page to a Mugshot game. The page enters a game by its code (see
 * client/party/connection.ts), and says hello to it in onEntered, after connecting and after every
 * reconnect.
 */
export function connect(role: PartyRole, handlers: MugshotHandlers): MugshotConnection {
  return connectParty(role, {
    ...handlers,
    onMessage(data) {
      if (!data || typeof data !== 'object') return;
      const message = data as MugshotServerMessage;
      if ('now' in message) syncClock(message.now);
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
      return localStorage.getItem('mugshot.muted') === '1';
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
      localStorage.setItem('mugshot.muted', m ? '1' : '0');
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

  /** `semitones` above a base note, `gap` seconds apart. */
  private run(base: number, semitones: number[], gap: number, dur: number, vol = 0.18): void {
    semitones.forEach((s, k) =>
      this.tone(base * Math.pow(2, s / 12), dur, { type: 'triangle', vol, at: k * gap })
    );
  }

  pop(): void {
    this.tone(600, 0.08, { vol: 0.2, slide: 1.8 });
  }

  /** The last few seconds of a phase. */
  tick(): void {
    this.tone(880, 0.05, { type: 'square', vol: 0.06 });
  }

  /** A camera shutter, as the memories flash up. */
  shutter(): void {
    this.noise(0.05, { vol: 0.5, freq: 3500, q: 0.8 });
    this.noise(0.08, { vol: 0.4, freq: 1800, q: 0.8, at: 0.09 });
  }

  /** Time to draw. */
  go(): void {
    this.run(523.25, [0, 4, 7, 12], 0.05, 0.3);
  }

  /** The next lineup walks in. */
  lineup(): void {
    [0, 1, 2, 3, 4, 5].forEach(k =>
      this.tone(k % 2 ? 98 : 131, 0.14, { type: 'triangle', vol: 0.3, at: k * 0.13 })
    );
  }

  /** The stamp comes down on the case. */
  stamp(): void {
    this.tone(90, 0.3, { vol: 0.6, slide: 0.5 });
    this.noise(0.12, { vol: 0.5, freq: 500, q: 0.5, type: 'lowpass' });
  }

  /** Caught: two whoops of a siren, then a cell door. */
  caught(): void {
    for (const at of [0.15, 0.5]) {
      this.tone(520, 0.3, { type: 'triangle', vol: 0.2, slide: 1.7, at });
    }
    this.run(523.25, [0, 4, 7, 12], 0.07, 0.4, 0.16);
  }

  /** They got away: a sad slide down. */
  escaped(): void {
    [392, 370, 349, 330].forEach((f, k) =>
      this.tone(f, k === 3 ? 0.7 : 0.22, {
        type: 'triangle',
        vol: 0.2,
        at: 0.15 + k * 0.24,
        slide: k === 3 ? 0.7 : 0.97,
      })
    );
  }

  fanfare(): void {
    this.run(392, [0, 4, 7, 12, 7, 12, 16], 0.13, 0.4, 0.2);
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

const REACTION_ART: readonly string[] = [
  '<path d="M12 21C2 14 1 9 3 6c2-4 7-3 9 1 2-4 7-5 9-1 2 3 1 8-9 15Z" fill="#ff6fb5"/>',
  '<circle cx="12" cy="12" r="10" fill="#ffcb3d"/><circle cx="8.5" cy="9.5" r="1.6"/><circle cx="15.5" cy="9.5" r="1.6"/><ellipse cx="12" cy="16" rx="2.6" ry="3.2"/>',
  '<circle cx="12" cy="12" r="10" fill="#ffcb3d"/><circle cx="9" cy="10" r="1.5"/><circle cx="16" cy="10" r="1.5"/><path d="M13 6l5-1M8 16l7-1.5" stroke="#1b1d0e" stroke-width="1.8" stroke-linecap="round"/>',
  '<circle cx="12" cy="12" r="10" fill="#fff7e3"/><text x="12" y="17.5" text-anchor="middle" font-family="Bagel Fat One,sans-serif" font-size="15">??</text>',
];
/** What each reaction is called, for screen readers. In REACTIONS order. */
export const REACTION_NAMES: readonly string[] = ['Love it', 'Surprised', 'Thinking', 'What?'];
/** A reaction, by its index in REACTIONS. */
export const reactionSVG = (e: number): string =>
  `<svg class="reaction" viewBox="0 0 24 24" fill="#1b1d0e" role="img" aria-label="${REACTION_NAMES[e]}">${REACTION_ART[e]}</svg>`;

export const { minPlayers: MIN_PLAYERS } = PARTY_KINDS.mugshot;
/** "Waiting for 2 more players", or nothing once there are enough to start. */
export function waitingText(here: number): string {
  const more = MIN_PLAYERS - here;
  return more > 0 ? `Waiting for ${more} more ${more === 1 ? 'player' : 'players'}` : '';
}

/** A round's suspects go by letter, as the people in a lineup go by number. */
export const caseName = (index: number): string => `Case ${String.fromCharCode(65 + index)}`;

/** Names as a phrase: "Ada, Bo and Cy". Not escaped. */
export function listNames(names: readonly string[]): string {
  if (names.length < 2) return names[0] ?? '';
  return `${names.slice(0, -1).join(', ')} and ${names.at(-1)}`;
}

/** The logo: a suspect holding up Mugshot's name. */
export const logoHTML = (): string =>
  `<span class="logo-face">${drawMugshot(LOGO_FACE)}</span><span class="logo-word">Mugshot</span>`;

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
  const colors = ['#ffcb3d', '#ff6fb5', '#3ae3a4', '#63aef0', '#fff7e3', '#ff9d4d', '#b58cf5'];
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

// ---------------------------------------------------------------- countdowns

/**
 * Keeps every [data-clock] and [data-bar] on the page counting down to when `endsAt` says, which
 * is 0 when nothing's being timed. Calls onSecond as each second goes by.
 */
export function runClocks(endsAt: () => number, onSecond: (left: number) => void): void {
  let end = 0;
  let total = 1;
  let shown = -1;
  setInterval(() => {
    const next = endsAt();
    if (next !== end) {
      end = next;
      total = Math.max(1, end - now());
      shown = -1;
      document.body.classList.toggle('untimed', !end);
    }
    const left = end ? Math.max(0, end - now()) : 0;
    const seconds = Math.ceil(left / 1000);
    $$('[data-bar]').forEach(bar => (bar.style.scale = `${Math.min(1, left / total)} 1`));
    if (seconds === shown) return;
    shown = seconds;
    $$('[data-clock]').forEach(clock => {
      clock.textContent = end ? String(seconds) : '';
      clock.classList.toggle('hurry', seconds <= 5);
    });
    if (end) onSecond(seconds);
  }, 100);
}
