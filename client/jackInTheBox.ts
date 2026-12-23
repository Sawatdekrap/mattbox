import type { PartyKind } from '../src/game/protocol';
import { GAME_CARDS } from './games';

/**
 * The landing page's one jack-in-the-box: the Mattbox. Turning through the games shuts its lid and
 * winds its crank, with the picked game's jack loaded inside; `open()` springs it.
 *
 * The box is three stacked SVG layers in one coordinate system, so the jack can rise from inside
 * it: the box's open mouth at the back, the game's spring, jack and flying bits in the middle, and
 * the front of the box with its lid and crank on top. It stands on a round stage that stays put while
 * the box hops. The motion is all in landing.css.
 */
export interface JackInTheBox {
  /** The stage with the box on it. */
  element: HTMLDivElement;
  /** Shuts the lid, loads this game's jack inside, and winds the crank. True if it was open. */
  wind(kind: PartyKind): boolean;
  /** Springs the lid and lets the jack out. False if it was already open. */
  open(): boolean;
}

export function createJackInTheBox(): JackInTheBox {
  const element = document.createElement('div');
  element.className = 'jib-stage';
  element.setAttribute('aria-hidden', 'true');
  const box = document.createElement('div');
  box.className = 'jib';
  // Our own static drawings only: never player text.
  element.innerHTML = layer('pedestal', PEDESTAL);
  box.innerHTML = layer('jib-back', BACK) + layer('jib-mid', '') + layer('jib-front', FRONT);
  element.append(box);
  const inside = box.querySelector<SVGSVGElement>('.jib-mid')!;
  const arms = box.querySelectorAll('.crank-arm');
  const knobs = box.querySelectorAll('.crank-knob');

  let angle = 0;
  let frame = 0;
  let last = 0;
  const drawCrank = () => {
    const { arm, knob } = crankPaths(angle);
    for (const path of arms) path.setAttribute('d', arm);
    for (const path of knobs) path.setAttribute('d', knob);
  };
  const turnCrank = (now: number) => {
    angle = (angle + ((now - last) / TURN_MS) * 2 * Math.PI) % (2 * Math.PI);
    last = now;
    drawCrank();
    frame = requestAnimationFrame(turnCrank);
  };
  drawCrank();

  return {
    element,
    wind(kind) {
      const wasOpen = box.classList.contains('open');
      box.classList.remove('open', 'winding');
      inside.setAttribute('class', `jib-layer jib-mid ${kind}`);
      inside.innerHTML = jack(kind);
      void box.offsetWidth; // Restart the hop.
      box.classList.add('winding');
      if (frame === 0 && !REDUCED_MOTION.matches) {
        last = performance.now();
        frame = requestAnimationFrame(turnCrank);
      }
      return wasOpen;
    },
    open() {
      cancelAnimationFrame(frame);
      frame = 0;
      if (box.classList.contains('open')) return false;
      box.classList.remove('winding');
      box.classList.add('open');
      return true;
    },
  };
}

const REDUCED_MOTION = matchMedia('(prefers-reduced-motion: reduce)');

/** Room around the box for the jack and the bits that fly out. */
const VIEW_BOX = '-34 -24 238 316';

function layer(className: string, inner: string): string {
  return `<svg class="jib-layer ${className}" viewBox="${VIEW_BOX}" stroke-linejoin="round" stroke-linecap="round">${inner}</svg>`;
}

/** A game's spring, jack and flying bits. */
function jack(kind: PartyKind): string {
  const card = GAME_CARDS[kind];
  const bits = card.bits
    .map(
      (bit, i) =>
        `<g class="bit" style="--x:${bit.x}px;--y:${bit.y}px;--r:${bit.r}deg;--d:${(i * 0.05).toFixed(2)}s">${bit.svg}</g>`
    )
    .join('');
  return `<g class="bits" style="stroke:var(--j-ink)" stroke-width="3">${bits}</g>
    <g class="sway">
      <g class="spring">
        <path d="${SPRING}" fill="none" style="stroke:var(--j-ink)" stroke-width="8"/>
        <path d="${SPRING}" fill="none" style="stroke:var(--j-spring)" stroke-width="3.5"/>
      </g>
      <g class="head">
        <g transform="translate(65 45)" style="stroke:var(--j-ink)" stroke-width="3.5">${card.head}</g>
      </g>
    </g>`;
}

/** From the mouth (65, 143) up to the jack's chin (65, 78). */
const SPRING = 'M65 143 L50 136 L80 128 L50 120 L80 112 L50 104 L80 96 L50 88 L65 80';

