import { formatScore, isHard } from '../../../src/game/gauntlet/minigames';
import { fitsIn, packingPlan, packingScore } from '../../../src/game/gauntlet/packing';
import type { PackingCrate, PackingPlan } from '../../../src/game/gauntlet/packing';
import { buzz, el, reflow, replay, sound, svg } from '../common';
import { burst, centerOf, floatText, shake, shockwave } from '../fx';
import { capture, everyFrame } from './context';
import type { GameContext, RunningGame } from './context';
import './packing.css';

const COLORS = [
  '#ff3d7f',
  '#ffd23f',
  '#2ee6a6',
  '#4dd8ff',
  '#c9a7ff',
  '#ff8a3d',
  '#9ef05a',
  '#ff8fb8',
];
/** A press that moves less than this is a tap, which turns the box instead of dragging it. */
const DRAG_FROM_PX = 9;
/** How much bigger a box gets while it's held up. */
const LIFT = 1.06;
/** A box dragged by a finger rides this far above it, so the finger doesn't hide where it lands. */
export const FINGER_PX = 30;
/** Space around the crate for its cardboard rim, and around the edge of the play area. */
const RIM = 16;
const PAD = 10;
/** The biggest a crate cell gets, on big screens. */
const MAX_CELL = 72;
/** Room around each box in the tray, and between them. */
const SLOT_PAD = 10;
const SLOT_GAP = 8;
/** A full crate: the lid slams, then it ships off and the next one slides in. */
const SHIP_AFTER_MS = 380;
const NEXT_AFTER_MS = 470;
const ARRIVE_MS = 380;

const CRATE_ICON = `<svg viewBox="0 0 40 34">
  <path class="pk-i-side" d="M3 10 L20 16 V32 L3 26 Z"/>
  <path class="pk-i-front" d="M20 16 L37 10 V26 L20 32 Z"/>
  <path class="pk-i-top" d="M3 10 L20 4 L37 10 L20 16 Z"/>
  <path class="pk-i-tape" d="M11.5 7 L28.5 13"/>
</svg>`;

interface Piece {
  /** Its place in the crate's list, which is also its slot in the tray. */
  index: number;
  node: HTMLElement;
  box: HTMLElement;
  color: string;
  /** Its size in cells, the way round it is now. */
  w: number;
  h: number;
  /** The cell its top left sits on, once it's in the crate. */
  spot: { x: number; y: number } | null;
}

interface Slot {
  /** The middle of a box's place in the tray, and how wide and tall that place is, in pixels. */
  x: number;
  y: number;
  side: number;
}

interface Layout {
  cell: number;
  crateX: number;
  crateY: number;
  tray: { x: number; y: number; w: number; h: number };
  slots: Slot[];
  /** A cell's size in the tray, where boxes sit smaller so they all fit. */
  trayCell: number;
}

interface Drag {
  piece: Piece;
  pointerId: number;
  startX: number;
  startY: number;
  /** Where the box was grabbed, from its top left at full size. */
  grabX: number;
  grabY: number;
  raise: number;
  lifted: boolean;
  /** The box's top left at full size, where it's being dragged. */
  x: number;
  y: number;
}

interface Target {
  x: number;
  y: number;
  w: number;
  h: number;
  ok: boolean;
}

interface Row {
  items: number[];
  width: number;
  height: number;
}

/** Puts squares of these sizes in rows across `width`, in order, starting a new row when one is full. */
function shelve(sides: readonly number[], width: number): Row[] {
  const rows: Row[] = [];
  let row: Row = { items: [], width: 0, height: 0 };
  for (const [index, side] of sides.entries()) {
    if (row.items.length > 0 && row.width + SLOT_GAP + side > width) {
      rows.push(row);
      row = { items: [], width: 0, height: 0 };
    }
    row.width += (row.items.length > 0 ? SLOT_GAP : 0) + side;
    row.height = Math.max(row.height, side);
    row.items.push(index);
  }
  if (row.items.length > 0) rows.push(row);
  return rows;
}

/**
 * Places for every box in the tray: square ones, so a box can turn without moving anything else.
 * Boxes shrink in the tray until they all fit, but never past the crate's own cells.
 */
