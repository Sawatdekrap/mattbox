/**
 * Pack It: drag boxes into a crate until it's full, then the next crate arrives. Every crate is cut
 * into boxes that exactly fill it, so a solution always exists. This file is shared by the server,
 * the big screen and phones, so it must stay free of Node and DOM APIs.
 */
import { HARD_FROM_LEVEL, isHard, seededRandom } from './minigames';

export interface PackingPiece {
  /** Its size in grid cells, the way round it sits in the solution. */
  w: number;
  h: number;
  /** It starts turned 90° in the tray, so it has to be turned back to fit the solution. */
  rotated: boolean;
}

export interface PackingCrate {
  /** Its size in grid cells. */
  w: number;
  h: number;
  /** Boxes that exactly fill it, in the order the tray shows them. */
  pieces: PackingPiece[];
}

export interface PackingPlan {
  crates: PackingCrate[];
}

/** More crates than anyone fills in a round, so nobody runs out. */
export const PACKING_CRATES = 20;
/** The most boxes a crate is cut into. */
export const PACKING_MOST_PIECES = 9;

/**
 * Crate sizes for each number of boxes, about four cells a box. No crate is wider than 7 or taller
 * than 6, so the cells stay big enough to drag onto on a phone.
 */
const CRATE_SIZES: Record<number, readonly (readonly [number, number])[]> = {
  3: [[4, 3]],
  4: [
    [4, 4],
    [5, 3],
  ],
  5: [
    [5, 4],
    [6, 3],
  ],
  6: [
    [6, 4],
    [5, 5],
  ],
  7: [
    [6, 5],
    [7, 4],
  ],
  8: [
    [6, 5],
    [7, 5],
  ],
  9: [
    [7, 5],
    [6, 6],
  ],
};

interface Box {
  w: number;
  h: number;
}

const pick = <T>(random: () => number, items: readonly T[]): T =>
  items[Math.floor(random() * items.length)];

/** How many boxes each crate is cut into: 3 at level 0, one more every other level, up to 9. */
export function piecesFor(level: number): number {
  return Math.min(PACKING_MOST_PIECES, 3 + Math.floor(Math.max(0, level) / 2));
}

/**
 * PACKING_CRATES crates, each cut into boxes that exactly fill it. Crates get bigger and have more
 * boxes as the level rises, and the cuts land nearer the middle, so the boxes come out in similar
 * sizes that are easy to mix up. From HARD_FROM_LEVEL some boxes start turned the wrong way round.
 */
export function packingPlan(seed: number, level: number): PackingPlan {
  const random = seededRandom(seed);
  const count = piecesFor(level);
  // 0 cuts anywhere, which makes boxes of all sizes; 1 cuts near the middle, which makes look-alikes.
  const even = Math.min(1, Math.max(0, level) / 10);
  const turn = isHard(level) ? Math.min(0.6, 0.35 + 0.05 * (level - HARD_FROM_LEVEL)) : 0;
  const crates = Array.from({ length: PACKING_CRATES }, (): PackingCrate => {
    const [w, h] = pick(random, CRATE_SIZES[count]);
    const boxes = shuffled(random, cutCrate(random, { w, h }, count, even));
    return { w, h, pieces: turnSome(random, boxes, turn) };
  });
  return { crates };
}

/**
 * Cuts a crate into `count` boxes with straight cuts right across a box (guillotine cuts), so the
 * boxes always fit back together. Each cut splits one box in two, avoiding 1 × 1 scraps where it can.
 */
function cutCrate(random: () => number, crate: Box, count: number, even: number): Box[] {
  const boxes: Box[] = [crate];
  while (boxes.length < count) {
    const index = boxToCut(random, boxes, even);
    if (index < 0) break;
    const [a, b] = cutBox(random, boxes[index], even);
    boxes.splice(index, 1, a, b);
  }
  return boxes;
}

/**
 * Which box to cut next. When even, always the biggest, so the boxes stay alike; otherwise any box,
 * more likely the bigger ones. Boxes of a single cell can't be cut. -1 when none can.
 */
