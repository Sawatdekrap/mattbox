import { formatScore } from '../../../src/game/gauntlet/minigames';
import { MOLE_HOLES, molesPlan, SINK_MS, whackValue } from '../../../src/game/gauntlet/moles';
import type { MolesPlan, Pop, PopKind } from '../../../src/game/gauntlet/moles';
import { buzz, el, replay, sound, svg, svgEl, svgShapes } from '../common';
import { burst, flash, floatText, shake } from '../fx';
import { everyFrame, svgPoint } from './context';
import type { GameContext, RunningGame } from './context';
import './moles.css';

/**
 * The garden, in its own units. Phones letterbox it, so every player gets the same holes, and the
 * holes sit far enough apart never to overlap. The fence and sky fill the top.
 */
const BOARD_W = 100;
const BOARD_H = 160;
/** The holes' middles: two across, three down, below the fence. */
export const HOLES = Array.from({ length: MOLE_HOLES }, (_, index) => ({
  x: index % 2 === 0 ? 25 : 75,
  y: 60 + Math.floor(index / 2) * 45,
}));
/** A hole's mound, and the dark pit inside it. */
const MOUND = { rx: 21, ry: 8.5 };
const PIT = { rx: 16.5, ry: 6 };
/** Shrinks the art (drawn about 100 across, standing on 0,0) down to the garden's units. */
const ART_SCALE = 0.28;
/** How far down something sits when it's out of sight, below its hole's lip. */
const HIDE = 50;
/** How far down a fake-out peeks from: just its eyes and the top of its head show. */
const PEEK_DEPTH = 14;
/** How long something takes to pop up. A fake-out creeps up slower. */
const RISE_MS = 120;
const PEEK_RISE_MS = 200;
/** A whacked one stays up this long, seeing stars, before it sinks. */
const HIT_HOLD_MS = 260;
/** A tap just after something starts to sink still counts. */
const TAP_GRACE_MS = 80;
/** A run of this many moles with no wrong whack is cheered. */
const STREAK = 5;

const MOLE_BODY = `<path class="fur" d="M-40 40 V-50 C-40 -94 40 -94 40 -50 V40 Z"/>
  <ellipse class="face" cx="0" cy="-36" rx="27" ry="24"/>
  <path class="whisk" d="M-12 -40 L-40 -47 M-12 -35 L-40 -31 M12 -40 L40 -47 M12 -35 L40 -31"/>
  <ellipse class="nose" cx="0" cy="-44" rx="11" ry="8"/>
  <g class="paw"><ellipse cx="-28" cy="-4" rx="14" ry="9"/><ellipse cx="28" cy="-4" rx="14" ry="9"/></g>
  <path class="claw" d="M-36 -8 V0 M-28 -10 V1 M-20 -8 V0 M20 -8 V0 M28 -10 V1 M36 -8 V0"/>`;
const STARS = `<g class="stars">
  <path class="star" d="M-30 -104 l3 6 7 1 -5 5 1 7 -6 -3 -6 3 1 -7 -5 -5 7 -1 Z"/>
  <path class="star" d="M28 -110 l3 6 7 1 -5 5 1 7 -6 -3 -6 3 1 -7 -5 -5 7 -1 Z"/>
  <path class="star" d="M0 -122 l3 6 7 1 -5 5 1 7 -6 -3 -6 3 1 -7 -5 -5 7 -1 Z"/></g>`;

const BUNNY_EARS = `<g class="ears">
  <ellipse class="fur" cx="-17" cy="-106" rx="11" ry="34" transform="rotate(-10 -17 -106)"/>
  <ellipse class="inner" cx="-17" cy="-104" rx="5" ry="23" transform="rotate(-10 -17 -104)"/>
  <ellipse class="fur" cx="17" cy="-106" rx="11" ry="34" transform="rotate(10 17 -106)"/>
  <ellipse class="inner" cx="17" cy="-104" rx="5" ry="23" transform="rotate(10 17 -104)"/></g>`;
const BUNNY_PAWS = `<path class="paw" d="M-34 0 a10 8 0 0 1 20 0 Z M14 0 a10 8 0 0 1 20 0 Z"/>`;
const GNOME_BODY = `<path class="coat" d="M-38 40 V-18 C-38 -38 38 -38 38 -18 V40 Z"/>
  <path class="beard" d="M-30 -52 C-36 -20 -14 6 0 10 C14 6 36 -20 30 -52 Z"/>`;
