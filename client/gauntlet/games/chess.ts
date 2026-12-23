import {
  capture,
  CHESS_BOARDS,
  chessPlan,
  chessScore,
  isCleared,
  isDeadEnd,
  legalCaptures,
  reachOf,
  startState,
} from '../../../src/game/gauntlet/chess';
import type {
  ChessBoard,
  ChessPlan,
  ChessState,
  PieceKind,
  TargetKind,
} from '../../../src/game/gauntlet/chess';
import { formatScore } from '../../../src/game/gauntlet/minigames';
import { buzz, el, replay, sound, svg, svgEl, svgShapes } from '../common';
import { bigText, burst, centerOf, flash, floatText, shake, shockwave } from '../fx';
import { everyFrame, svgPoint } from './context';
import type { GameContext, RunningGame } from './context';
import './chess.css';

/** One square, in SVG units. Pieces are drawn in a box this size with their base at the bottom. */
export const CELL = 100;
/** The frame around the board, in SVG units. */
export const RIM = 9;
/** How long the hero takes to slide to its prey. */
const MOVE_MS = 150;
/** How long a dead end shows before the board resets. */
const STUCK_MS = 700;
/** How long a cleared board takes to slide away, as chess.css times it. */
const SWAP_MS = 420;

/** The base every piece stands on. */
const BASE = '<path class="pc-body" d="M24 88 Q24 77 35 77 H65 Q76 77 76 88 Z"/>';

/**
 * Chunky cartoon pieces, each in a 100 × 100 box. Drawn rather than typed: chess glyphs turn into
 * emoji on some phones.
 */
const ART: Record<TargetKind, string> = {
  pawn: `<path class="pc-body" d="M36 78 Q40 64 43 57 H57 Q60 64 64 78 Z"/>
    <rect class="pc-body" x="35" y="50" width="30" height="9" rx="4.5"/>
    <circle class="pc-body" cx="50" cy="35" r="15"/>
    <path class="pc-shine" d="M42 29 Q44 25 48 24"/>`,
  rook: `<path class="pc-body" d="M34 78 L37 46 H63 L66 78 Z"/>
    <path class="pc-body" d="M29 47 V20 H39 V29 H45 V20 H55 V29 H61 V20 H71 V47 Z"/>
    <path class="pc-line" d="M38 60 H62"/>
    <path class="pc-shine" d="M35 26 V38"/>`,
  bishop: `<path class="pc-body" d="M36 78 Q38 70 41 64 H59 Q62 70 64 78 Z"/>
    <path class="pc-body" d="M50 19 Q67 32 65 48 Q63 60 50 63 Q37 60 35 48 Q33 32 50 19 Z"/>
    <rect class="pc-body" x="37" y="59" width="26" height="8" rx="4"/>
    <circle class="pc-body" cx="50" cy="13" r="6.5"/>
    <path class="pc-line" d="M56 31 L46 45"/>
    <path class="pc-shine" d="M41 38 Q42 32 45 29"/>`,
  knight: `<path class="pc-body" d="M33 78 Q33 65 41 57 Q35 55 28 59 Q19 62 17 53 Q18 41 31 31 L35 14 L45 24 Q59 24 67 38 Q73 54 68 78 Z"/>
    <path class="pc-line" d="M47 26 Q61 35 62 58"/>
    <circle class="pc-eye" cx="38" cy="36" r="4"/>
    <circle class="pc-eye" cx="23" cy="53" r="2.2"/>`,
  queen: `<path class="pc-body" d="M34 78 L25 34 L40 50 L50 25 L60 50 L75 34 L66 78 Z"/>
    <circle class="pc-body" cx="25" cy="30" r="5.5"/>
    <circle class="pc-body" cx="50" cy="20" r="5.5"/>
    <circle class="pc-body" cx="75" cy="30" r="5.5"/>
    <path class="pc-line" d="M33 66 H67"/>`,
  king: `<path class="pc-cross-ink" d="M50 8 V30 M41 16 H59"/>
    <path class="pc-cross" d="M50 8 V30 M41 16 H59"/>
    <path class="pc-body" d="M34 78 Q27 58 36 44 H64 Q73 58 66 78 Z"/>
    <path class="pc-body" d="M36 45 Q36 29 50 29 Q64 29 64 45 Z"/>
    <path class="pc-line" d="M37 62 H63"/>
    <path class="pc-shine" d="M41 39 Q43 34 47 33"/>`,
};