/*
 * The crank: an axle straight out of the side of the box, an arm at right angles to it that turns
 * in the plane of the side, and a handle at the end parallel to the axle. The side is drawn at a
 * slant, so the arm's circle shows as a thin ellipse: drawn each frame while it winds.
 */
/** Where the axle ends and the arm turns, just out from the middle of the box's side. */
const PIVOT = { x: 143, y: 199 };
const ARM = 22;
const HANDLE = 12;
/** One unit straight back along the box's side, as drawn (a little exaggerated, so it reads). */
const BACK_ALONG_SIDE = { x: 0.3, y: -0.21 };
/** One turn of the crank while it winds. */
const TURN_MS = 600;

/** Arm and handle paths at this angle; 0 is the arm hanging straight down. */
function crankPaths(angle: number): { arm: string; knob: string } {
  const back = Math.sin(angle) * ARM;
  const x = PIVOT.x + back * BACK_ALONG_SIDE.x;
  const y = PIVOT.y + Math.cos(angle) * ARM + back * BACK_ALONG_SIDE.y;
  return {
    arm: `M${PIVOT.x} ${PIVOT.y} L${x.toFixed(2)} ${y.toFixed(2)}`,
    knob: `M${x.toFixed(2)} ${y.toFixed(2)} h${HANDLE}`,
  };
}

/** The round stage the box stands on, in a pool of spotlight, with bulbs around its edge. */
const PEDESTAL = (() => {
  const bulbs = Array.from({ length: 9 }, (_, i) => {
    const t = (Math.PI * (i + 0.5)) / 9;
    const x = 75 - 97 * Math.cos(t);
    const y = 266 + 18 * Math.sin(t);
    return `<circle class="bulb" cx="${x.toFixed(1)}" cy="${y.toFixed(1)}" r="3.4" style="--i:${i}"/>`;
  }).join('');
  return `<defs>
    <radialGradient id="mattbox-pool">
      <stop offset="0" stop-color="#fff7ea" stop-opacity="0.5"/>
      <stop offset="1" stop-color="#fff7ea" stop-opacity="0"/>
    </radialGradient>
  </defs>
  <g style="stroke:var(--ink)" stroke-width="4">
    <path d="M-22 258 v16 a97 18 0 0 0 194 0 v-16 Z" style="fill:#082229"/>
    <ellipse cx="75" cy="258" rx="97" ry="18" style="fill:var(--deep)"/>
  </g>
  <ellipse cx="75" cy="257" rx="84" ry="14" fill="url(#mattbox-pool)"/>
  <ellipse cx="78" cy="257" rx="66" ry="7" fill="rgba(0,0,0,0.35)"/>
  ${bulbs}`;
})();

/** The open mouth of the box, seen when the lid is up. */
const BACK = `<path d="M10 150 L30 136 L140 136 L120 150 Z" style="fill:var(--b-inside);stroke:var(--b-ink)" stroke-width="4"/>`;

const FRONT = `<g style="stroke:var(--b-ink)" stroke-width="4">
  <path d="M120 150 L140 136 L140 248 L120 262 Z" style="fill:var(--b-side)"/>
  <rect x="10" y="150" width="110" height="112" rx="9" style="fill:var(--b-face)"/>
  <rect x="22" y="163" width="86" height="86" rx="14" style="fill:var(--b-panel)" stroke-width="3.5"/>
  <text x="68" y="233" class="box-letter shadow" stroke="none">M</text>
  <text x="65" y="230" class="box-letter" stroke-width="3">M</text>
  <g class="crank" fill="none">
    <path d="M127 ${PIVOT.y} H${PIVOT.x}" stroke-width="9"/>
    <path d="M127 ${PIVOT.y} H${PIVOT.x}" style="stroke:var(--b-lid)" stroke-width="4.5"/>
    <path class="crank-arm" stroke-width="9"/>
    <path class="crank-arm" style="stroke:var(--b-lid)" stroke-width="4.5"/>
    <circle cx="${PIVOT.x}" cy="${PIVOT.y}" r="5.5" style="fill:var(--b-lid)" stroke-width="3"/>
    <path class="crank-knob" stroke-width="14"/>
    <path class="crank-knob" style="stroke:var(--b-lid)" stroke-width="8.5"/>
  </g>
  <g class="lid">
    <path d="M122 146 L144 132 L144 141 L122 156 Z" style="fill:var(--b-lid-side)"/>
    <rect x="6" y="145" width="116" height="11" rx="4" style="fill:var(--b-lid-side)"/>
    <path d="M6 147 L28 132 L144 132 L122 147 Z" style="fill:var(--b-lid)"/>
  </g>
</g>`;
