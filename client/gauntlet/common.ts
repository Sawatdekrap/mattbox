/* Shared by Gauntlet's big screen and phones: state types, clock, connection, sound and vector art. */
import '@fontsource/baloo-2/latin-600.css';
import '@fontsource/baloo-2/latin-800.css';
import '@fontsource/bagel-fat-one/latin-400.css';
import './style.css';
import { compareScores } from '../../src/game/gauntlet/minigames';
import type { Detail, MinigameId } from '../../src/game/gauntlet/minigames';
import type { PartyRole } from '../../src/game/protocol';
import { GameClock } from '../party/clock';
import { connectParty } from '../party/connection';
import type { PartyConnection, PartyConnectionHandlers } from '../party/connection';

// ---------------------------------------------------------------- reveal

/**
 * The pages start hidden (see the <style> in their heads). The dev server adds stylesheets from
 * script, so without this the page paints as raw HTML first. Show it once the fonts are in: by then
 * every stylesheet the scripts import is on the page.
 */
const FONT_WAIT_MS = 1500;
void Promise.race([
  Promise.all(
    ['600 1em "Baloo 2"', '800 1em "Baloo 2"', '1em "Bagel Fat One"'].map(font =>
      document.fonts.load(font)
    )
  ).catch(() => {
    // A font that won't load just leaves its fallback.
  }),
  new Promise(resolve => setTimeout(resolve, FONT_WAIT_MS)),
]).then(() => document.documentElement.classList.add('ready'));

// ---------------------------------------------------------------- state from the server

export type Phase = 'lobby' | 'announce' | 'tutorial' | 'intro' | 'play' | 'results' | 'winner';

export interface PlayerView {
  id: string;
  name: string;
  color: string;
  connected: boolean;
  inMatch: boolean;
  lives: number;
}

export interface RoundView {
  n: number;
  game: MinigameId;
  level: number;
  seed: number;
  threshold: number;
  /** When the round's tutorial begins, or null if it has none. */
  tutorialAt: number | null;
  /** The ids of players who have voted to skip the tutorial. */
  skips: string[];
  startsAt: number;
  endsAt: number;
  /** Big screen only: who has sent a final score. */
  finished?: string[];
  /** Phones only: this phone's score so far. */
  mine?: { value: number; final: boolean; detail?: Detail };
}

export interface ResultRowView {
  id: string;
  score: number | null;
  /** What the phone sent with its score, such as where Slice's cut went. */
  detail?: Detail;
  pass: boolean;
  lostLife: boolean;
  saved: boolean;
  /** Already out when the round began, playing for a way back in. */
  ghost: boolean;
  /** Out, but came first, so got a life back. */
  revived: boolean;
  eliminated: boolean;
  lives: number;
}

export interface ResultsView {
  n: number;
  game: MinigameId;
  level: number;
  seed: number;
  threshold: number;
  rows: ResultRowView[];
}

export interface StateView {
  t: 'state';
  now: number;
  phase: Phase;
  vip: string | null;
  matchSize: number;
  /** The minigames picked to play. */
  games: MinigameId[];
  /** Whether minigames show a tutorial the first time they come up. */
  tutorials: boolean;
  players: PlayerView[];
  round: RoundView | null;
  results: ResultsView | null;
  winner: string | null;
  you: { id: string; name: string; color: string } | null;
}

// ---------------------------------------------------------------- DOM

export function $<T extends HTMLElement = HTMLElement>(selector: string): T {
  const found = document.querySelector<T>(selector);
  if (!found) throw new Error(`Missing ${selector}`);
  return found;
}

/** Makes an element. Text children become text nodes, so names from players are safe. */
export function el<K extends keyof HTMLElementTagNameMap>(
  tag: K,
  className = '',
  ...children: (Node | string)[]
): HTMLElementTagNameMap[K] {
  const element = document.createElement(tag);
  if (className) element.className = className;
  element.append(...children);
  return element;
}

/** Shows the screen with this id and hides the others. */
/** Who has a vote on skipping the tutorial, and which of them have used it. */
export function skipVotes(state: StateView): { voters: PlayerView[]; voted: PlayerView[] } {
  const voters = state.players.filter(p => p.inMatch && p.connected);
  return { voters, voted: voters.filter(p => state.round?.skips.includes(p.id)) };
}

