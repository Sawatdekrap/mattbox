import type { PartyKind } from '../src/game/protocol';

/**
 * How the landing page shows each game: a sentence, and what springs out of the Mattbox (the one
 * jack-in-the-box in jackInTheBox.ts) when the game is picked. Its spring and outline colours come
 * from `.jib-mid.<kind>` in landing.css. All art is our own static SVG markup, never player text.
 *
 * Art is drawn in the box's coordinates: the box's mouth is at about (65, 140), and the jack's head
 * sits at (65, 45) on top of the spring.
 */
export interface GameCard {
  /** One sentence: what the game is. */
  blurb: string;
  /** What springs out on top of the spring, drawn centred on (0, 0), about 64 units across. */
  head: string;
  /** Pieces that fly out of the box when it opens, each drawn around (0, 0), and where they land. */
  bits: readonly Bit[];
}

export interface Bit {
  x: number;
  y: number;
  /** Turn, in degrees. */
  r: number;
  svg: string;
}

/* Wobble's colours, from client/wobble/common.css. */
const W = {
  bone: '#fff7e8',
  boneSide: '#e6cfa6',
  ink: '#1d1b3a',
  sun: '#ffc93c',
  sunSide: '#d99a12',
  gum: '#ff5da2',
};

/** A small letter die, 26 units square. */
function wobbleDie(letter: string, lit = false): string {
  return `<rect x="-13" y="-11" width="26" height="26" rx="7" fill="${lit ? W.sunSide : W.boneSide}"/>
    <rect x="-13" y="-13" width="26" height="25" rx="7" fill="${lit ? W.sun : W.bone}"/>
    <text x="0" y="5.5" class="die-letter" fill="${W.ink}" stroke="none">${letter}</text>`;
}

/* Gauntlet's colours, from client/gauntlet/style.css. */
const G = {
  ink: '#15122b',
  paper: '#fff8ec',
  hot: '#ff3d7f',
  sun: '#ffd23f',
  sky: '#4dd8ff',
  lilac: '#c9a7ff',
};
/* Fuse's colours, from client/fuse/common.css. */
const F = {
  ink: '#1a0b22',
  paper: '#fff5e6',
  paperSide: '#e8cfae',
  bomb: '#2b2236',
  cap: '#9d8fb5',
  cord: '#e9c58c',
  sun: '#ffc93c',
  spark: '#ff8a3d',
};
/* Slapdash's colours, from client/slapdash/common.css and its players' looks. */
const S = {
  ink: '#1c0f08',
  glass: '#0d0806',
  paper: '#fff4e3',
  red: '#ff5a4e',
  sky: '#4dd8ff',
  sun: '#ffcb3d',
  green: '#34e07a',
  pink: '#ff7cc4',
};
/* Mugshot's colours, from client/mugshot/common.css. */
const M = {
  ink: '#1b1d0e',
  paper: '#fff7e3',
  wall: '#e9dfb4',
  olive: '#7d8a3c',
  sun: '#ffcb3d',
  lilac: '#b58cf5',
  orange: '#ff9d4d',
  pink: '#ff6fb5',
};
/* Squiggle's colours, from client/squiggle/common.css. */
const Q = {
  ink: '#2a0f09',
  paper: '#fff7e3',
  wood: '#c58a4c',
  sun: '#ffcb3d',
  mint: '#3ae3a4',
  pink: '#ff6fb5',
  sky: '#63aef0',
  tomato: '#ff5a4e',
};
const SPARK = 'M0 -13 L3.5 -4 L12 -5 L5 1.5 L9 10 L0 5 L-9 10 L-5 1.5 L-12 -5 L-3.5 -4 Z';

/** A paper letter tile, 26 units square. */
function fuseTile(letter: string): string {
  return `<rect x="-13" y="-11" width="26" height="26" rx="6" fill="${F.paperSide}"/>
    <rect x="-13" y="-13" width="26" height="25" rx="6" fill="${F.paper}"/>
    <text x="0" y="5.5" class="die-letter" fill="${F.ink}" stroke="none">${letter}</text>`;
}

const HEART = 'M0 9 C-15 -1 -11 -15 0 -7 C11 -15 15 -1 0 9 Z';
const STAR = 'M0 -14 L4 -5 L13 -4 L6 3 L8 12 L0 7 L-8 12 L-6 3 L-13 -4 L-4 -5 Z';