function arrangeTray(
  crate: PackingCrate,
  area: Layout['tray'],
  cell: number
): { slots: Slot[]; trayCell: number } {
  const longest = crate.pieces.map(piece => Math.max(piece.w, piece.h));
  const sides = (size: number) => longest.map(cells => cells * size + SLOT_PAD);
  const heightOf = (rows: readonly Row[]) =>
    rows.reduce((sum, row) => sum + row.height, 0) + SLOT_GAP * (rows.length - 1);
  let size = Math.floor(cell * 0.8);
  let rows = shelve(sides(size), area.w);
  while (size > 6 && (heightOf(rows) > area.h || rows.some(row => row.width > area.w))) {
    size -= 1;
    rows = shelve(sides(size), area.w);
  }
  const slots: Slot[] = [];
  let y = area.y + Math.max(0, (area.h - heightOf(rows)) / 2);
  for (const row of rows) {
    let x = area.x + (area.w - row.width) / 2;
    for (const index of row.items) {
      const side = longest[index] * size + SLOT_PAD;
      slots[index] = { x: x + side / 2, y: y + row.height / 2, side };
      x += side + SLOT_GAP;
    }
    y += row.height + SLOT_GAP;
  }
  return { slots, trayCell: size };
}

const at = (x: number, y: number, scale: number) =>
  `translate(${x.toFixed(1)}px, ${y.toFixed(1)}px) scale(${scale.toFixed(3)})`;

/** Moves an element without its transition, so a box can turn or a layout change without sliding. */
function still(node: HTMLElement, move: () => void): void {
  node.classList.add('pk-still');
  move();
  reflow(node);
  node.classList.remove('pk-still');
}

const MOTIONS = ['pk-pop', 'pk-thunk', 'pk-turn', 'pk-nope', 'pk-boing'];

/** Plays one of a box's motions, dropping the others, since the later one in packing.css wins. */
function motion(box: HTMLElement, className: string): void {
  box.classList.remove(...MOTIONS);
  replay(box, className);
}

function crateNode(number: number): HTMLElement {
  return el(
    'div',
    'pk-crate',
    el('div', 'pk-flap l'),
    el('div', 'pk-flap r'),
    el('div', 'pk-tape'),
    el('div', 'pk-stamp', el('span', '', 'Packed!')),
    el('div', 'pk-tag', `Crate ${number}`)
  );
}

/**
 * Pack It: a crate at the top and a tray of boxes below. Drag the boxes into the crate until it's
 * full, and it ships off and the next one slides in. Tap a box to turn it. The score is crates
 * filled plus how full the current one is.
 */