export function showScreen(id: string): void {
  for (const screen of document.querySelectorAll('.screen')) {
    screen.classList.toggle('active', screen.id === id);
  }
}

/** Makes the browser lay out now, so a style set before it and one set after both take effect. */
export function reflow(element: Element): number {
  return element.getBoundingClientRect().height;
}

/**
 * Whether a box's children reach past its bottom or right edge. It reads their layout, which unlike
 * scrollHeight leaves out transforms, so an animation running on them can't skew it.
 */
export function overflows(box: HTMLElement): boolean {
  let bottom = 0;
  let right = 0;
  for (const child of box.children) {
    if (!(child instanceof HTMLElement) || child.offsetParent === null) continue;
    const inside = child.offsetParent === box;
    bottom = Math.max(bottom, child.offsetTop - (inside ? 0 : box.offsetTop) + child.offsetHeight);
    right = Math.max(right, child.offsetLeft - (inside ? 0 : box.offsetLeft) + child.offsetWidth);
  }
  return bottom > box.clientHeight + 1 || right > box.clientWidth + 1;
}

/** Whether every name (`.nm`) in a box shows whole, or at least its first few letters. */
export function namesReadable(box: HTMLElement): boolean {
  for (const name of box.querySelectorAll<HTMLElement>('.nm')) {
    const em = Number.parseFloat(getComputedStyle(name).fontSize);
    if (name.clientWidth + 1 < Math.min(name.scrollWidth, 5 * em)) return false;
  }
  return true;
}

/**
 * Shrinks a box's text, from the size its stylesheet gives it down to `least` times that, until
 * its content fits inside it, so a crowd of players scales down instead of spilling off the big
 * screen. The box must be one whose size doesn't grow with its content, such as a flex item with
 * `min-height: 0`. `ok` can add a test of its own. Returns the size it settled on, in em.
 */
export function fitFont(box: HTMLElement, least = 0.5, ok: () => boolean = () => true): number {
  box.style.fontSize = '';
  const parent = box.parentElement ?? document.documentElement;
  const full =
    Number.parseFloat(getComputedStyle(box).fontSize) /
    Number.parseFloat(getComputedStyle(parent).fontSize);
  const fits = (size: number): boolean => {
    box.style.fontSize = `${size}em`;
    return !overflows(box) && ok();
  };
  if (fits(full)) return full;
  let low = full * least;
  let high = full;
  for (let step = 0; step < 6; step += 1) {
    const middle = (low + high) / 2;
    if (fits(middle)) low = middle;
    else high = middle;
  }
  fits(low);
  return low;
}

/** Restarts a CSS animation class on an element, so the same effect can play again. */
export function replay(element: Element, className: string): void {
  element.classList.remove(className);
  reflow(element);
  element.classList.add(className);
}
// ---------------------------------------------------------------- clock

const clock = new GameClock();
/** The server's clock, so every phone starts and stops the minigame at the same moment. */
export const now = (): number => clock.now();

// ---------------------------------------------------------------- connection

export interface GauntletHandlers extends Omit<PartyConnectionHandlers, 'onMessage'> {
  onMessage(message: Record<string, unknown> & { t: string }): void;
}

export function connect(role: PartyRole, handlers: GauntletHandlers): PartyConnection {
  return connectParty(role, {
    ...handlers,
    onEntered(party) {
      clock.reset();
      handlers.onEntered(party);
    },
    onMessage(data) {
      if (!data || typeof data !== 'object') return;
      const message = data as Record<string, unknown> & { t: string };
      if (typeof message.now === 'number') clock.sync(message.now);
      handlers.onMessage(message);
    },
  });
}

export const partyCodeFromUrl = (): string =>
  (new URLSearchParams(location.search).get('code') ?? '').toUpperCase().replaceAll(/[^A-Z]/g, '');

/** Puts the code in the address bar, so a reload goes back to the same game. */
export function rememberCodeInUrl(code: string | null): void {
  const url = new URL(location.href);
  if (code) url.searchParams.set('code', code);
  else url.searchParams.delete('code');
  url.searchParams.delete('name');
  history.replaceState(null, '', url);
}