/** A little phone lying on the table, one half lit. */
function slapdashPhone(color: string): string {
  return `<rect x="-11" y="-18" width="22" height="36" rx="5" fill="${S.glass}" stroke-width="3"/>
    <rect x="-8" y="-15" width="16" height="14" rx="2.5" fill="${color}" stroke="none"/>`;
}

/** A sketch on a sheet of paper: a wonky face, 30 by 36 units. */
function mugshotSketch(color: string, mouth: string): string {
  return `<rect x="-15" y="-18" width="30" height="36" rx="3" fill="${M.paper}" stroke-width="3"/>
    <circle cx="0" cy="-1" r="9.5" fill="${color}" stroke-width="2.5"/>
    <g stroke="none" fill="${M.ink}"><circle cx="-3.5" cy="-3" r="1.6"/><circle cx="3.5" cy="-3" r="1.6"/></g>
    <path d="${mouth}" fill="none" stroke-width="2"/>`;
}

/** A pencil, pointing down. */
const MUGSHOT_PENCIL = `<path d="M-6 -20 H6 V10 L0 21 L-6 10 Z" fill="${M.sun}" stroke-width="3" stroke-linejoin="round"/>
  <path d="M-6 -20 H6 V-12 H-6 Z" fill="${M.pink}" stroke-width="3" stroke-linejoin="round"/>`;

/** A blob of paint, about 26 units across. */
const squiggleSplat = (color: string): string =>
  `<path d="M0-11C4-12 5-7 8-7C12-7 13-2 10 0C9 3 13 5 9 8C6 10 4 6 1 9C-1 13-6 12-6 8C-7 5-12 6-12 2C-12-1-8-1-8-4C-9-8-5-11-3-8C-2-7-2-11 0-11Z" transform="scale(1.3)" fill="${color}" stroke-width="2.3" stroke-linejoin="round"/>`;

/** A paintbrush with paint on it, pointing down. */
const squiggleBrush = (color: string): string =>
  `<rect x="-3.5" y="-24" width="7" height="24" rx="3" fill="${Q.wood}" stroke-width="3"/>
  <path d="M-6 0 H6 V6 C8 13 3 16 0 23 C-3 16 -8 13 -6 6 Z" fill="${color}" stroke-width="3" stroke-linejoin="round"/>`;