const NAMES: Record<TargetKind, string> = {
  king: 'King',
  queen: 'Queen',
  rook: 'Rook',
  bishop: 'Bishop',
  knight: 'Knight',
  pawn: 'Pawn',
};

const WORDS = ['CLEAR!', 'SWEPT!', 'TIDY!', 'CHECK!', 'WIPED!', 'MATE!', 'GONE!'];

/** Slow off the mark, quick into the landing: a pounce. */
const pounce = (t: number) => 1 - (1 - t) ** 3;

/** A piece's art inside a shadow and a wobble layer, so CSS can bounce it without moving it. */
function pieceArt(kind: TargetKind): { art: SVGGElement; inner: SVGGElement } {
  const art = svgEl('g', { class: 'chs-art' });
  const inner = svgEl('g', { class: 'chs-inner' });
  inner.append(...svgShapes(BASE + ART[kind]));
  art.append(svgEl('ellipse', { class: 'chs-shadow', cx: 50, cy: 89, rx: 30, ry: 6 }), inner);
  return { art, inner };
}

interface Drawn {
  drawing: SVGSVGElement;
  /** Each black piece's node, by square. */
  pieces: Map<number, SVGGElement>;
  /** The hint ring and flash on each square, by square. */
  rings: SVGRectElement[];
  flashes: SVGRectElement[];
  hero: SVGGElement;
  heroInner: SVGGElement;
}

/**
 * Chess Sweep: a white hero against black pieces that never move. Tap a piece it can take and it
 * pounces; every move must capture. Clear the board for the next one. Run out of captures with
 * pieces left and the board starts again.
 */