const GNOME_HAT = `<path class="hat" d="M-32 -66 C-22 -110 6 -150 30 -138 C14 -126 16 -100 32 -66 Z"/>
  <path class="band" d="M-33 -70 Q0 -60 33 -70 V-63 Q0 -53 -33 -63 Z"/>`;

/**
 * A mole mask: a brown felt sock-puppet hood with button eyes, a pompom nose and stitched seams. It
 * covers a bunny's or gnome's head, but their ears, hat and body still show.
 */
const MASK = `<g class="mask">
  <path class="felt" d="M-41 -8 C-47 -50 -42 -98 0 -98 C42 -98 47 -50 41 -8 Q31 -14 21 -8 Q11 -2 0 -8 Q-11 -14 -21 -8 Q-31 -2 -41 -8 Z"/>
  <path class="seam" d="M-38 -17 Q-19 -11 0 -17 Q19 -11 38 -17 M0 -97 V-72"/>
  <circle class="button" cx="-15" cy="-48" r="8"/><circle class="button" cx="15" cy="-48" r="8"/>
  <path class="thread" d="M-18 -51 L-12 -45 M-12 -51 L-18 -45 M12 -51 L18 -45 M18 -51 L12 -45"/>
  <ellipse class="pompom" cx="0" cy="-32" rx="10" ry="7"/>
  <path class="seam" d="M-10 -22 Q0 -16 10 -22"/></g>`;
/** The mask, knocked half off by the mallet. */
const MASK_OFF = `<g class="mask-off" transform="translate(30 -76) rotate(32) scale(0.55)">${MASK}</g>`;