export const GAME_CARDS: Record<PartyKind, GameCard> = {
  fuse: {
    blurb: 'Pass the bomb round the room with a word, before its hidden fuse runs out.',
    head: `<path d="M5 -26 C8 -40 20 -42 26 -34" fill="none" stroke="${F.cord}" stroke-width="5" stroke-linecap="round"/>
      <path d="${SPARK}" transform="translate(27 -35)" fill="${F.sun}" stroke="${F.spark}" stroke-width="2"/>
      <rect x="-9" y="-32" width="18" height="12" rx="3" fill="${F.cap}" stroke-width="3" transform="rotate(10 0 -26)"/>
      <circle cx="0" cy="4" r="30" fill="${F.bomb}" stroke-width="3.5"/>
      <ellipse cx="-13" cy="-9" rx="7" ry="4.5" fill="${F.paper}" stroke="none" transform="rotate(-35 -13 -9)"/>
      <g stroke="none">
        <circle cx="-9" cy="4" r="4.5" fill="${F.paper}"/><circle cx="9" cy="4" r="4.5" fill="${F.paper}"/>
        <circle cx="-8.4" cy="5" r="2.3" fill="${F.ink}"/><circle cx="9.6" cy="5" r="2.3" fill="${F.ink}"/>
      </g>
      <ellipse cx="0" cy="17" rx="5" ry="4" fill="${F.ink}" stroke="none"/>`,
    bits: [
      {
        x: 22,
        y: -8,
        r: -14,
        svg: `<path d="${SPARK}" transform="scale(1.3)" fill="${F.sun}" stroke-width="2.5"/>`,
      },
      { x: 0, y: 34, r: -10, svg: fuseTile('I') },
      { x: 126, y: 6, r: 12, svg: fuseTile('N') },
      { x: 160, y: 66, r: 20, svg: fuseTile('G') },
      {
        x: 174,
        y: 124,
        r: -8,
        svg: `<path d="${SPARK}" transform="scale(1.1)" fill="${F.spark}" stroke-width="2.5"/>`,
      },
    ],
  },
  slapdash: {
    blurb: 'Put every phone on the table, then find your icon and slap it first.',
    head: `<rect x="-25" y="-40" width="50" height="78" rx="11" fill="${S.glass}"/>
      <rect x="-19" y="-34" width="38" height="32" rx="5" fill="${S.red}" stroke="none"/>
      <rect x="-19" y="0" width="38" height="32" rx="5" fill="${S.sky}" stroke="none"/>
      <g stroke="none">
        <circle cx="-9" cy="-18" r="5.5" fill="${S.paper}"/><circle cx="9" cy="-18" r="5.5" fill="${S.paper}"/>
        <circle cx="-8.2" cy="-17" r="2.8" fill="${S.ink}"/><circle cx="9.8" cy="-17" r="2.8" fill="${S.ink}"/>
      </g>
      <path d="M-10 12 Q0 25 10 12 Z" fill="${S.ink}" stroke-width="3" stroke-linejoin="round"/>`,
    bits: [
      { x: 22, y: -8, r: -18, svg: slapdashPhone(S.sun) },
      { x: 0, y: 36, r: 14, svg: slapdashPhone(S.green) },
      { x: 126, y: 6, r: 16, svg: slapdashPhone(S.pink) },
      { x: 162, y: 60, r: -12, svg: slapdashPhone(S.sky) },
      { x: 174, y: 122, r: 24, svg: slapdashPhone(S.red) },
    ],
  },
  mugshot: {
    blurb: 'Glimpse a suspect, sketch them from memory, and see if the room can pick them out.',
    head: `<ellipse cx="-30" cy="2" rx="6" ry="8" fill="${M.lilac}"/><ellipse cx="30" cy="2" rx="6" ry="8" fill="${M.lilac}"/>
      <path d="M-29 -10 C-29 -34 29 -34 29 -10 V8 C29 26 16 34 0 34 C-16 34 -29 26 -29 8 Z" fill="${M.lilac}"/>
      <path d="M-31 -8 C-34 -36 -6 -46 6 -38 C24 -42 35 -26 30 -8 C22 -20 -4 -14 -12 -22 C-16 -14 -26 -16 -31 -8 Z" fill="${M.orange}" stroke-linejoin="round"/>
      <g stroke="none">
        <circle cx="-11" cy="0" r="6" fill="${M.paper}"/><circle cx="11" cy="0" r="6" fill="${M.paper}"/>
        <circle cx="-8.5" cy="1" r="3" fill="${M.ink}"/><circle cx="13.5" cy="1" r="3" fill="${M.ink}"/>
      </g>
      <path d="M-19 -9 L-5 -6 M5 -9 L19 -12" fill="none" stroke-width="4" stroke-linecap="round"/>
      <path d="M-10 19 Q4 23 12 13" fill="none" stroke-width="3.5" stroke-linecap="round"/>`,
    bits: [
      { x: 22, y: -8, r: -14, svg: mugshotSketch(M.pink, 'M-4 3 Q0 7 4 3') },
      { x: 0, y: 36, r: 24, svg: MUGSHOT_PENCIL },
      { x: 126, y: 6, r: 12, svg: mugshotSketch(M.orange, 'M-4 5 Q0 1 4 5') },
      { x: 162, y: 62, r: -24, svg: MUGSHOT_PENCIL },
      { x: 174, y: 124, r: -8, svg: mugshotSketch(M.lilac, 'M-4 4 H4') },
    ],
  },
  squiggle: {
    blurb: 'Take turns to draw a word while everyone else races to guess it.',
    head: `<path d="M-26 -14 C-32 -44 26 -50 32 -22 C34 -12 22 -8 24 2 C28 24 8 36 -8 33 C-34 28 -36 4 -26 -14 Z" fill="${Q.wood}" stroke-linejoin="round"/>
      <g stroke-width="2.5">
        <circle cx="-13" cy="-24" r="6" fill="${Q.tomato}"/><circle cx="4" cy="-29" r="6" fill="${Q.sun}"/>
        <circle cx="19" cy="-21" r="6" fill="${Q.mint}"/><circle cx="-22" cy="16" r="5" fill="${Q.sky}"/>
      </g>
      <g stroke="none">
        <circle cx="-11" cy="-3" r="6" fill="${Q.paper}"/><circle cx="9" cy="-3" r="6" fill="${Q.paper}"/>
        <circle cx="-9.5" cy="-2" r="3" fill="${Q.ink}"/><circle cx="10.5" cy="-2" r="3" fill="${Q.ink}"/>
      </g>
      <path d="M-11 13 Q0 25 11 12 Z" fill="${Q.ink}" stroke-width="3" stroke-linejoin="round"/>`,
    bits: [
      { x: 22, y: -8, r: -14, svg: squiggleSplat(Q.mint) },
      { x: 0, y: 36, r: 24, svg: squiggleBrush(Q.pink) },
      { x: 126, y: 6, r: 12, svg: squiggleSplat(Q.pink) },
      { x: 162, y: 62, r: -24, svg: squiggleBrush(Q.sky) },
      { x: 174, y: 124, r: 30, svg: squiggleSplat(Q.sun) },
    ],
  },
  wobble: {
    blurb: 'Race to spell words on a board of letter dice.',
    head: `<rect x="-32" y="-28" width="64" height="62" rx="16" fill="${W.boneSide}"/>
      <rect x="-32" y="-32" width="64" height="60" rx="16" fill="${W.bone}"/>
      <g stroke="none">
        <circle cx="-11" cy="-8" r="5" fill="${W.ink}"/><circle cx="11" cy="-8" r="5" fill="${W.ink}"/>
        <circle cx="-9.4" cy="-9.6" r="1.7" fill="${W.bone}"/><circle cx="12.6" cy="-9.6" r="1.7" fill="${W.bone}"/>
        <circle cx="-21" cy="5" r="4.5" fill="${W.gum}" opacity="0.55"/>
        <circle cx="21" cy="5" r="4.5" fill="${W.gum}" opacity="0.55"/>
      </g>
      <path d="M-12 5 Q0 17 12 5" fill="none" stroke-width="3.5"/>`,
    bits: [
      { x: 22, y: -8, r: -14, svg: wobbleDie('W', true) },
      { x: 0, y: 34, r: -10, svg: wobbleDie('O', true) },
      { x: 126, y: 8, r: 12, svg: wobbleDie('R', true) },
      { x: 160, y: 66, r: 20, svg: wobbleDie('D', true) },
      { x: 174, y: 124, r: -8, svg: wobbleDie('S', true) },
    ],
  },
  gauntlet: {
    blurb: 'Survive a gauntlet of ten-second minigames and be the last one standing.',
    head: `<path d="M-26 34 V-4 C-26 -40 26 -40 26 -4 V34 Z" fill="${G.lilac}"/>
      <ellipse cx="0" cy="9" rx="15" ry="12" fill="${G.paper}" stroke="none"/>
      <g stroke="none">
        <circle cx="-9" cy="-10" r="4.2" fill="${G.ink}"/><circle cx="9" cy="-10" r="4.2" fill="${G.ink}"/>
        <circle cx="-7.7" cy="-11.4" r="1.4" fill="${G.paper}"/><circle cx="10.3" cy="-11.4" r="1.4" fill="${G.paper}"/>
      </g>
      <ellipse cx="0" cy="3" rx="7" ry="5" fill="${G.hot}" stroke-width="2.5"/>
      <rect x="-3.5" y="13" width="7" height="6" rx="1.5" fill="${G.paper}" stroke-width="2"/>`,
    bits: [
      {
        x: 22,
        y: -6,
        r: -16,
        svg: `<path d="${HEART}" transform="scale(1.6)" fill="${G.hot}" stroke-width="2"/>`,
      },
      {
        x: 2,
        y: 30,
        r: -8,
        svg: `<path d="${HEART}" transform="scale(1.4)" fill="${G.hot}" stroke-width="2.2"/>`,
      },
      { x: 120, y: 4, r: 14, svg: `<path d="${STAR}" fill="${G.sun}" stroke-width="3"/>` },
      {
        x: 162,
        y: 50,
        r: 10,
        svg: `<path d="M0 12 C-3 22 4 28 -1 38" fill="none" stroke-width="2"/>
          <path d="M-4 15 L4 15 L0 9 Z" fill="${G.sky}" stroke-width="2.5"/>
          <ellipse cx="0" cy="-6" rx="15" ry="18" fill="${G.sky}" stroke-width="3"/>
          <ellipse cx="-6" cy="-12" rx="3" ry="6" fill="${G.paper}" stroke="none" transform="rotate(25 -6 -12)"/>`,
      },
      {
        x: 172,
        y: 124,
        r: 28,
        svg: `<path d="M0 2 L0 28" stroke-width="5"/>
          <rect x="-14" y="-12" width="28" height="16" rx="4" fill="${G.sun}" stroke-width="3"/>`,
      },
    ],
  },
};