// ---------------------------------------------------------------- sound

export { sound } from './audio';

/** A short buzz on phones that can. */
export function buzz(pattern: number | number[]): void {
  if ('vibrate' in navigator) navigator.vibrate(pattern);
}

// ---------------------------------------------------------------- vector art

// eslint-disable-next-line unicorn/prefer-https -- a namespace name, not a URL: https breaks every drawing
const SVG = 'http://www.w3.org/2000/svg';

/** Makes an SVG element from markup. Only ever given our own static drawings. */
export function svg(markup: string, className = ''): SVGSVGElement {
  const source = markup.replace(/^<svg/, `<svg xmlns="${SVG}"`);
  const parsed = new DOMParser().parseFromString(source, 'image/svg+xml').documentElement;
  const drawing = document.importNode(parsed, true);
  if (!(drawing instanceof SVGSVGElement)) throw new Error('Not an SVG drawing');
  if (className) drawing.setAttribute('class', className);
  return drawing;
}

/** The shapes in a piece of SVG markup, ready to append to a drawing. */
export function svgShapes(markup: string): Element[] {
  return [...svg(`<svg>${markup}</svg>`).children];
}
export function svgEl<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attributes: Record<string, string | number> = {}
): SVGElementTagNameMap[K] {
  const element = document.createElementNS(SVG, tag) as SVGElementTagNameMap[K];
  for (const [name, value] of Object.entries(attributes)) element.setAttribute(name, String(value));
  return element;
}

const HEART_PATH =
  'M12 21 C 5 15.5 1.5 12 1.5 7.6 C 1.5 4.4 4 2 7 2 C 9 2 10.9 3.1 12 4.8 C 13.1 3.1 15 2 17 2 C 20 2 22.5 4.4 22.5 7.6 C 22.5 12 19 15.5 12 21 Z';

let clipIds = 0;

/** One heart, full or empty. A breaking heart splits in two and falls apart. */
export function heart(state: 'full' | 'empty' | 'breaking'): SVGSVGElement {
  if (state !== 'breaking') {
    return svg(`<svg viewBox="0 0 24 24"><path d="${HEART_PATH}"/></svg>`, `heart ${state}`);
  }
  clipIds += 1;
  const [left, right] = [`heart-l${clipIds}`, `heart-r${clipIds}`];
  return svg(
    `<svg viewBox="0 0 24 24">
      <defs>
        <clipPath id="${left}"><path d="M0 0 H12.5 L10.5 7 L13 11 L10.5 15 L12 24 H0 Z"/></clipPath>
        <clipPath id="${right}"><path d="M24 0 H12.5 L10.5 7 L13 11 L10.5 15 L12 24 H24 Z"/></clipPath>
      </defs>
      <path class="ghost" d="${HEART_PATH}"/>
      <g class="half left"><path clip-path="url(#${left})" d="${HEART_PATH}"/></g>
      <g class="half right"><path clip-path="url(#${right})" d="${HEART_PATH}"/></g>
    </svg>`,
    'heart breaking'
  );
}

/**
 * A row of hearts for a player's lives. With `breaking`, the last one left of the life just lost
 * breaks as it's shown.
 */
export function hearts(lives: number, total: number, breaking = false): HTMLElement {
  const row = el('span', 'hearts');
  for (let index = 0; index < total; index += 1) {
    if (index < lives) row.append(heart('full'));
    else row.append(heart(breaking && index === lives ? 'breaking' : 'empty'));
  }
  return row;
}

/** A player's badge: a circle in their colour with their initial. */
export function avatar(player: { name: string; color: string }, className = ''): HTMLElement {
  const badge = el('span', `avatar ${className}`, [...player.name.trim()][0]?.toUpperCase() ?? '?');
  badge.style.setProperty('--color', player.color);
  return badge;
}