/** What pops up, drawn about 100 across and standing on 0,0, and how it looks once whacked. */
const ART: Record<PopKind, { up: string; hit: string }> = {
  mole: {
    up: `${MOLE_BODY}
      <circle class="eye" cx="-15" cy="-60" r="6"/><circle class="eye" cx="15" cy="-60" r="6"/>
      <circle class="glint" cx="-13" cy="-62" r="2"/><circle class="glint" cx="17" cy="-62" r="2"/>
      <rect class="tooth" x="-6" y="-34" width="12" height="9" rx="2"/>`,
    hit: `${MOLE_BODY}
      <ellipse class="lump" cx="6" cy="-88" rx="14" ry="10"/>
      <path class="x-eye" d="M-21 -66 L-9 -54 M-9 -66 L-21 -54 M9 -66 L21 -54 M21 -66 L9 -54"/>
      <path class="tongue" d="M-7 -33 Q0 -14 7 -33 Z"/>
      ${STARS}`,
  },
  bunny: {
    up: `${BUNNY_EARS}
      <path class="fur" d="M-38 40 V-44 C-38 -86 38 -86 38 -44 V40 Z"/>
      <circle class="cheek" cx="-22" cy="-34" r="7"/><circle class="cheek" cx="22" cy="-34" r="7"/>
      <circle class="eye" cx="-14" cy="-54" r="7"/><circle class="eye" cx="14" cy="-54" r="7"/>
      <circle class="glint" cx="-12" cy="-57" r="2.5"/><circle class="glint" cx="16" cy="-57" r="2.5"/>
      <path class="nose" d="M-6 -42 H6 L0 -36 Z"/>
      <path class="mouth" d="M-8 -30 Q-4 -26 0 -32 Q4 -26 8 -30"/>
      ${BUNNY_PAWS}`,
    hit: `<g class="ears droop"><ellipse class="fur" cx="-30" cy="-84" rx="11" ry="30" transform="rotate(-55 -30 -84)"/>
      <ellipse class="fur" cx="30" cy="-84" rx="11" ry="30" transform="rotate(55 30 -84)"/></g>
      <path class="fur" d="M-38 40 V-44 C-38 -86 38 -86 38 -44 V40 Z"/>
      <circle class="cheek" cx="-22" cy="-34" r="7"/><circle class="cheek" cx="22" cy="-34" r="7"/>
      <path class="shut" d="M-20 -60 L-9 -54 L-20 -48 M20 -60 L9 -54 L20 -48"/>
      <path class="tear" d="M-24 -46 q-5 9 0 12 q5 -3 0 -12 Z M24 -46 q-5 9 0 12 q5 -3 0 -12 Z"/>
      <path class="nose" d="M-6 -42 H6 L0 -36 Z"/>
      <path class="wail" d="M-9 -24 Q0 -36 9 -24 Z"/>
      ${BUNNY_PAWS}`,
  },
  gnome: {
    up: `${GNOME_BODY}
      <ellipse class="skin" cx="0" cy="-58" rx="25" ry="15"/>
      <circle class="ink" cx="-10" cy="-61" r="3.5"/><circle class="ink" cx="10" cy="-61" r="3.5"/>
      <circle class="nose" cx="0" cy="-51" r="8"/>
      ${GNOME_HAT}`,
    hit: `${GNOME_BODY}
      <ellipse class="skin" cx="0" cy="-58" rx="25" ry="15"/>
      <path class="x-eye" d="M-14 -65 L-6 -57 M-6 -65 L-14 -57 M6 -65 L14 -57 M14 -65 L6 -57"/>
      <circle class="nose" cx="0" cy="-51" r="8"/>
      <path class="hat" d="M-30 -66 C-30 -84 -6 -96 22 -100 C30 -92 26 -80 34 -66 Z"/>
      <path class="band" d="M-33 -70 Q0 -60 33 -70 V-63 Q0 -53 -33 -63 Z"/>
      ${STARS}`,
  },
  bomb: {
    up: `<circle class="shell" cx="0" cy="-42" r="38"/>
      <ellipse class="shine" cx="-16" cy="-58" rx="8" ry="13" transform="rotate(35 -16 -58)"/>
      <rect class="cap" x="-11" y="-88" width="22" height="12" rx="3"/>
      <path class="fuse" d="M0 -88 Q4 -106 20 -110"/>
      <g class="spark"><path d="M22 -112 l4 -12 3 11 11 -5 -7 10 12 3 -12 3 6 10 -10 -6 -3 11 -3 -11 -10 6 5 -10 -12 -4 12 -2 -7 -9 11 5 Z"/></g>
      <path class="brow" d="M-24 -54 L-6 -46 M24 -54 L6 -46"/>
      <circle class="eye-w" cx="-13" cy="-40" r="7"/><circle class="eye-w" cx="13" cy="-40" r="7"/>
      <circle class="ink" cx="-11" cy="-39" r="3.5"/><circle class="ink" cx="11" cy="-39" r="3.5"/>`,
    hit: `<path class="boom" d="M0 -120 L14 -84 L50 -104 L34 -66 L72 -60 L38 -38 L60 -6 L20 -16 L8 20 L-8 -14 L-44 4 L-30 -30 L-70 -44 L-34 -62 L-54 -100 L-16 -82 Z"/>
      <path class="boom-core" d="M0 -96 L10 -70 L34 -82 L24 -56 L48 -48 L22 -36 L32 -12 L6 -22 L-4 0 L-10 -24 L-32 -14 L-22 -38 L-46 -48 L-22 -58 L-32 -82 L-10 -68 Z"/>`,
  },
};

/** Bunnies and gnomes in a mole mask. Whacked, the mask flies half off and shows who it was. */
const MASKED: Record<'bunny' | 'gnome', { up: string; hit: string }> = {
  bunny: {
    up: `${BUNNY_EARS}
      <path class="fur" d="M-38 40 V-44 C-38 -86 38 -86 38 -44 V40 Z"/>
      ${MASK}
      ${BUNNY_PAWS}`,
    hit: `${ART.bunny.hit}${MASK_OFF}`,
  },
  gnome: {
    up: `${GNOME_BODY}${MASK}${GNOME_HAT}`,
    hit: `${ART.gnome.hit}${MASK_OFF}`,
  },
};

