/* Over-the-top effects for both screens: particle bursts, shockwaves, screen shake, flashes and giant text. */
import { el, replay } from './common';

export const PARTY_COLORS = ['#ff3d7f', '#ffd23f', '#2ee6a6', '#4dd8ff', '#c9a7ff', '#ff8a3d'];

// eslint-disable-next-line sonarjs/pseudo-random -- only where sparks fly
const random = () => Math.random();

let layer: HTMLElement | undefined;

/** A layer over everything that effects are drawn in. It never takes taps. */
function fxLayer(): HTMLElement {
  if (!layer?.isConnected) {
    layer = el('div', 'fx-layer');
    document.body.append(layer);
  }
  return layer;
}

function add(node: HTMLElement, ms: number): void {
  fxLayer().append(node);
  setTimeout(() => node.remove(), ms);
}

/** The middle of an element, in viewport pixels. */
export function centerOf(target: Element): [number, number] {
  const box = target.getBoundingClientRect();
  return [box.left + box.width / 2, box.top + box.height / 2];
}

interface BurstOptions {
  count?: number;
  colors?: readonly string[];
  /** How far the bits fly, in pixels. */
  spread?: number;
  /** How big the bits are, in pixels. */
  size?: number;
}

/** Bits of confetti that fly out from a point and fall. */
export function burst(x: number, y: number, options: BurstOptions = {}): void {
  const { count = 18, colors = PARTY_COLORS, spread = 160, size = 12 } = options;
  for (let index = 0; index < count; index += 1) {
    const angle = random() * Math.PI * 2;
    const distance = spread * (0.35 + random() * 0.85);
    const bit = el('i', index % 3 === 0 ? 'fx-bit sq' : 'fx-bit');
    bit.style.left = `${x}px`;
    bit.style.top = `${y}px`;
    bit.style.setProperty('--dx', `${(Math.cos(angle) * distance).toFixed(1)}px`);
    bit.style.setProperty('--dy', `${(Math.sin(angle) * distance).toFixed(1)}px`);
    bit.style.setProperty('--fall', `${(spread * 0.5).toFixed(1)}px`);
    bit.style.setProperty('--s', `${(size * (0.5 + random())).toFixed(1)}px`);
    bit.style.setProperty('--spin', `${Math.round((random() - 0.5) * 900)}deg`);
    bit.style.setProperty('--t', `${Math.round(550 + random() * 450)}ms`);
    bit.style.background = colors[index % colors.length];
    add(bit, 1100);
  }
}

/** A ring that bursts out from a point. */
export function shockwave(x: number, y: number, color = '#fff8ec', size = 280): void {
  const ring = el('i', 'fx-ring');
  ring.style.left = `${x}px`;
  ring.style.top = `${y}px`;
  ring.style.setProperty('--c', color);
  ring.style.setProperty('--size', `${size}px`);
  add(ring, 700);
}

/** Shakes the whole screen. */
export function shake(strength: 'small' | 'big' = 'big'): void {
  document.body.classList.remove('quake-small', 'quake-big');
  replay(document.body, `quake-${strength}`);
}

/** Flashes the whole screen a colour. */
export function flash(color = '#fff8ec', opacity = 0.6): void {
  const sheet = el('i', 'fx-flash');
  sheet.style.background = color;
  sheet.style.setProperty('--o', String(opacity));
  add(sheet, 600);
}

/** Giant words that slam onto the middle of the screen and blow away. */
export function bigText(text: string, className = ''): void {
  const word = el('span', '', text);
  word.style.setProperty('--chars', String(text.length));
  add(el('div', `fx-big ${className}`, word), 1300);
}

/** Words that pop up from a point and float away. */
export function floatText(x: number, y: number, text: string, className = ''): void {
  const label = el('div', `fx-float ${className}`, text);
  label.style.left = `${x}px`;
  label.style.top = `${y}px`;
  add(label, 1200);
}