export function runChess(
  ctx: GameContext,
  plan: ChessPlan = chessPlan(ctx.seed, ctx.level)
): RunningGame {
  const count = el('b', 'chs-count', '0');
  const pips = el('div', 'chs-pips');
  const need = el('span', 'chs-need', `Need ${ctx.threshold.toFixed(1)}`);
  const hud = el(
    'div',
    'chs-hud',
    el('div', 'chs-score', count, el('span', '', 'boards')),
    pips,
    need
  );
  const tagName = el('b', '', '');
  /** A little 5 × 5 diagram of how the hero moves, beside its name. */
  const tagMoves = svg('<svg viewBox="0 0 5 5"></svg>', 'chs-tagmoves');
  const tag = el('div', 'chs-tag', el('span', '', 'You are a'), tagName, tagMoves);
  const area = el('div', 'chs-area');
  const ready = el(
    'div',
    'chs-ready',
    el('b', '', 'Get ready…'),
    el('span', '', 'Every move must capture!')
  );
  const verdict = el('div', 'chs-verdict');
  const wrap = el('div', 'chs', hud, tag, area, ready, verdict);
  ctx.stage.append(wrap);

  const timers: number[] = [];
  const later = (fn: () => void, ms: number) => {
    timers.push(setTimeout(fn, ms) as unknown as number);
  };

  let index = 0;
  let board: ChessBoard = plan.boards[0];
  let state: ChessState = startState(board);
  let drawn: Drawn;
  let cleared = 0;
  let resets = 0;
  let started = false;
  let done = false;
  let safe = false;
  /** Taps wait while a dead end plays out. */
  let stuck = false;
  /** The hero's slide: from and to, in squares, and when it set off. */
  let slide = { from: board.start, to: board.start, at: -Infinity, hop: false };

  const square = (at: number) => [(at % board.size) * CELL, Math.floor(at / board.size) * CELL];
  const taken = () => board.targets.length - state.left.length;
  const score = () => chessScore(cleared, taken(), board.targets.length);
  const report = () => ctx.report(score(), false, score(), { resets });

  // ------------------------------------------------------------ drawing

  const setHeroArt = (kind: PieceKind) => {
    const { inner } = pieceArt(kind);
    drawn.heroInner.replaceChildren(...inner.children);
    tagName.textContent = NAMES[kind];
    const reach = new Set(reachOf(5, kind, 12));
    tagMoves.replaceChildren(
      ...Array.from({ length: 25 }, (_, at) => {
        let tone = (Math.floor(at / 5) + (at % 5)) % 2 ? 'dark' : 'light';
        if (at === 12) tone = 'me';
        else if (reach.has(at)) tone = 'reach';
        return svgEl('rect', {
          x: at % 5,
          y: Math.floor(at / 5),
          width: 1,
          height: 1,
          class: tone,
        });
      })
    );
  };

  /** Draws a board from scratch: the squares, a ring and a flash on each, the pieces and the hero. */
  const draw = (b: ChessBoard): Drawn => {
    const side = b.size * CELL;
    const drawing = svg(
      `<svg viewBox="${-RIM} ${-RIM} ${side + RIM * 2} ${side + RIM * 2}" preserveAspectRatio="xMidYMid meet">
        <rect class="chs-rim" x="${-RIM}" y="${-RIM}" width="${side + RIM * 2}" height="${side + RIM * 2}" rx="16"/>
      </svg>`,
      'chs-board'
    );
    const squares = svgEl('g');
    const ringLayer = svgEl('g');
    const pieceLayer = svgEl('g');
    const rings: SVGRectElement[] = [];
    const flashes: SVGRectElement[] = [];
    for (let at = 0; at < b.size * b.size; at += 1) {
      const x = (at % b.size) * CELL;
      const y = Math.floor(at / b.size) * CELL;
      const dark = (Math.floor(at / b.size) + (at % b.size)) % 2 === 1;
      squares.append(
        svgEl('rect', {
          class: `chs-sq ${dark ? 'dark' : 'light'}`,
          x,
          y,
          width: CELL,
          height: CELL,
        })
      );
      const flashRect = svgEl('rect', { class: 'chs-flash', x, y, width: CELL, height: CELL });
      const ring = svgEl('rect', {
        class: 'chs-ring',
        x: x + 7,
        y: y + 7,
        width: CELL - 14,
        height: CELL - 14,
        rx: 14,
      });
      flashes.push(flashRect);
      rings.push(ring);
      ringLayer.append(flashRect, ring);
    }
    const pieces = new Map<number, SVGGElement>();
    for (const [order, piece] of b.targets.entries()) {
      const node = svgEl('g', { class: 'chs-pc black' });
      const [x, y] = [(piece.at % b.size) * CELL, Math.floor(piece.at / b.size) * CELL];
      node.setAttribute('transform', `translate(${x} ${y})`);
      const { art } = pieceArt(piece.kind);
      art.style.setProperty('--d', `${order * 60}ms`);
      node.append(art);
      pieces.set(piece.at, node);
      pieceLayer.append(node);
    }
    const hero = svgEl('g', { class: 'chs-pc white' });
    const { art, inner } = pieceArt(b.hero);
    hero.append(art);
    pieceLayer.append(hero);
    drawing.append(squares, ringLayer, pieceLayer);
    return { drawing, pieces, rings, flashes, hero, heroInner: inner };
  };

  /** Lights the squares the hero can take, for when hints are on. */
  const markCaptures = () => {
    const can = new Set(stuck ? [] : legalCaptures(board.size, state));
    for (const [at, ring] of drawn.rings.entries()) ring.classList.toggle('can', can.has(at));
    for (const [at, node] of drawn.pieces) node.classList.toggle('can', can.has(at));
  };

  const drawPips = () => {
    const dots = board.targets.map((_, order) => el('i', order < taken() ? 'on' : ''));
    pips.replaceChildren(...dots);
  };

  /** Moves the hero along its slide: a quick pounce, and a hop over the top for a knight. */
  const placeHero = (time: number) => {
    const t = Math.min(1, Math.max(0, (time - slide.at) / MOVE_MS));
    const [fx, fy] = square(slide.from);
    const [tx, ty] = square(slide.to);
    const k = pounce(t);
    const lift = slide.hop ? Math.sin(t * Math.PI) * 45 : Math.sin(t * Math.PI) * 10;
    const x = fx + (tx - fx) * k;
    const y = fy + (ty - fy) * k - lift;
    const grow = 1 + Math.sin(t * Math.PI) * 0.12;
    drawn.hero.setAttribute(
      'transform',
      `translate(${(x + 50).toFixed(1)} ${(y + 50).toFixed(1)}) scale(${grow.toFixed(3)}) translate(-50 -50)`
    );
  };

  /** Puts a board on the table, sliding in, and the hero on its first square. */
  const showBoard = (b: ChessBoard, entrance: 'in' | 'reset' | 'first') => {
    board = b;
    state = startState(b);
    drawn = draw(b);
    drawn.drawing.classList.add(`chs-${entrance}`);
    area.append(drawn.drawing);
    slide = { from: b.start, to: b.start, at: -Infinity, hop: false };
    setHeroArt(b.hero);
    replay(tag, 'bump');
    drawPips();
    markCaptures();
    placeHero(ctx.now());
  };

  // ------------------------------------------------------------ playing

  const showScore = () => {
    const value = score();
    count.textContent = String(cleared);
    const passing = value >= ctx.threshold;
    need.classList.toggle('safe', passing);
    count.classList.toggle('safe', passing);
    if (passing && !safe) {
      safe = true;
      const [x, y] = centerOf(need);
      floatText(x, y + 30, 'Safe!', 'good');
      sound.chord();
    }
  };

  /** The taken piece gets knocked flying as the hero lands on it. */
  const knockOff = (node: SVGGElement, step: number) => {
    // It flies on the way the hero was heading, further and spinning faster down the board.
    const away = Math.sign(square(slide.to)[0] - square(slide.from)[0]) || 1;
    node.style.setProperty('--dx', `${away * (90 + step * 12)}px`);
    node.style.setProperty('--spin', `${away * (200 + step * 40)}deg`);
    node.parentNode?.append(node);
    drawn.hero.parentNode?.append(drawn.hero);
    later(() => {
      node.classList.add('taken');
      replay(drawn.heroInner, 'chs-land');
      const [cx, cy] = centerOf(node);
      burst(cx, cy, { count: 10, colors: ['#3b3363', '#c9a7ff', '#fff8ec'], spread: 90, size: 9 });
      sound.noiseHit(0.07, { filter: 'lowpass', freq: 2200, volume: 0.35 });
      sound.tone(440 * 2 ** ((step * 3) / 12), 0.1, { type: 'triangle', volume: 0.3, slide: 1.3 });
      buzz(15);
      later(() => node.remove(), 600);
    }, MOVE_MS - 30);
  };

  const finish = () => {
    if (done) return;
    done = true;
    const final = score();
    ctx.report(final, true, final, { resets });
    markCaptures();
    wrap.classList.add('over');
    const good = final >= ctx.threshold;
    verdict.textContent = `${formatScore('chess', final)}${good ? '!' : ': not enough!'}`;
    verdict.className = `chs-verdict ${good ? 'good' : 'bad'}`;
    replay(verdict, 'slam');
    if (good) {
      const [x, y] = centerOf(verdict);
      sound.fanfare();
      burst(x, y, { count: 34, spread: 240 });
      shockwave(x, y, '#ffd23f', 360);
    } else {
      sound.bad();
      shake('small');
      buzz(80);
    }
  };

  const nextBoard = () => {
    cleared += 1;
    ctx.event('board', cleared);
    const old = drawn.drawing;
    const [x, y] = centerOf(old);
    bigText(WORDS[(cleared - 1) % WORDS.length], 'good');
    shockwave(x, y, '#2ee6a6', 420);
    burst(x, y, { count: 34, spread: 240, size: 13 });
    flash('#2ee6a6', 0.25);
    sound.streak(5);
    buzz([20, 30, 60]);
    replay(count, 'slam');
    old.classList.remove('chs-in', 'chs-first', 'chs-reset');
    old.classList.add('chs-out');
    later(() => old.remove(), SWAP_MS);
    index += 1;
    if (index >= CHESS_BOARDS) {
      showScore();
      finish();
      return;
    }
    showBoard(plan.boards[index], 'in');
    // Only once the next board is up: until then the cleared one's pieces would count again.
    showScore();
    sound.whoosh();
  };

  /** No capture left: the pieces left laugh, the hero sulks, and the board starts again. */
  const deadEnd = () => {
    stuck = true;
    markCaptures();
    drawn.drawing.classList.add('chs-stuck');
    const [x, y] = centerOf(drawn.hero);
    later(() => {
      floatText(x, y - 50, 'Stuck!', 'bad');
      replay(drawn.heroInner, 'chs-sulk');
      shake('small');
      sound.bad();
      buzz([60, 40, 60]);
    }, MOVE_MS + 60);
    later(() => {
      if (done) return;
      resets += 1;
      stuck = false;
      const old = drawn.drawing;
      old.remove();
      showBoard(board, 'reset');
      sound.tone(300, 0.18, { type: 'triangle', volume: 0.2, slide: 1.6 });
      report();
      showScore();
    }, STUCK_MS);
  };

  const take = (at: number, time: number) => {
    const before = state;
    const next = capture(board, state, at)!;
    const node = drawn.pieces.get(at)!;
    slide = { from: before.at, to: at, at: time, hop: before.kind === 'knight' };
    state = next;
    drawn.pieces.delete(at);
    knockOff(node, taken());
    drawPips();
    report();
    showScore();
    if (isCleared(state)) later(() => !done && nextBoard(), MOVE_MS + 120);
    else if (isDeadEnd(board, state)) deadEnd();
    markCaptures();
  };

  /** A tap on something the hero can't take: a red flash and a shake, nothing more. */
  const nope = (at: number) => {
    const flashRect = drawn.flashes[at];
    replay(flashRect, 'on');
    const node = drawn.pieces.get(at);
    if (node) replay(node, 'chs-no');
    else if (at === state.at) replay(drawn.heroInner, 'chs-sulk');
    sound.tone(160, 0.09, { type: 'square', volume: 0.12 });
    buzz(25);
  };

  const onTap = (event: PointerEvent) => {
    event.preventDefault();
    const time = ctx.now();
    // Nothing to take while a dead end plays out or a cleared board slides away.
    if (!started || done || stuck || isCleared(state) || time >= ctx.endsAt) return;
    const [x, y] = svgPoint(drawn.drawing, event);
    const column = Math.floor(x / CELL);
    const row = Math.floor(y / CELL);
    if (column < 0 || row < 0 || column >= board.size || row >= board.size) return;
    const at = row * board.size + column;
    if (legalCaptures(board.size, state).includes(at)) take(at, time);
    else nope(at);
  };

  // ------------------------------------------------------------ over time

  const begin = () => {
    started = true;
    ready.hidden = true;
    sound.go();
    buzz(20);
  };

  const stop = everyFrame(() => {
    const time = ctx.now();
    if (!started && time >= ctx.startsAt) begin();
    if (started && !done && time >= ctx.endsAt) finish();
    placeHero(time);
    drawn.drawing.classList.toggle('hints', !done);
  });

  showBoard(board, 'first');
  area.addEventListener('pointerdown', onTap);
  ctx.report(0, false, 0, { resets: 0 });

  return {
    destroy() {
      stop();
      area.removeEventListener('pointerdown', onTap);
      for (const timer of timers) clearTimeout(timer);
    },
  };
}