/** Each minigame's icon for its intro. */
export const ICONS: Record<MinigameId, string> = {
  countdown: `<svg viewBox="0 0 100 100">
    <rect x="42" y="4" width="16" height="10" rx="3" class="ink"/>
    <circle cx="50" cy="56" r="38" class="fill-a ink-stroke"/>
    <circle cx="50" cy="56" r="29" class="paper"/>
    <path d="M50 56 L50 32" class="hand"/><path d="M50 56 L66 64" class="hand"/>
    <circle cx="50" cy="56" r="4.5" class="ink"/>
  </svg>`,
  split: `<svg viewBox="0 0 100 100">
    <path d="M50 10 L88 40 L74 88 L26 88 L12 40 Z" class="fill-b ink-stroke"/>
    <path d="M12 40 L50 10 L88 40 L68 52 Z" class="fill-a ink-stroke" transform="translate(-3 -7) rotate(-4 50 40)"/>
    <path d="M4 56 L96 36" class="cut"/>
    <circle cx="8" cy="55" r="6" class="paper ink-stroke"/><circle cx="92" cy="37" r="6" class="paper ink-stroke"/>
  </svg>`,
  tiles: `<svg viewBox="0 0 100 100">
    <rect x="8" y="6" width="84" height="88" rx="6" class="paper ink-stroke"/>
    <rect x="29" y="10" width="21" height="26" class="ink"/><rect x="8" y="36" width="21" height="28" class="ink"/>
    <rect x="71" y="64" width="21" height="30" rx="2" class="fill-a"/>
    <path d="M29 6 V94 M50 6 V94 M71 6 V94" class="thin"/>
  </svg>`,
  moles: `<svg viewBox="0 0 100 100">
    <ellipse cx="50" cy="80" rx="40" ry="13" class="fill-d ink-stroke"/>
    <ellipse cx="50" cy="78" rx="31" ry="9" class="ink"/>
    <path d="M28 80 V44 C28 16 72 16 72 44 V80 Z" class="fill-d ink-stroke"/>
    <ellipse cx="50" cy="54" rx="15" ry="12" class="paper"/>
    <circle cx="41" cy="38" r="4" class="ink"/><circle cx="59" cy="38" r="4" class="ink"/>
    <ellipse cx="50" cy="49" rx="7" ry="5" class="fill-a ink-stroke"/>
    <path d="M19 87 A40 13 0 0 0 81 87" class="ink-stroke" fill="none"/>
    <rect x="70" y="6" width="14" height="22" rx="3" class="fill-a ink-stroke" transform="rotate(30 77 17)"/>
    <path d="M70 26 L58 46" class="hand"/>
  </svg>`,
  candy: `<svg viewBox="0 0 100 100">
    <rect x="30" y="8" width="40" height="12" rx="4" class="fill-a ink-stroke"/>
    <path d="M26 22 H74 V30 Q86 36 86 50 V84 Q86 94 76 94 H24 Q14 94 14 84 V50 Q14 36 26 30 Z" class="glass ink-stroke"/>
    <circle cx="32" cy="82" r="8" class="fill-a"/><circle cx="50" cy="82" r="8" class="fill-b"/>
    <circle cx="68" cy="82" r="8" class="fill-c"/><circle cx="41" cy="67" r="8" class="fill-c"/>
    <circle cx="59" cy="67" r="8" class="fill-a"/><circle cx="50" cy="52" r="8" class="fill-b"/>
  </svg>`,
  count: `<svg viewBox="0 0 100 100">
    <rect x="8" y="8" width="84" height="84" rx="12" class="paper ink-stroke"/>
    <circle cx="30" cy="32" r="10" class="fill-a ink-stroke"/><circle cx="66" cy="28" r="7" class="fill-b ink-stroke"/>
    <circle cx="56" cy="56" r="13" class="fill-c ink-stroke"/><circle cx="26" cy="68" r="7" class="fill-b ink-stroke"/>
    <circle cx="76" cy="74" r="9" class="fill-a ink-stroke"/>
  </svg>`,
  maths: `<svg viewBox="0 0 100 100">
    <rect x="8" y="8" width="84" height="84" rx="12" class="fill-b ink-stroke"/>
    <path d="M30 20 V44 M18 32 H42" class="hand"/><path d="M58 32 H82" class="hand"/>
    <path d="M20 58 L40 78 M40 58 L20 78" class="hand"/><path d="M58 62 H82 M58 74 H82" class="hand"/>
  </svg>`,
  quickdraw: `<svg viewBox="0 0 100 100">
    <path d="M30 50 Q30 18 50 18 Q70 18 70 50 Z" class="fill-a ink-stroke"/>
    <path d="M30 44 H70" class="ink-stroke"/>
    <path d="M6 56 Q14 46 30 50 H70 Q86 46 94 56 Q80 66 50 64 Q20 66 6 56 Z" class="fill-a ink-stroke"/>
    <path d="M44 74 L50 92 L56 74 M38 80 L62 80" class="hand"/>
  </svg>`,
  cups: `<svg viewBox="0 0 100 100">
    <path d="M6 74 L12 40 H32 L38 74 Z" class="fill-a ink-stroke"/>
    <path d="M62 74 L68 40 H88 L94 74 Z" class="fill-a ink-stroke"/>
    <path d="M34 58 L40 24 H60 L66 58 Z" class="fill-b ink-stroke"/>
    <circle cx="50" cy="80" r="9" class="fill-c ink-stroke"/>
    <path d="M4 90 H96" class="ink-stroke"/>
  </svg>`,
  balloon: `<svg viewBox="0 0 100 100">
    <ellipse cx="50" cy="40" rx="30" ry="34" class="fill-a ink-stroke"/>
    <path d="M45 74 L50 80 L55 74 Z" class="fill-a ink-stroke"/>
    <path d="M50 80 Q42 88 50 96" class="thin"/>
    <ellipse cx="38" cy="26" rx="6" ry="10" class="paper" transform="rotate(25 38 26)"/>
  </svg>`,
  packing: `<svg viewBox="0 0 100 100">
    <rect x="8" y="22" width="84" height="70" rx="4" class="paper ink-stroke"/>
    <rect x="14" y="56" width="34" height="30" class="fill-a ink-stroke"/>
    <rect x="48" y="56" width="38" height="30" class="fill-b ink-stroke"/>
    <rect x="14" y="28" width="22" height="28" class="fill-c ink-stroke"/>
    <rect x="52" y="4" width="30" height="24" class="fill-b ink-stroke" transform="rotate(12 67 16)"/>
  </svg>`,
  trace: `<svg viewBox="0 0 100 100">
    <path d="M50 10 L61 38 L91 40 L67 59 L76 88 L50 71 L24 88 L33 59 L9 40 L39 38 Z" class="paper ink-stroke" stroke-dasharray="6 5"/>
    <path d="M50 10 L61 38 L91 40 L70 56" class="hand"/>
    <path d="M66 52 L86 72 L80 78 L60 58 Z" class="fill-a ink-stroke"/>
  </svg>`,
  chess: `<svg viewBox="0 0 100 100">
    <rect x="8" y="8" width="84" height="84" rx="6" class="paper ink-stroke"/>
    <path d="M8 29 H92 M8 50 H92 M8 71 H92 M29 8 V92 M50 8 V92 M71 8 V92" class="thin"/>
    <rect x="29" y="8" width="21" height="21" class="fill-b"/><rect x="71" y="8" width="21" height="21" class="fill-b"/>
    <rect x="8" y="29" width="21" height="21" class="fill-b"/><rect x="50" y="29" width="21" height="21" class="fill-b"/>
    <path d="M36 86 H64 V78 L58 74 Q66 62 60 50 Q54 40 44 44 L36 50 L40 56 L48 54 Q44 64 36 72 Z" class="fill-a ink-stroke"/>
  </svg>`,
  darts: `<svg viewBox="0 0 100 100">
    <circle cx="50" cy="42" r="34" class="fill-a ink-stroke"/>
    <circle cx="50" cy="42" r="20" class="paper ink-stroke"/>
    <circle cx="50" cy="42" r="7" class="fill-b ink-stroke"/>
    <path d="M50 76 V96 M22 62 L10 74 M78 62 L90 74" class="hand"/>
  </svg>`,
  redlight: `<svg viewBox="0 0 100 100">
    <rect x="30" y="6" width="40" height="88" rx="12" class="ink"/>
    <circle cx="50" cy="30" r="13" class="fill-a"/>
    <circle cx="50" cy="68" r="13" class="fill-c"/>
  </svg>`,
  keeper: `<svg viewBox="0 0 100 100">
    <rect x="8" y="20" width="84" height="70" class="glass"/>
    <path d="M22 20 V90 M36 20 V90 M50 20 V90 M64 20 V90 M78 20 V90 M8 34 H92 M8 48 H92 M8 62 H92 M8 76 H92" class="thin"/>
    <path d="M8 92 V20 H92 V92" fill="none" class="hand"/>
    <circle cx="66" cy="50" r="15" class="paper ink-stroke"/>
    <path d="M66 44 L71.5 48 L69.5 54.5 H62.5 L60.5 48 Z" class="ink"/>
    <path d="M24 84 Q18 66 26 56 L30 52 Q34 48 37 53 L38 42 Q42 35 46 41 L47 62 Q48 80 36 86 Z" class="fill-a ink-stroke"/>
  </svg>`,
  birds: `<svg viewBox="0 0 100 100">
    <path d="M8 30 V12 H26 M74 12 H92 V30 M92 70 V88 H74 M26 88 H8 V70" fill="none" class="hand"/>
    <path d="M14 76 H86" class="hand"/>
    <path d="M45 70 V76 M53 70 V76" class="hand"/>
    <path d="M33 56 L16 48 L20 66 Z" class="fill-b ink-stroke"/>
    <ellipse cx="50" cy="56" rx="20" ry="16" class="fill-b ink-stroke"/>
    <circle cx="64" cy="40" r="12" class="fill-b ink-stroke"/>
    <path d="M75 37 L86 41 L75 45 Z" class="fill-c ink-stroke"/>
    <circle cx="67" cy="38" r="3" class="ink"/>
    <path d="M36 52 Q48 44 58 56 Q46 66 36 52 Z" class="fill-a ink-stroke"/>
  </svg>`,
  pizza: `<svg viewBox="0 0 100 100">
    <circle cx="50" cy="50" r="41" class="fill-c ink-stroke"/>
    <circle cx="50" cy="50" r="32" class="fill-a"/>
    <path d="M24 46 Q30 28 48 22 Q70 20 78 40 Q82 60 66 74 Q48 82 32 72 Q20 62 24 46 Z" class="paper"/>
    <circle cx="38" cy="38" r="7" class="fill-a ink-stroke"/><circle cx="62" cy="36" r="7" class="fill-a ink-stroke"/>
    <circle cx="56" cy="62" r="7" class="fill-a ink-stroke"/><circle cx="36" cy="60" r="4" class="ink"/>
    <circle cx="68" cy="52" r="4" class="ink"/>
    <path d="M50 9 V91 M9 50 H91" class="thin"/>
  </svg>`,
};