function boxToCut(random: () => number, boxes: readonly Box[], even: number): number {
  const area = (box: Box) => (box.w * box.h > 1 ? box.w * box.h : 0);
  const total = boxes.reduce((sum, box) => sum + area(box), 0);
  if (total === 0) return -1;
  if (random() < even) {
    let biggest = 0;
    for (const [index, box] of boxes.entries())
      if (area(box) > area(boxes[biggest])) biggest = index;
    return biggest;
  }
  let roll = random() * total;
  for (const [index, box] of boxes.entries()) {
    roll -= area(box);
    if (roll < 0 && area(box) > 0) return index;
  }
  return boxes.findIndex(box => area(box) > 0);
}

/** Cuts a box in two, across its longer side when it can, near the middle when even. */
function cutBox(random: () => number, box: Box, even: number): [Box, Box] {
  const options: { across: boolean; at: number }[] = [];
  for (let at = 1; at < box.w; at += 1) options.push({ across: true, at });
  for (let at = 1; at < box.h; at += 1) options.push({ across: false, at });
  const parts = ({ across, at }: { across: boolean; at: number }): [Box, Box] =>
    across
      ? [
          { w: at, h: box.h },
          { w: box.w - at, h: box.h },
        ]
      : [
          { w: box.w, h: at },
          { w: box.w, h: box.h - at },
        ];
  const noScraps = options.filter(option => parts(option).every(part => part.w * part.h > 1));
  let usable = noScraps.length > 0 ? noScraps : options;
  // Cutting across the longer side keeps boxes chunky rather than long and thin. Look-alike boxes
  // should be chunky too, or a halved short side makes a pile of slivers.
  const longer = usable.filter(option => option.across === box.w >= box.h);
  if (longer.length > 0 && random() < 0.75 + 0.25 * even) usable = longer;
  if (random() < even) {
    // Near the middle: as close to half as these cuts get.
    const off = (option: { across: boolean; at: number }) =>
      Math.abs(option.at - (option.across ? box.w : box.h) / 2);
    const closest = Math.min(...usable.map(option => off(option)));
    usable = usable.filter(option => off(option) === closest);
  }
  return parts(pick(random, usable));
}

/** Turns some of the boxes that aren't square, and at least one when `share` isn't 0. */
function turnSome(random: () => number, boxes: readonly Box[], share: number): PackingPiece[] {
  const pieces = boxes.map(box => ({
    w: box.w,
    h: box.h,
    rotated: box.w !== box.h && random() < share,
  }));
  if (share > 0 && !pieces.some(piece => piece.rotated)) {
    const oblong = pieces.filter(piece => piece.w !== piece.h);
    if (oblong.length > 0) pick(random, oblong).rotated = true;
  }
  return pieces;
}

function shuffled<T>(random: () => number, items: readonly T[]): T[] {
  const out = [...items];
  for (let index = out.length - 1; index > 0; index -= 1) {
    const other = Math.floor(random() * (index + 1));
    [out[index], out[other]] = [out[other], out[index]];
  }
  return out;
}

/**
 * Whether a w × h box fits at column x, row y of a crate, inside it and over no filled cell.
 * `filled` marks the crate's cells row by row from the top left.
 */
export function fitsIn(
  crate: { w: number; h: number },
  filled: readonly boolean[],
  spot: { x: number; y: number; w: number; h: number }
): boolean {
  const { x, y, w, h } = spot;
  if (x < 0 || y < 0 || x + w > crate.w || y + h > crate.h) return false;
  for (let row = y; row < y + h; row += 1) {
    for (let column = x; column < x + w; column += 1) {
      if (filled[row * crate.w + column]) return false;
    }
  }
  return true;
}

/**
 * The score: crates filled, plus how much of the current one is covered, to one decimal place. The
 * share rounds down, so a crate only counts as a whole one once it's really full.
 */
export function packingScore(filledCrates: number, covered: number, cells: number): number {
  const share = cells > 0 ? Math.min(1, Math.max(0, covered) / cells) : 0;
  const tenths = Math.floor(share * 10 + 1e-9);
  return Math.round((Math.max(0, filledCrates) + tenths / 10) * 10) / 10;
}