/** The garden behind the holes: sky, sun, clouds, hills, a picket fence, flowers and grass. */
const GARDEN = [
  `<rect class="sky" width="${BOARD_W}" height="40"/>`,
  '<circle class="sun" cx="84" cy="9" r="6"/>',
  '<path class="cloud" d="M8 14 a4 4 0 0 1 6 -4 a5 5 0 0 1 9 1 a3.5 3.5 0 0 1 2 6.5 H10 a3.5 3.5 0 0 1 -2 -3.5 Z"/>',
  '<path class="cloud" d="M48 9 a3 3 0 0 1 5 -3 a4 4 0 0 1 7 1 a3 3 0 0 1 1 5 H50 a2.5 2.5 0 0 1 -2 -3 Z"/>',
  '<path class="hill far" d="M0 24 Q14 14 30 22 Q46 12 64 21 Q80 13 100 20 V40 H0 Z"/>',
  '<path class="hill" d="M0 30 Q20 22 40 28 Q62 20 80 27 Q92 23 100 25 V40 H0 Z"/>',
  `<rect class="grass" y="34" width="${BOARD_W}" height="${BOARD_H - 34}"/>`,
  `<rect class="shade" y="34" width="${BOARD_W}" height="2.5"/>`,
  `<rect class="rail" y="23" width="${BOARD_W}" height="2.4"/>`,
  `<rect class="rail" y="29.5" width="${BOARD_W}" height="2.4"/>`,
  ...Array.from(
    { length: 15 },
    (_, index) =>
      `<path class="picket" d="M${index * 7 + 0.5} 35.5 V21 L${index * 7 + 2.75} 18 L${index * 7 + 5} 21 V35.5 Z"/>`
  ),
  ...[
    [6, 40],
    [38, 39],
    [63, 41],
    [94, 39],
    [50, 84],
    [50, 128],
  ].map(
    ([x, y]) => `<g class="flower" transform="translate(${x} ${y})">
      <circle cx="0" cy="-1.6" r="1.3"/><circle cx="1.5" cy="-0.5" r="1.3"/><circle cx="0.9" cy="1.3" r="1.3"/>
      <circle cx="-0.9" cy="1.3" r="1.3"/><circle cx="-1.5" cy="-0.5" r="1.3"/><circle class="middle" r="0.9"/></g>`
  ),
  ...[
    [50, 60],
    [6, 84],
    [94, 84],
    [8, 130],
    [92, 128],
    [50, 104],
    [50, 152],
  ].map(([x, y]) => `<path class="tuft" d="M${x - 3} ${y} l1.5 -4 l1.5 3 l1.5 -5 l1.5 6"/>`),
].join('');

/** The mallet, swinging round its grip at 0,0: its head lands at -20,7, face down. */
const MALLET = `<rect class="handle" x="-20" y="-2" width="22" height="4" rx="2"/>
  <rect class="head" x="-28" y="-9" width="16" height="16" rx="3"/>
  <rect class="band" x="-24" y="-9" width="3" height="16"/><rect class="band" x="-19" y="-9" width="3" height="16"/>`;

interface LivePop {
  pop: Pop;
  /** Moves up and down; the art inside it squishes when whacked. */
  node: SVGGElement;
  art: SVGGElement;
  /** When it was whacked, in ms from the start. */
  hitAt?: number;
}

let clips = 0;

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));
/** Overshoots a little, then settles: a pop up out of the ground. */
const easeOutBack = (t: number) => 1 + 2.2 * (t - 1) ** 3 + 1.2 * (t - 1) ** 2;

/**
 * Whack-a-Mole: moles pop up out of six holes. Tap one to whack it for a point before it sinks back
 * down. Bunnies, garden gnomes and (when hard) bombs pop up too, and whacking one costs points. Each
 * level more pop up at once, they stay up for less time, and the bar rises. The tutorial passes a
 * plan of its own.
 */