export function runPacking(
  ctx: GameContext,
  plan: PackingPlan = packingPlan(ctx.seed, ctx.level)
): RunningGame {
  const crateCount = el('b', '', '0');
  const fillBar = el('i');
  const fillText = el('b', '', '0%');
  const goal = el('div', 'pk-goal', `Goal ${ctx.threshold.toFixed(1)}`);
  const crateBadge = el(
    'div',
    'pk-crates',
    svg(CRATE_ICON, 'pk-icon'),
    crateCount,
    el('span', '', 'packed')
  );
  const hud = el('div', 'pk-hud', crateBadge, el('div', 'pk-meter', fillBar, fillText), goal);
  const tray = el('div', 'pk-tray');
  const ghost = el('div', 'pk-ghost');
  const hint = el(
    'div',
    'pk-hint',
    isHard(ctx.level)
      ? 'Some boxes are turned. Tap one to turn it!'
      : 'Drag boxes into the crate. Tap one to turn it!'
  );
  const ready = el('div', 'pk-ready', 'Get ready…');
  const verdict = el('div', 'pk-verdict');
  verdict.hidden = true;
  const wrap = el('div', 'pk', hud, tray, ghost, hint, ready, verdict);
  ctx.stage.append(wrap);

  const timers: number[] = [];
  const later = (fn: () => void, ms: number) => {
    timers.push(setTimeout(fn, ms) as unknown as number);
  };

  let number = 0;
  let crate: PackingCrate = plan.crates[0];
  let crateEl = crateNode(1);
  let pieces: Piece[] = [];
  /** Which box fills each of the crate's cells, row by row, or -1. */
  let owner: number[] = [];
  let layout: Layout;
  let packed = 0;
  let covered = 0;
  let score = 0;
  let cheered = false;
  let shipping = true;
  let started = false;
  let done = false;
  let drag: Drag | null = null;
  let lastTarget = '';

  const cells = () => crate.w * crate.h;
  const filled = () => owner.map(index => index >= 0);

  // ------------------------------------------------------------ layout

  const measure = (): Layout => {
    const width = Math.max(1, wrap.clientWidth);
    const height = Math.max(1, wrap.clientHeight);
    // Room above the crate for its rim and its tag.
    const top = hud.offsetHeight + RIM + 16;
    const room = height - top;
    const cell = Math.max(
      12,
      Math.floor(
        Math.min((width - 2 * (PAD + RIM)) / crate.w, (room * 0.5 - 2 * RIM) / crate.h, MAX_CELL)
      )
    );
    const crateY = top;
    const trayY = crateY + crate.h * cell + RIM + 12;
    const area = {
      x: PAD,
      y: trayY,
      w: width - 2 * PAD,
      h: Math.max(40, height - trayY - PAD - hint.offsetHeight),
    };
    return {
      cell,
      crateX: Math.round((width - crate.w * cell) / 2),
      crateY,
      tray: area,
      ...arrangeTray(crate, area, cell),
    };
  };

  /** Puts a box where it rests: on its cells in the crate, or small in its slot in the tray. */
  const rest = (piece: Piece) => {
    const { cell } = layout;
    piece.node.style.width = `${piece.w * cell}px`;
    piece.node.style.height = `${piece.h * cell}px`;
    if (piece.spot) {
      piece.node.style.transform = at(
        layout.crateX + piece.spot.x * cell,
        layout.crateY + piece.spot.y * cell,
        1
      );
      return;
    }
    const slot = layout.slots[piece.index];
    piece.node.style.transform = at(
      slot.x - (piece.w * cell) / 2,
      slot.y - (piece.h * cell) / 2,
      layout.trayCell / cell
    );
  };

  const arrange = () => {
    layout = measure();
    const { cell, tray: area } = layout;
    wrap.style.setProperty('--cell', `${cell}px`);
    Object.assign(crateEl.style, {
      left: `${layout.crateX}px`,
      top: `${layout.crateY}px`,
      width: `${crate.w * cell}px`,
      height: `${crate.h * cell}px`,
    });
    Object.assign(tray.style, {
      left: `${area.x}px`,
      top: `${area.y}px`,
      width: `${area.w}px`,
      height: `${area.h}px`,
    });
    tray.replaceChildren(
      ...layout.slots.map(slot => {
        const pad = el('i', 'pk-slot');
        const side = slot.side - SLOT_PAD / 2;
        Object.assign(pad.style, {
          left: `${slot.x - area.x - side / 2}px`,
          top: `${slot.y - area.y - side / 2}px`,
          width: `${side}px`,
          height: `${side}px`,
        });
        return pad;
      })
    );
    for (const piece of pieces) still(piece.node, () => rest(piece));
  };

  /** A point in the play area's own pixels. */
  const local = (event: PointerEvent): [number, number] => {
    const box = wrap.getBoundingClientRect();
    return [event.clientX - box.left, event.clientY - box.top];
  };

  /** A spot in the crate, in viewport pixels, for effects. */
  const onScreen = (x: number, y: number): [number, number] => {
    const box = wrap.getBoundingClientRect();
    return [box.left + layout.crateX + x * layout.cell, box.top + layout.crateY + y * layout.cell];
  };

  // ------------------------------------------------------------ score

  const mark = (piece: Piece, value: number) => {
    if (!piece.spot) return;
    for (let row = piece.spot.y; row < piece.spot.y + piece.h; row += 1) {
      for (let column = piece.spot.x; column < piece.spot.x + piece.w; column += 1) {
        owner[row * crate.w + column] = value;
      }
    }
  };

  const cheer = () => {
    cheered = true;
    const [x, y] = centerOf(goal);
    floatText(x, y + 30, 'Safe!', 'good');
    burst(x, y, { count: 14, spread: 90, size: 9 });
    sound.good();
    replay(goal, 'slam');
  };

  const updateScore = () => {
    covered = owner.filter(index => index >= 0).length;
    const share = covered / cells();
    fillBar.style.transform = `scaleX(${share})`;
    fillText.textContent = `${Math.floor(share * 100)}%`;
    crateCount.textContent = String(packed);
    const next = packingScore(packed, covered, cells());
    if (next === score) return;
    score = next;
    if (!done) ctx.report(score, false, score);
    const safe = score >= ctx.threshold;
    goal.classList.toggle('safe', safe);
    goal.textContent = safe ? 'Safe!' : `Goal ${ctx.threshold.toFixed(1)}`;
    if (safe && !cheered) cheer();
  };

  // ------------------------------------------------------------ crates

  const makePiece = (index: number): Piece => {
    const planned = crate.pieces[index];
    const box = el('div', 'pk-box');
    const node = el('div', 'pk-piece', box);
    const color = COLORS[(index + number * 3) % COLORS.length];
    node.style.setProperty('--c', color);
    box.style.setProperty('--d', `${index * 45}ms`);
    const piece: Piece = {
      index,
      node,
      box,
      color,
      w: planned.rotated ? planned.h : planned.w,
      h: planned.rotated ? planned.w : planned.h,
      spot: null,
    };
    box.classList.toggle('tall', piece.h > piece.w);
    return piece;
  };

  const loadCrate = (next: number) => {
    const upcoming = plan.crates.at(next);
    if (!upcoming) {
      hint.textContent = 'All packed!';
      hint.hidden = false;
      return;
    }
    number = next;
    crate = upcoming;
    owner = Array.from({ length: cells() }, () => -1);
    crateEl = crateNode(next + 1);
    pieces = crate.pieces.map((_, index) => makePiece(index));
    wrap.append(crateEl, ...pieces.map(piece => piece.node));
    arrange();
    replay(crateEl, 'pk-arrive');
    for (const piece of pieces) motion(piece.box, 'pk-pop');
    updateScore();
    if (next > 0) sound.tone(660, 0.12, { type: 'triangle', volume: 0.18, slide: 1.5 });
    later(() => {
      shipping = done;
    }, ARRIVE_MS);
  };

  /** The crate is full: "Packed!", the lid slams, it whooshes off and the next one slides in. */
  const ship = () => {
    shipping = true;
    packed += 1;
    ctx.event('packed', packed);
    crateCount.textContent = String(packed);
    const old = crateEl;
    const { cell } = layout;
    // The boxes ride off inside the crate.
    for (const piece of pieces) {
      if (!piece.spot) continue;
      const { x, y } = piece.spot;
      still(piece.node, () => {
        old.append(piece.node);
        piece.node.style.transform = at(x * cell, y * cell, 1);
      });
    }
    old.classList.add('pk-closing');
    sound.slam();
    sound.chord([60, 64, 67, 72, 76]);
    shake('small');
    buzz([30, 30, 70]);
    const [x, y] = centerOf(old);
    shockwave(x, y, '#ffd23f', 320);
    replay(crateBadge, 'bump');
    later(() => {
      old.classList.add('pk-ship');
      sound.whoosh();
      burst(x, y, { count: 40, spread: 260, size: 13 });
    }, SHIP_AFTER_MS);
    later(() => old.remove(), SHIP_AFTER_MS + 600);
    later(() => loadCrate(number + 1), NEXT_AFTER_MS);
  };

  // ------------------------------------------------------------ boxes

  /** Where a box dragged to (x, y) would land in the crate, or null when it's not over the crate. */
  const targetFor = (piece: Piece, x: number, y: number): Target | null => {
    const { cell, crateX, crateY } = layout;
    const left = (x - crateX) / cell;
    const top = (y - crateY) / cell;
    const middleX = left + piece.w / 2;
    const middleY = top + piece.h / 2;
    const over =
      middleX > -0.5 && middleY > -0.5 && middleX < crate.w + 0.5 && middleY < crate.h + 0.5;
    if (!over) return null;
    const spot = { x: Math.round(left), y: Math.round(top), w: piece.w, h: piece.h };
    return { ...spot, ok: fitsIn(crate, filled(), spot) };
  };

  const showTarget = (target: Target | null) => {
    const key = target ? `${target.x},${target.y},${target.w},${target.h},${target.ok}` : '';
    if (key === lastTarget) return;
    lastTarget = key;
    if (!target) {
      ghost.className = 'pk-ghost';
      return;
    }
    const { cell, crateX, crateY } = layout;
    Object.assign(ghost.style, {
      left: `${crateX + target.x * cell}px`,
      top: `${crateY + target.y * cell}px`,
      width: `${target.w * cell}px`,
      height: `${target.h * cell}px`,
    });
    ghost.className = `pk-ghost ${target.ok ? 'ok' : 'bad'}`;
    sound.tone(target.ok ? 1500 : 420, 0.03, { type: 'square', volume: 0.05 });
  };

  const lift = (held: Drag) => {
    held.lifted = true;
    const { piece } = held;
    // It grows from its size in the tray, or lifts straight out of the crate at full size.
    piece.box.style.setProperty('--from', piece.spot ? '1' : String(layout.trayCell / layout.cell));
    if (piece.spot) {
      mark(piece, -1);
      piece.spot = null;
      updateScore();
    }
    piece.node.classList.remove('placed', 'pressed');
    piece.node.classList.add('lifted');
    sound.tone(300, 0.09, { type: 'triangle', volume: 0.22, slide: 1.9 });
    buzz(6);
  };

  /** Drops a box into the crate with a thunk. */
  const settle = (piece: Piece, target: Target) => {
    piece.spot = { x: target.x, y: target.y };
    mark(piece, piece.index);
    piece.node.classList.remove('lifted');
    piece.node.classList.add('placed');
    rest(piece);
    motion(piece.box, 'pk-thunk');
    hint.hidden = true;
    sound.thud();
    sound.noiseHit(0.09, { filter: 'lowpass', freq: 900, volume: 0.35 });
    sound.tone(200 + covered * 8, 0.08, { type: 'triangle', volume: 0.2, slide: 0.6 });
    buzz(18);
    const [x, y] = onScreen(target.x + target.w / 2, target.y + target.h / 2);
    burst(x, y, { count: 10, colors: [piece.color, '#fff8ec', '#ffd23f'], spread: 70, size: 8 });
    floatText(x, y, `+${Math.round(((target.w * target.h) / cells()) * 100)}%`, 'good');
    updateScore();
    if (covered === cells()) ship();
  };

  /** Sends a box springing back to its slot in the tray. */
  const sendBack = (piece: Piece, missed: boolean) => {
    piece.node.classList.remove('lifted', 'placed', 'pressed');
    rest(piece);
    motion(piece.box, 'pk-boing');
    if (missed) {
      sound.tone(160, 0.2, { type: 'sawtooth', volume: 0.16, slide: 0.6 });
      buzz([15, 25, 15]);
    } else {
      sound.tone(520, 0.14, { type: 'triangle', volume: 0.14, slide: 0.5 });
    }
  };

  /** Turns a box 90°. One in the crate only turns if it still fits where it is. */
  const turn = (piece: Piece) => {
    if (piece.spot) {
      mark(piece, -1);
      const spot = { ...piece.spot, w: piece.h, h: piece.w };
      if (!fitsIn(crate, filled(), spot)) {
        mark(piece, piece.index);
        motion(piece.box, 'pk-nope');
        sound.clank();
        buzz([10, 20, 10]);
        return;
      }
    }
    [piece.w, piece.h] = [piece.h, piece.w];
    mark(piece, piece.index);
    piece.box.classList.toggle('tall', piece.h > piece.w);
    still(piece.node, () => rest(piece));
    motion(piece.box, 'pk-turn');
    sound.tone(760, 0.07, { type: 'square', volume: 0.1, slide: 1.4 });
    buzz(8);
  };

  // ------------------------------------------------------------ pointer

  const pieceAt = (event: PointerEvent, x: number, y: number): Piece | undefined => {
    const hit = event.target instanceof Element ? event.target.closest('.pk-piece') : null;
    const direct = pieces.find(piece => piece.node === hit);
    if (direct) return direct;
    // Small boxes in the tray are easy to miss, so a touch anywhere in a box's slot picks it up.
    return pieces.find(piece => {
      const slot = layout.slots[piece.index];
      return (
        !piece.spot &&
        Math.abs(x - slot.x) <= slot.side / 2 &&
        Math.abs(y - slot.y) <= slot.side / 2
      );
    });
  };

  const onDown = (event: PointerEvent) => {
    event.preventDefault();
    if (done || shipping || drag || ctx.now() < ctx.startsAt) return;
    const [x, y] = local(event);
    const piece = pieceAt(event, x, y);
    if (!piece) return;
    const box = piece.node.getBoundingClientRect();
    const across = Math.min(1, Math.max(0, (event.clientX - box.left) / Math.max(1, box.width)));
    const down = Math.min(1, Math.max(0, (event.clientY - box.top) / Math.max(1, box.height)));
    piece.box.style.setProperty('--ox', `${(across * 100).toFixed(0)}%`);
    piece.box.style.setProperty('--oy', `${(down * 100).toFixed(0)}%`);
    drag = {
      piece,
      pointerId: event.pointerId,
      startX: x,
      startY: y,
      grabX: across * piece.w * layout.cell,
      grabY: down * piece.h * layout.cell,
      raise: event.pointerType === 'touch' ? FINGER_PX : 0,
      lifted: false,
      x: 0,
      y: 0,
    };
    piece.node.classList.add('pressed');
    capture(wrap, event);
  };

  const onMove = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const [x, y] = local(event);
    if (!drag.lifted) {
      if (Math.hypot(x - drag.startX, y - drag.startY) < DRAG_FROM_PX) return;
      lift(drag);
    }
    drag.x = x - drag.grabX;
    drag.y = y - drag.grabY - drag.raise;
    drag.piece.node.style.transform = at(drag.x, drag.y, LIFT);
    showTarget(targetFor(drag.piece, drag.x, drag.y));
  };

  const onUp = (event: PointerEvent) => {
    if (!drag || event.pointerId !== drag.pointerId) return;
    const held = drag;
    drag = null;
    showTarget(null);
    held.piece.node.classList.remove('pressed');
    if (!held.lifted) {
      turn(held.piece);
      return;
    }
    const target = targetFor(held.piece, held.x, held.y);
    if (target?.ok) settle(held.piece, target);
    else sendBack(held.piece, target !== null);
  };

  /** A drag the browser took away, or one cut short by the end: the box goes back to the tray. */
  const cancel = () => {
    if (!drag) return;
    const held = drag;
    drag = null;
    showTarget(null);
    held.piece.node.classList.remove('pressed');
    if (held.lifted) sendBack(held.piece, false);
  };

  // ------------------------------------------------------------ the end

  const finish = () => {
    done = true;
    shipping = true;
    cancel();
    wrap.classList.add('over');
    ctx.report(score, true, score);
    const good = score >= ctx.threshold;
    verdict.replaceChildren(
      el('span', '', "Time's up!"),
      el('b', '', formatScore('packing', score))
    );
    verdict.className = `pk-verdict ${good ? 'good' : 'bad'}`;
    verdict.hidden = false;
    replay(verdict, 'slam');
    if (good) {
      sound.good();
      const [x, y] = centerOf(verdict);
      burst(x, y, { count: 30, spread: 200 });
    } else {
      sound.bad();
      shake('small');
      buzz(80);
    }
  };

  const stop = everyFrame(() => {
    const time = ctx.now();
    if (!started && time >= ctx.startsAt) {
      started = true;
      ready.hidden = true;
    }
    if (!done && time >= ctx.endsAt) finish();
  });

  const onResize = () => {
    if (!drag) arrange();
  };

  loadCrate(0);
  addEventListener('resize', onResize);
  wrap.addEventListener('pointerdown', onDown);
  wrap.addEventListener('pointermove', onMove);
  wrap.addEventListener('pointerup', onUp);
  wrap.addEventListener('pointercancel', cancel);
  wrap.addEventListener('lostpointercapture', cancel);
  ctx.report(0, false, 0);

  return {
    destroy() {
      stop();
      for (const timer of timers) clearTimeout(timer);
      removeEventListener('resize', onResize);
    },
  };
}