export function icon(id: MinigameId, className = 'mg-icon'): SVGSVGElement {
  return svg(ICONS[id], className);
}

/** A burst of vector confetti over the whole page. */
export function confetti(count = 120): void {
  // eslint-disable-next-line sonarjs/pseudo-random -- only where confetti falls
  const random = () => Math.random();
  const layer = el('div', 'confetti');
  const colors = ['#ff3d7f', '#ffd23f', '#2ee6a6', '#4dd8ff', '#c9a7ff', '#ff8a3d'];
  for (let index = 0; index < count; index += 1) {
    const bit = el('i');
    bit.style.setProperty('--x', `${random() * 100}vw`);
    bit.style.setProperty('--drift', `${(random() - 0.5) * 30}vw`);
    bit.style.setProperty('--spin', `${(random() - 0.5) * 1440}deg`);
    bit.style.setProperty('--delay', `${random() * 0.4}s`);
    bit.style.setProperty('--time', `${1.6 + random() * 1.4}s`);
    bit.style.background = colors[index % colors.length];
    layer.append(bit);
  }
  document.body.append(layer);
  setTimeout(() => layer.remove(), 3600);
}

/** A row's place in the results, with ties sharing a place: 1, 2, 2, 4. */
export function placeOf(results: ResultsView, index: number): number {
  const { score } = results.rows[index];
  return results.rows.findIndex(row => compareScores(results.game, row.score, score) === 0) + 1;
}

export const ordinal = (n: number): string => {
  const suffixes = ['th', 'st', 'nd', 'rd'];
  const tens = n % 100;
  return n + (suffixes[(tens - 20) % 10] ?? suffixes[tens] ?? suffixes[0]);
};