export function runMoles(
  ctx: GameContext,
  plan: MolesPlan = molesPlan(ctx.seed, ctx.level)
): RunningGame {
  clips += 1;
  const clipId = `wm-clip-${clips}`;
  const drawing = svg(
    `<svg viewBox="0 0 ${BOARD_W} ${BOARD_H}" preserveAspectRatio="xMidYMid meet"></svg>`,
    'wm-board'
  );
  const clip = svgEl('clipPath', { id: clipId });
  clip.append(
    svgEl('rect', { x: -MOUND.rx, y: -60, width: MOUND.rx * 2, height: 60 }),
    svgEl('ellipse', { cx: 0, cy: 0, rx: PIT.rx, ry: PIT.ry })
  );
  const edge = svgEl('clipPath', { id: `${clipId}-edge` });
  edge.append(svgEl('rect', { width: BOARD_W, height: BOARD_H, rx: 4 }));
  const defs = svgEl('defs');
  defs.append(clip, edge);
  const garden = svgEl('g', { class: 'wm-garden', 'clip-path': `url(#${clipId}-edge)` });
  garden.append(...svgShapes(GARDEN));
  const outline = svgEl('rect', { class: 'wm-edge', width: BOARD_W, height: BOARD_H, rx: 4 });
  drawing.append(defs, garden, outline);

  /** Where each hole's pop goes, between its back and its front lip. */
  const slots = HOLES.map(({ x, y }) => {
    const hole = svgEl('g', { class: 'wm-hole', transform: `translate(${x} ${y})` });
    const slot = svgEl('g', { 'clip-path': `url(#${clipId})` });
    const front = `M${-MOUND.rx} 0 A${MOUND.rx} ${MOUND.ry} 0 0 0 ${MOUND.rx} 0`;
    hole.append(
      svgEl('ellipse', { class: 'mound', rx: MOUND.rx, ry: MOUND.ry }),
      svgEl('ellipse', { class: 'pit', rx: PIT.rx, ry: PIT.ry }),
      slot,
      svgEl('path', {
        class: 'lip',
        d: `${front} L${PIT.rx} 0 A${PIT.rx} ${PIT.ry} 0 0 1 ${-PIT.rx} 0 Z`,
      }),
      svgEl('path', { class: 'rim', d: front })
    );
    drawing.append(hole);
    return slot;
  });
  const mallets = svgEl('g');
  drawing.append(mallets);

  const count = el('b', '', '0');
  const hud = el('div', 'wm-hud', count, el('span', '', 'moles'));
  const wrap = el('div', 'wm-wrap', drawing);
  ctx.stage.append(el('div', 'wm', hud, wrap));

  let next = 0;
  let live: LivePop[] = [];
  let score = 0;
  let decoys = 0;
  let streak = 0;
  let done = false;

  const detail = () => ({ decoys });

  /** A point in the garden as a point on the screen, for effects. */
  const onScreen = (x: number, y: number): [number, number] => {
    const matrix = drawing.getScreenCTM();
    if (!matrix) return [0, 0];
    const point = new DOMPoint(x, y).matrixTransform(matrix);
    return [point.x, point.y];
  };

  const drawArt = (thing: LivePop, which: 'up' | 'hit') => {
    const { kind, mask } = thing.pop;
    const art = mask && kind !== 'mole' && kind !== 'bomb' ? MASKED[kind] : ART[kind];
    thing.art.replaceChildren(...svgShapes(art[which]));
  };

  const spawn = (pop: Pop) => {
    const node = svgEl('g', {
      class: `wm-pop ${pop.kind}${pop.peek ? ' peek' : ''}`,
      transform: `translate(0 ${HIDE})`,
    });
    const art = svgEl('g', { class: 'art', transform: `scale(${ART_SCALE})` });
    const squish = svgEl('g', { class: 'squish' });
    squish.append(art);
    node.append(squish);
    slots[pop.hole].append(node);
    const thing: LivePop = { pop, node, art };
    drawArt(thing, 'up');
    live.push(thing);
  };

  /** Moves it up or down its hole. False once it has sunk out of sight, to be cleared away. */
  const move = (thing: LivePop, ms: number): boolean => {
    const { pop, hitAt } = thing;
    const sinkAt = hitAt === undefined ? pop.downAt : hitAt + HIT_HOLD_MS;
    const sink = clamp01((ms - sinkAt) / SINK_MS);
    if (sink >= 1) {
      thing.node.remove();
      return false;
    }
    let y: number;
    let x = 0;
    if (pop.peek) {
      // Creeps up to just its eyes, glances about, and ducks back down.
      const rise = clamp01((ms - pop.upAt) / PEEK_RISE_MS);
      const height = (1 - (1 - rise) ** 2) * (1 - sink * sink);
      y = HIDE - (HIDE - PEEK_DEPTH) * height;
      x = Math.sin(ms / 70) * 0.7 * height;
    } else {
      const height = easeOutBack(clamp01((ms - pop.upAt) / RISE_MS)) * (1 - sink * sink);
      y = HIDE * (1 - height);
    }
    thing.node.setAttribute('transform', `translate(${x.toFixed(2)} ${y.toFixed(2)})`);
    return true;
  };

  /** Swings the mallet down onto a hole: at head height if something's up, else on the ground. */
  const swing = (hole: number, high: boolean) => {
    const { x, y } = HOLES[hole];
    const mallet = svgEl('g', {
      class: 'wm-mallet',
      transform: `translate(${x + 20} ${y - (high ? 27 : 10)})`,
    });
    const arm = svgEl('g', { class: 'arm' });
    arm.append(...svgShapes(MALLET));
    mallet.append(arm);
    mallets.append(mallet);
    setTimeout(() => mallet.remove(), 260);
  };

  const whackMole = (thing: LivePop) => {
    const { x, y } = HOLES[thing.pop.hole];
    const [sx, sy] = onScreen(x, y - 20);
    burst(sx, sy, { count: 8, spread: 60, size: 8, colors: ['#ffd23f', '#fff8ec'] });
    sound.bonk();
    buzz(12);
    streak += 1;
    if (streak % STREAK === 0) {
      ctx.event('combo', streak);
      sound.streak(Math.min(6, 2 + streak / STREAK));
      floatText(sx, sy - 30, `${streak} in a row!`, 'good');
    }
  };

  const whackDecoy = (thing: LivePop, cost: number) => {
    const { x, y } = HOLES[thing.pop.hole];
    const [sx, sy] = onScreen(x, y - 20);
    decoys += 1;
    streak = 0;
    floatText(sx, sy - 24, thing.pop.mask ? `Fooled! −${cost}` : `−${cost}`, 'bad');
    if (thing.pop.kind === 'bomb') {
      burst(sx, sy, {
        count: 22,
        spread: 120,
        size: 10,
        colors: ['#ff8a3d', '#ffd23f', '#15122b'],
      });
      flash('#ff8a3d', 0.5);
      shake('big');
      sound.boom();
      buzz([80, 40, 120]);
      ctx.event('bomb');
    } else {
      shake('small');
      sound.bad();
      buzz([40, 30, 40]);
      ctx.event('decoy');
    }
  };

  const onTap = (event: PointerEvent) => {
    event.preventDefault();
    const ms = ctx.now() - ctx.startsAt;
    if (done || ms < 0) return;
    const [x, y] = svgPoint(drawing, event);
    let hole = 0;
    for (const [index, spot] of HOLES.entries()) {
      const best = HOLES[hole];
      if (Math.hypot(spot.x - x, spot.y - 12 - y) < Math.hypot(best.x - x, best.y - 12 - y)) {
        hole = index;
      }
    }
    const thing = live.find(
      ({ pop, hitAt }) =>
        pop.hole === hole && hitAt === undefined && ms >= pop.upAt && ms < pop.downAt + TAP_GRACE_MS
    );
    swing(hole, thing !== undefined && !thing.pop.peek);
    if (!thing || thing.pop.peek) {
      // A fake-out ducks before the mallet lands: nothing lost, nothing gained.
      if (thing) {
        const [sx, sy] = onScreen(HOLES[hole].x, HOLES[hole].y - 16);
        floatText(sx, sy, 'Fake!', 'cool');
      }
      sound.whiff();
      return;
    }
    thing.hitAt = ms;
    drawArt(thing, 'hit');
    thing.node.classList.add('hit');
    replay(thing.art.parentElement!, 'bonk');
    const value = whackValue(thing.pop.kind);
    score += value;
    if (value > 0) whackMole(thing);
    else whackDecoy(thing, -value);
    count.textContent = String(score);
    replay(count, 'bump');
    ctx.report(score, false, score, detail());
  };

  const stop = everyFrame(() => {
    const time = ctx.now();
    const ms = time - ctx.startsAt;
    while (next < plan.pops.length && plan.pops[next].upAt <= ms) {
      spawn(plan.pops[next]);
      next += 1;
    }
    live = live.filter(thing => move(thing, ms));
    if (!done && time >= ctx.endsAt) {
      done = true;
      wrap.classList.add('over');
      const [x, y] = onScreen(BOARD_W / 2, BOARD_H / 2);
      floatText(
        x,
        y,
        formatScore('moles', Math.max(0, score)),
        score >= ctx.threshold ? 'good' : 'bad'
      );
      ctx.report(score, true, score, detail());
    }
  });

  wrap.addEventListener('pointerdown', onTap);
  ctx.report(0, false, 0);

  return {
    destroy() {
      stop();
    },
  };
}
