/**
 * Gauntlet's minigames: what each one is, how hard it is at each level, what it takes to survive it,
 * and the seeded plans phones build it from. The server and the client both import this file, so it
 * must stay free of Node and DOM APIs.
 *
 * A level is the round's number, from 0. Every minigame gets harder as the level rises, and from
 * HARD_FROM_LEVEL on each one switches to its harder variant. Each round has one seed, and every
 * phone builds the same plan from it, so everyone gets the same timer, shape, tiles and moles.
 */

export const LIVES = 3;
/** From this level on, every minigame plays its harder variant. */
export const HARD_FROM_LEVEL = 5;

export type MinigameId =
  | 'countdown'
  | 'split'
  | 'tiles'
  | 'moles'
  | 'candy'
  | 'count'
  | 'maths'
  | 'quickdraw'
  | 'cups'
  | 'balloon'
  | 'packing'
  | 'trace'
  | 'chess'
  | 'darts'
  | 'redlight'
  | 'keeper'
  | 'birds'
  | 'pizza';
export const MINIGAME_IDS: readonly MinigameId[] = [
  'countdown',
  'split',
  'tiles',
  'moles',
  'candy',
  'count',
  'maths',
  'quickdraw',
  'cups',
  'balloon',
  'packing',
  'trace',
  'chess',
  'darts',
  'redlight',
  'keeper',
  'birds',
  'pizza',
];

export function isMinigameId(value: unknown): value is MinigameId {
  return typeof value === 'string' && (MINIGAME_IDS as readonly string[]).includes(value);
}

export const isHard = (level: number): boolean => level >= HARD_FROM_LEVEL;

/** How much harder each round gets: under 1, so some rounds repeat the last one's difficulty. */
export const LEVELS_PER_ROUND = 0.75;

/**
 * A round's difficulty, from its number counting from 1: 0, 0, 1, 2, 3, 3, 4, 5…, so the games
 * turn hard (HARD_FROM_LEVEL) from round 8.
 */
export function levelForRound(n: number): number {
  return Math.floor((n - 1) * LEVELS_PER_ROUND);
}

export type Better = 'higher' | 'lower';

interface MinigameInfo {
  title: string;
  /** One line that's enough to play it. */
  instruction: string;
  /** Replaces the instruction for the harder variant. */
  hardInstruction: string;
  better: Better;
  /** The score of a player who sent none, and the far end of the range scores are clamped to. */
  worst: number;
  /** The other end of the range scores are clamped to. */
  best: number;
  /**
   * True when phones are told their running place during play (see the server's 'rank' message),
   * for games where where you stand mid-round is part of the fun.
   */
  liveRank?: boolean;
}

export const CANDY_TARGET = 100;
/** Each candy past the target spills, and adds this much time before the jar counts as done. */
export const CANDY_SPILL_MS = 1000;
/**
 * The jar only counts as done once it has sat at 100 or more for this long, so mashing straight
 * through the target spills candy instead of stopping dead at 100.
 */
export const CANDY_SETTLE_MS = 600;
const CANDY_MS = 15_000;
const PLAY_MS = 10_000;
/** Pack It needs longer: dragging boxes into place takes a while. */
export const PACKING_MS = 15_000;
/** Birdwatching needs longer: finding a bird, framing it and focusing all take a moment. */
export const BIRDS_MS = 15_000;
/** Pizza Maker needs longer: reading an order takes a moment before the first tap. */
export const PIZZA_MS = 15_000;
/** How long the countdown waits for a tap after the real zero. */
const COUNTDOWN_TAIL_MS = 2500;
const COUNTDOWN_FROM = 5;
const NO_TAP = 9.99;
/** Quick Draw: a tap before the draw adds this much to the reaction time. */
export const QUICKDRAW_FLINCH_MS = 500;
/** Quick Draw: the score of a player who never fires. */
export const QUICKDRAW_NO_SHOT = 3;
/** Quick Draw: the draw comes no later than this into the round, so it always fits in PLAY_MS. */
export const QUICKDRAW_LATEST_MS = 7000;

export const MINIGAMES: Record<MinigameId, MinigameInfo> = {
  countdown: {
    title: 'Zero In',
    instruction: 'Tap the screen when the timer hits zero. It vanishes after 2 seconds!',
    hardInstruction: 'Tap when it hits zero. It vanishes, and the time jumps. Keep count!',
    better: 'lower',
    worst: NO_TAP,
    best: 0,
  },
  split: {
    title: 'Slice',
    instruction: 'Drag the two dots so the line cuts off the share of the shape shown.',
    hardInstruction:
      'Drag the two dots so the line cuts off the share shown. Odd shapes now, some with holes!',
    better: 'lower',
    worst: 50,
    best: 0,
  },
  tiles: {
    title: 'Tile Dash',
    instruction:
      'Tap the dark tiles from the bottom up, as fast as you can. Wrong taps freeze you.',
    hardInstruction:
      'Tap the dark tiles from the bottom up. Some rows have two. Wrong taps freeze you longer.',
    better: 'higher',
    worst: 0,
    best: 400,
  },
  moles: {
    title: 'Whack-a-Mole',
    instruction: 'Whack the moles as they pop up! Whack anything else and it costs you a point.',
    hardInstruction:
      'Watch for moles faking out, and fakes in mole masks! Whack a bomb and it costs you two.',
    better: 'higher',
    worst: 0,
    best: 99,
  },
  candy: {
    title: 'Candy Jar',
    instruction: `Tap to fill the jar to exactly ${CANDY_TARGET}. Don't tap the lid when it shuts: that knocks one out!`,
    hardInstruction: `Fill the jar to exactly ${CANDY_TARGET}. The lid slams shut fast and often, and tapping it knocks one out!`,
    better: 'lower',
    worst: CANDY_MS / 1000 + (CANDY_TARGET + 1) / 10,
    best: 0,
  },
  count: {
    title: 'Head Count',
    instruction: 'Count the shapes before they vanish, then punch in how many. Closest wins!',
    hardInstruction:
      'More shapes, in all sizes. Count them before they vanish, then punch in how many!',
    better: 'lower',
    worst: 100,
    best: 0,
  },
  maths: {
    title: 'Quick Maths',
    instruction: 'Solve as many sums as you can. Punch in the answer and hit the tick.',
    hardInstruction: 'Solve as many sums as you can. Watch out for the odd tricky one!',
    better: 'higher',
    worst: 0,
    best: 99,
  },
  quickdraw: {
    title: 'Quick Draw',
    instruction:
      'Wait for "DRAW!", then tap to fire. Fire too early and it costs you half a second!',
    hardInstruction:
      'Wait for "DRAW!" and don\'t fall for the twitches. Firing early costs half a second!',
    better: 'lower',
    worst: QUICKDRAW_NO_SHOT,
    best: 0,
  },
  cups: {
    title: 'Cup Shuffle',
    instruction: 'Watch the ball, follow the cups as they shuffle, then tap the one hiding it.',
    hardInstruction: 'More cups, shuffled faster. Keep your eye on the ball, then tap its cup!',
    better: 'higher',
    worst: 0,
    best: 1,
  },
  balloon: {
    title: 'Balloon Pump',
    instruction:
      'Tap the left and right pumps in turn to blow up the balloon. Same side twice stalls you!',
    hardInstruction:
      'Left, right, left, right! It leaks now, and a stall lasts longer. Keep pumping!',
    better: 'higher',
    worst: 0,
    best: 999,
  },
  packing: {
    title: 'Pack It',
    instruction: 'Drag the boxes into the crate until it is full. Fill as many crates as you can!',
    hardInstruction: 'More boxes, trickier crates. Tap a box to turn it. Fill as many as you can!',
    better: 'higher',
    worst: 0,
    best: 20,
  },
  trace: {
    title: 'Trace It',
    instruction: 'Remember the shape, then draw it in one go. It vanishes once you start!',
    hardInstruction:
      'Trickier shapes. Remember it, then draw it in one go. It vanishes once you start!',
    better: 'lower',
    worst: 50,
    best: 0,
  },
  chess: {
    title: 'Chess Sweep',
    instruction:
      'Take every piece on the board. Every move must capture! Clear as many boards as you can.',
    hardInstruction:
      'Take every piece on the board. Every move must capture! You need more boards cleared now.',
    better: 'higher',
    worst: 0,
    best: 30,
  },
  darts: {
    title: 'Dart Wheel',
    instruction: "Tap to throw darts into the spinning wheel. Hit another dart and you're stunned!",
    hardInstruction:
      'The wheel speeds up and turns back, and pins get in the way. Tap to throw, miss the other darts!',
    better: 'higher',
    worst: 0,
    best: 99,
  },
  redlight: {
    title: 'Red Light',
    instruction:
      'Hold to run while the light is green. Let go on red: move then and you are caught!',
    hardInstruction:
      'Hold to run on green, let go on red. It fakes you out and turns without warning!',
    better: 'higher',
    worst: 0,
    best: 100,
    liveRank: true,
  },
  keeper: {
    title: 'Goalkeeper',
    instruction:
      'Tap the left or right of the screen to dive that way. Save as many shots as you can!',
    hardInstruction:
      'Tap left or right to dive. Faster shots, and some bend late. Watch the swerve!',
    better: 'higher',
    worst: 0,
    best: 99,
  },
  birds: {
    title: 'Birdwatching',
    instruction:
      'Drag to look around the tree, turn the focus until a bird is sharp, then snap it!',
    hardInstruction: 'Birds come and go now. Find one, focus until it is sharp, and snap it quick!',
    better: 'higher',
    worst: 0,
    best: 30,
  },
  pizza: {
    title: 'Pizza Maker',
    instruction:
      'Tap the toppings to make each pizza on the order. One wrong topping and it is binned!',
    hardInstruction:
      'Bigger orders, words only, and a topping changes every order. Read carefully, or it is binned!',
    better: 'higher',
    worst: 0,
    best: 30,
  },
};

export function instructionFor(id: MinigameId, level: number): string {
  const info = MINIGAMES[id];
  return isHard(level) ? info.hardInstruction : info.instruction;
}

const round1 = (value: number) => Math.round(value * 10) / 10;
const clampTo = (value: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, value));
const round2 = (value: number) => Math.round(value * 100) / 100;

/**
 * The score a player needs at this level to keep their lives: at most this for 'lower' games, at
 * least this for 'higher' ones. It starts easy and tightens every round.
 */
export function threshold(id: MinigameId, level: number): number {
  switch (id) {
    case 'countdown': {
      return round2(Math.max(0.12, 0.6 * 0.86 ** level));
    }
    case 'split': {
      return round1(Math.max(2, 12 * 0.85 ** level));
    }
    case 'tiles': {
      return Math.round(Math.min(70, 14 + 3.2 * level));
    }
    case 'moles': {
      // More moles pop up each level, for less time (see molesPlan): 9 or so at first, about 15
      // from level 2, 21 from level 5 and 25 by level 11. Fake-outs and masked decoys make the
      // later ones harder to pick out, so the bar never asks for more than 80% of the moles in the
      // leanest round.
      return Math.round(Math.min(18, 6 + 1.1 * level));
    }
    case 'candy': {
      return round1(Math.max(8, CANDY_MS / 1000 - 0.5 * level));
    }
    case 'count': {
      return Math.round(Math.max(4, 30 * 0.88 ** level));
    }
    case 'maths': {
      // Sums stay easy (within 20, and the 2, 5 and 10 times tables) with the odd tricky one when
      // hard, so it's mostly this bar that rises. An easy sum takes about a second to work out
      // and type, so it tops out at 8.
      return Math.round(Math.min(8, 2 + 0.4 * level));
    }
    case 'quickdraw': {
      return round2(Math.max(0.3, 0.65 * 0.93 ** level));
    }
    case 'cups': {
      // Pass or fail: find the ball. The shuffle gets harder instead.
      return 1;
    }
    case 'balloon': {
      return Math.round(Math.min(80, 25 + 4 * level));
    }
    case 'packing': {
      // Crates get bigger too, so the bar rises gently.
      return round1(Math.min(3, 1 + 0.15 * level));
    }
    case 'trace': {
      return round1(Math.max(3, 12 * 0.9 ** level));
    }
    case 'chess': {
      // Boards stay small, with captures lit up, at every level: a few more pawns come in over the
      // first levels, then only this bar rises. A board of 3 to 5 captures takes a quick player
      // about 3 seconds, swap included.
      return round1(Math.min(2.8, 1 + 0.18 * level));
    }
    case 'darts': {
      // A careful thrower who never clashes sticks about 20 at first and 15 once the wheel turns
      // wild, and real thumbs clash, so the bar tops out at 11. It starts at 6: a steady wheel
      // with no pins is easy pickings.
      return Math.round(Math.min(11, 6 + 0.65 * level));
    }
    case 'redlight': {
      // A perfect run reaches about 92m. A player who reacts in 0.3s and never risks the grace makes
      // about 60m, so this catches up with them around level 10.
      return Math.round(Math.min(60, 32 + 3 * level));
    }
    case 'keeper': {
      // Shots come quicker, faster and in greater number each level (see keeperShots), so a miss
      // or two is always allowed, more as the shots pile up. A keeper who reacts in about 0.4s
      // saves nearly every shot; a slow, jumpy one falls short most of the time once balls swerve.
      return Math.min(14, 4 + level - Math.floor(level / 4));
    }
    case 'birds': {
      // A player who knows where every bird is, and frames, focuses and snaps each in about a
      // second, gets every bird while they sit still and 9 to 12 once they come and go. One who
      // takes twice as long and fumbles a third of their focusing gets 5 or 6. Real players have
      // to hunt for the birds too, so the bar stays well short of either, catching the slow one
      // only from level 12.
      return Math.round(Math.min(6, 2 + 0.3 * level));
    }
    case 'pizza': {
      // Orders grow with the level, and hard tickets are words only with the tray shuffling every
      // order, so the bar tops out early. A quick player makes about 12 pizzas at first and 3.3
      // once orders are at their biggest; a slow one who bins a pizza in three makes 1.6.
      return round1(Math.min(2.5, 1.5 + 0.15 * level));
    }
  }
}

function formatCandy(score: number): string {
  const missing = candyMissing(score);
  return missing === null ? `${score.toFixed(2)}s` : `${CANDY_TARGET - missing}/${CANDY_TARGET}`;
}

/** Head Count's percent off: one decimal place when small, whole numbers past 10%. */
function formatCount(score: number): string {
  if (score === 0) return 'Exact!';
  return `${score.toFixed(score < 10 ? 1 : 0)}% off`;
}

/** True when the score is at least as good as the threshold. */
export function passes(id: MinigameId, score: number, bar: number): boolean {
  return MINIGAMES[id].better === 'higher' ? score >= bar : score <= bar;
}

/** Negative when a is the better score, positive when b is. No score is worse than any score. */
export function compareScores(id: MinigameId, a: number | null, b: number | null): number {
  if (a === null || b === null) return (a === null ? 1 : 0) - (b === null ? 1 : 0);
  return MINIGAMES[id].better === 'higher' ? b - a : a - b;
}

/** Clamps a reported score into the minigame's range. Undefined for anything that isn't a number. */
export function cleanScore(id: MinigameId, value: unknown): number | undefined {
  if (typeof value !== 'number' || !Number.isFinite(value)) return undefined;
  const { worst, best } = MINIGAMES[id];
  return Math.min(Math.max(worst, best), Math.max(Math.min(worst, best), value));
}

/** How long the play phase lasts. The countdown's length depends on its time jumps. */
export function durationMs(id: MinigameId, level: number, seed: number): number {
  if (id === 'countdown') return countdownPlan(seed, level).zeroMs + COUNTDOWN_TAIL_MS;
  if (id === 'packing') return PACKING_MS;
  if (id === 'birds') return BIRDS_MS;
  if (id === 'pizza') return PIZZA_MS;
  return id === 'candy' ? CANDY_MS : PLAY_MS;
}

/** A count with its noun, made plural unless it's one. */
function countOf(n: number, noun: string): string {
  const word = n === 1 ? noun : `${noun}s`;
  return `${n} ${word}`;
}

/** A score as the results show it. */
export function formatScore(id: MinigameId, score: number | null): string {
  if (score === null) return 'No score';
  switch (id) {
    case 'countdown': {
      return score >= NO_TAP ? 'No tap' : `${score.toFixed(2)}s off`;
    }
    case 'split': {
      return `${score.toFixed(1)}% off`;
    }
    case 'tiles': {
      return `${score} ${score === 1 ? 'tile' : 'tiles'}`;
    }
    case 'moles': {
      return countOf(score, 'mole');
    }
    case 'candy': {
      return formatCandy(score);
    }
    case 'count': {
      return formatCount(score);
    }
    case 'maths': {
      return `${score} correct`;
    }
    case 'quickdraw': {
      return score >= QUICKDRAW_NO_SHOT ? 'No shot' : `${score.toFixed(2)}s`;
    }
    case 'cups': {
      return score >= 1 ? 'Found it' : 'Wrong cup';
    }
    case 'balloon': {
      return countOf(score, 'pump');
    }
    case 'packing': {
      return `${score.toFixed(1)} crates`;
    }
    case 'trace': {
      return `${score.toFixed(1)}% off`;
    }
    case 'chess': {
      return `${score.toFixed(1)} boards`;
    }
    case 'darts': {
      return countOf(score, 'dart');
    }
    case 'redlight': {
      return score === 0 ? 'Caught!' : `${score}m`;
    }
    case 'keeper': {
      return countOf(score, 'save');
    }
    case 'birds': {
      return countOf(score, 'bird');
    }
    case 'pizza': {
      return `${score.toFixed(1)} pizzas`;
    }
  }
}

/** The bar to clear, as the intro and results show it. */
export function formatThreshold(id: MinigameId, bar: number): string {
  switch (id) {
    case 'countdown': {
      return `Within ${bar.toFixed(2)}s`;
    }
    case 'split': {
      return `Within ${bar.toFixed(1)}%`;
    }
    case 'tiles': {
      return `${bar}+ tiles`;
    }
    case 'moles': {
      return `${bar}+ moles`;
    }
    case 'candy': {
      return `Full by ${bar.toFixed(1)}s`;
    }
    case 'count': {
      return `Within ${bar}%`;
    }
    case 'maths': {
      return `${bar}+ correct`;
    }
    case 'quickdraw': {
      return `${bar.toFixed(2)}s or faster`;
    }
    case 'cups': {
      return 'Find the ball';
    }
    case 'balloon': {
      return `${bar}+ pumps`;
    }
    case 'packing': {
      return `${bar.toFixed(1)}+ crates`;
    }
    case 'trace': {
      return `Within ${bar.toFixed(1)}%`;
    }
    case 'chess': {
      return `${bar.toFixed(1)}+ boards`;
    }
    case 'darts': {
      return `${bar}+ darts`;
    }
    case 'redlight': {
      return `${bar}m+`;
    }
    case 'keeper': {
      return `${bar}+ saves`;
    }
    case 'birds': {
      return `${bar}+ birds`;
    }
    case 'pizza': {
      return `${bar.toFixed(1)}+ pizzas`;
    }
  }
}

// ---------------------------------------------------------------- seeded randomness

/** A small seeded random number generator (mulberry32), so every phone builds the same plan. */
export function seededRandom(seed: number): () => number {
  let state = seed >>> 0;
  return () => {
    state = (state + 0x6d_2b_79_f5) >>> 0;
    let t = state;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4_294_967_296;
  };
}

const pick = <T>(random: () => number, items: readonly T[]): T =>
  items[Math.floor(random() * items.length)];

// ---------------------------------------------------------------- countdown

export interface CountdownPlan {
  /** The number the timer starts from, in seconds. */
  from: number;
  /** When the timer fades out, from the start. */
  fadeAfterMs: number;
  /** Time jumps: at `atMs` from the start, the timer gains `delta` seconds (or loses, if negative). */
  jumps: { atMs: number; delta: number }[];
  /** When the timer really reaches zero, from the start. */
  zeroMs: number;
}

const JUMP_DELTAS = [-1.5, -1, -0.5, 0.5, 1, 1.5, 2];

/**
 * A timer from 5 seconds that fades out after 2. From HARD_FROM_LEVEL it also jumps: a pop such as
 * "+1s" says it gained or lost time, even after the digits have faded. Jumps never leave less than a
 * second on the clock or more than 5, and never move zero more than 2 seconds either way.
 */
export function countdownPlan(seed: number, level: number): CountdownPlan {
  const random = seededRandom(seed);
  const count = isHard(level) ? Math.min(4, 1 + Math.floor((level - HARD_FROM_LEVEL) / 2)) : 0;
  const jumps: CountdownPlan['jumps'] = [];
  let total = 0;
  let at = 0.8;
  for (let index = 0; index < count; index += 1) {
    at += 0.6 + random() * 0.8;
    const showing = COUNTDOWN_FROM - at + total;
    const options = JUMP_DELTAS.filter(delta => {
      const next = showing + delta;
      return next >= 1 && next <= COUNTDOWN_FROM && Math.abs(total + delta) <= 2;
    });
    if (showing < 1.5 || options.length === 0) break;
    const delta = pick(random, options);
    total += delta;
    jumps.push({ atMs: Math.round(at * 1000), delta });
  }
  return {
    from: COUNTDOWN_FROM,
    fadeAfterMs: level >= HARD_FROM_LEVEL + 4 ? 1500 : 2000,
    jumps,
    zeroMs: Math.round((COUNTDOWN_FROM + total) * 1000),
  };
}

/** What the timer reads `elapsedMs` after the start, in seconds. Negative after zero. */
export function countdownReading(plan: CountdownPlan, elapsedMs: number): number {
  let reading = plan.from - elapsedMs / 1000;
  for (const jump of plan.jumps) if (elapsedMs >= jump.atMs) reading += jump.delta;
  return reading;
}

// ---------------------------------------------------------------- split

export type Point = readonly [number, number];

export interface SplitPlan {
  /** A simple polygon in a 100 × 100 box. */
  shape: Point[];
  /** Holes in the shape: simple polygons inside it that never touch it or each other. */
  holes?: Point[][];
  /** The share of the shape to cut off, in percent, under 50. */
  target: number;
}

/** Shapes are scaled so the longer side of their box is this long, centred in the 100 × 100 box. */
const SHAPE_SIZE = 74;

/** Each slice shape as a simple polygon, roughly in a -1 to 1 box, before it's turned and sized. */
type SliceKind =
  | 'ell'
  | 'tee'
  | 'plus'
  | 'arrow'
  | 'star'
  | 'heart'
  | 'chomp'
  | 'moon'
  | 'comb'
  | 'hook'
  | 'bolt'
  | 'cup'
  | 'spiky'
  | 'cave'
  | 'splat'
  | 'snail'
  | 'ring'
  | 'cheese'
  | 'key'
  | 'gear';

/** Concave shapes that are still easy to read at a glance. */
const ODD_KINDS: readonly SliceKind[] = ['ell', 'tee', 'plus', 'arrow', 'star', 'heart', 'chomp'];
/** Stranger ones, for the hard variant: long arms, deep bites, caves and holes. */
const STRANGE_KINDS: readonly SliceKind[] = [
  'star',
  'moon',
  'comb',
  'hook',
  'bolt',
  'cup',
  'spiky',
  'cave',
  'splat',
  'snail',
  'ring',
  'cheese',
  'key',
  'gear',
];

const TAU = Math.PI * 2;

/** Points along a circle's arc, from one angle to another in radians, both ends included. */
function arcPoints(cx: number, cy: number, r: number, from: number, to: number, count: number) {
  return Array.from({ length: count + 1 }, (_, index): Point => {
    const angle = from + ((to - from) * index) / count;
    return [cx + Math.cos(angle) * r, cy + Math.sin(angle) * r];
  });
}

/** A star with `spikes` points, its inner corners `inner` of the way out. */
function starPoints(spikes: number, inner: number): Point[] {
  return Array.from({ length: spikes * 2 }, (_, index): Point => {
    const angle = (index / (spikes * 2)) * TAU - Math.PI / 2;
    const r = index % 2 ? inner : 1;
    return [Math.cos(angle) * r, Math.sin(angle) * r];
  });
}

function sliceShape(kind: SliceKind, random: () => number): Point[] {
  switch (kind) {
    case 'ell': {
      const arm = 0.3 + random() * 0.4;
      return [
        [-1, -1],
        [-1 + arm, -1],
        [-1 + arm, 1 - arm],
        [1, 1 - arm],
        [1, 1],
        [-1, 1],
      ];
    }
    case 'tee': {
      const stem = 0.25 + random() * 0.25;
      return [
        [-1, -1],
        [1, -1],
        [1, -0.4],
        [stem, -0.4],
        [stem, 1],
        [-stem, 1],
        [-stem, -0.4],
        [-1, -0.4],
      ];
    }
    case 'plus': {
      const w = 0.25 + random() * 0.15;
      return [
        [-w, -1],
        [w, -1],
        [w, -w],
        [1, -w],
        [1, w],
        [w, w],
        [w, 1],
        [-w, 1],
        [-w, w],
        [-1, w],
        [-1, -w],
        [-w, -w],
      ];
    }
    case 'arrow': {
      return [
        [-1, -0.3],
        [0.15, -0.3],
        [0.15, -0.85],
        [1, 0],
        [0.15, 0.85],
        [0.15, 0.3],
        [-1, 0.3],
      ];
    }
    case 'star': {
      return starPoints(5 + Math.floor(random() * 2), 0.42 + random() * 0.1);
    }
    case 'heart': {
      return Array.from({ length: 40 }, (_, index): Point => {
        const angle = (index / 40) * TAU;
        const x = 16 * Math.sin(angle) ** 3;
        const y = 13 * Math.cos(angle) - 5 * Math.cos(2 * angle) - 2 * Math.cos(3 * angle);
        return [x / 16, -(y - Math.cos(4 * angle)) / 16];
      });
    }
    case 'chomp': {
      // A round shape with a wedge bitten out of it.
      const mouth = 0.4 + random() * 0.5;
      return [[0, 0], ...arcPoints(0, 0, 1, mouth, TAU - mouth, 36)];
    }
    case 'moon': {
      // The outer arc round the right, then back along an arc that bites into the left.
      const outer = arcPoints(0, 0, 1, (-2 * Math.PI) / 3, (2 * Math.PI) / 3, 28);
      const inner = arcPoints(-1.3, 0, 1.179, 0.825, -0.825, 16).slice(1, -1);
      return [...outer, ...inner];
    }
    case 'comb': {
      // An E: a spine and three teeth.
      return [
        [-1, -1],
        [1, -1],
        [1, -0.6],
        [-0.4, -0.6],
        [-0.4, -0.2],
        [0.6, -0.2],
        [0.6, 0.2],
        [-0.4, 0.2],
        [-0.4, 0.6],
        [1, 0.6],
        [1, 1],
        [-1, 1],
      ];
    }
    case 'hook': {
      // A thick C: round the outside one way and back round the inside.
      const gap = 0.6 + random() * 0.4;
      return [
        ...arcPoints(0, 0, 1, gap, TAU - gap, 30),
        ...arcPoints(0, 0, 0.5, TAU - gap, gap, 18),
      ];
    }
    case 'bolt': {
      return [
        [0.25, -1],
        [-0.45, 0.12],
        [0.02, 0.12],
        [-0.25, 1],
        [0.5, -0.22],
        [0.04, -0.22],
        [0.4, -1],
      ];
    }
    case 'cup': {
      // A U with thick walls.
      const wall = 0.3 + random() * 0.3;
      return [
        [-1, -1],
        [-1 + wall, -1],
        [-1 + wall, 1 - wall],
        [1 - wall, 1 - wall],
        [1 - wall, -1],
        [1, -1],
        [1, 1],
        [-1, 1],
      ];
    }
    case 'spiky': {
      // A star-shaped blob: every point is visible from the middle, so it never crosses itself.
      const sides = 9 + Math.floor(random() * 6);
      return Array.from({ length: sides }, (_, index) => {
        const angle = ((index + (random() - 0.5) * 0.5) / sides) * TAU;
        const r = index % 2 ? 0.3 + random() * 0.3 : 0.8 + random() * 0.2;
        return [Math.cos(angle) * r, Math.sin(angle) * r] as Point;
      });
    }
    case 'cave': {
      // A round rock with a wide cave inside, reached through a narrow mouth.
      const mouth = 0.12 + random() * 0.1;
      const depth = 0.5 + random() * 0.15;
      const outer = Math.asin(mouth);
      const inner = Math.asin(mouth / depth);
      return [
        ...arcPoints(0, 0, 1, outer, TAU - outer, 36),
        ...arcPoints(0, 0, depth, TAU - inner, inner, 24),
      ];
    }
    case 'splat': {
      // Long rounded arms of different lengths, round a small middle.
      const arms = 5 + Math.floor(random() * 3);
      const lengths = Array.from({ length: arms }, () => 0.65 + random() * 0.35);
      const steps = arms * 12;
      return Array.from({ length: steps }, (_, index): Point => {
        const along = index / 12;
        const reach = ((1 + Math.cos(along * TAU)) / 2) ** 1.5;
        const r = 0.32 + (lengths[Math.round(along) % arms] - 0.32) * reach;
        const angle = (index / steps) * TAU;
        return [Math.cos(angle) * r, Math.sin(angle) * r];
      });
    }
    case 'snail': {
      // A thick arm that curls in on itself: out along one side, back along the other.
      const turns = 1.4 + random() * 0.25;
      const side = (offset: number) =>
        Array.from({ length: 49 }, (_, index): Point => {
          const t = index / 48;
          const r = 0.25 + 0.6 * t + offset;
          const angle = t * turns * TAU;
          return [Math.cos(angle) * r, Math.sin(angle) * r];
        });
      return [...side(0.12), ...side(-0.12).toReversed()];
    }
    case 'ring':
    case 'cheese': {
      return arcPoints(0, 0, 1, 0, TAU, 48).slice(1);
    }
    case 'key': {
      // A round head, and a shaft with two teeth.
      const neck = Math.asin(0.13 / 0.45);
      return [
        ...arcPoints(-0.55, 0, 0.45, neck, TAU - neck, 30),
        [1, -0.13],
        [1, 0.45],
        [0.8, 0.45],
        [0.8, 0.13],
        [0.6, 0.13],
        [0.6, 0.38],
        [0.4, 0.38],
        [0.4, 0.13],
      ];
    }
    case 'gear': {
      const teeth = 7 + Math.floor(random() * 3);
      return Array.from({ length: teeth * 4 }, (_, index): Point => {
        const r = index % 4 < 2 ? 1 : 0.72;
        const angle = (index / (teeth * 4)) * TAU;
        return [Math.cos(angle) * r, Math.sin(angle) * r];
      });
    }
  }
}

/** The holes in a slice shape, in the same box as sliceShape(). Most kinds have none. */
function sliceHoles(kind: SliceKind, random: () => number): Point[][] {
  const hole = (cx: number, cy: number, r: number) => arcPoints(cx, cy, r, 0, TAU, 28).slice(1);
  switch (kind) {
    case 'ring': {
      // Off to one side, so halving it takes some thought.
      const r = 0.4 + random() * 0.2;
      return [hole((0.8 - r) * random(), 0, r)];
    }
    case 'cheese': {
      // One in each third of the circle, so they never touch.
      return [0, 1, 2].map(index => {
        const angle = ((index + (random() - 0.5) * 0.2) / 3) * TAU;
        return hole(Math.cos(angle) * 0.53, Math.sin(angle) * 0.53, 0.17 + random() * 0.17);
      });
    }
    case 'key': {
      return [hole(-0.6, 0, 0.22)];
    }
    case 'gear': {
      return [hole(0, 0, 0.25 + random() * 0.25)];
    }
    default: {
      return [];
    }
  }
}

/**
 * Stretches, mirrors and turns the shape and its holes, then sizes and centres them in the
 * 100 × 100 box.
 */
function placeShape(
  points: readonly Point[],
  holes: readonly Point[][],
  stretch: number,
  mirror: boolean,
  turn: number
): { shape: Point[]; holes: Point[][] } {
  const [cos, sin] = [Math.cos(turn), Math.sin(turn)];
  const move = ([rawX, rawY]: Point): Point => {
    const x = (mirror ? -rawX : rawX) * stretch;
    const y = rawY / stretch;
    return [x * cos - y * sin, x * sin + y * cos];
  };
  const moved = points.map(point => move(point));
  const xs = moved.map(([x]) => x);
  const ys = moved.map(([, y]) => y);
  const [left, right, top, bottom] = [
    Math.min(...xs),
    Math.max(...xs),
    Math.min(...ys),
    Math.max(...ys),
  ];
  const scale = SHAPE_SIZE / Math.max(right - left, bottom - top);
  const [midX, midY] = [(left + right) / 2, (top + bottom) / 2];
  const place = ([x, y]: Point): Point => [
    round2(50 + (x - midX) * scale),
    round2(50 + (y - midY) * scale),
  ];
  return {
    shape: moved.map(point => place(point)),
    holes: holes.map(hole => hole.map(point => place(move(point)))),
  };
}

/**
 * The share to cut off: odd numbers that are hard to eyeball, never a tidy 10 or 25. Level 0 sticks
 * to fives, so the first go is gentle.
 */
function sliceTarget(random: () => number, level: number): number {
  if (level <= 0) return pick(random, [15, 20, 30, 35, 40, 45]);
  const lo = isHard(level) ? 6 : 8;
  const hi = isHard(level) ? 48 : 46;
  let target = lo;
  for (let attempt = 0; attempt < 20; attempt += 1) {
    target = lo + Math.floor(random() * (hi - lo + 1));
    if (target % 5 !== 0) break;
  }
  return target;
}

/**
 * A shape and a share to cut off. Level 0 uses regular shapes (a triangle, square, hexagon or
 * circle). Easy levels after that mix in concave shapes (an L, T, plus, arrow, star, heart or
 * chomped circle), more of them each level. Hard levels use stranger ones, squashed or
 * stretched: long arms (a splat, spiky blob or star), deep bites and caves (a crescent, comb, C,
 * snail or cave), or holes (a ring, cheese, key or gear). Shares are odd numbers that are hard to
 * eyeball, such as 17% or 38%.
 */
export function splitPlan(seed: number, level: number): SplitPlan {
  const random = seededRandom(seed);
  const turn = random() * TAU;
  const target = sliceTarget(random, level);
  const hard = isHard(level);
  const oddChance = hard ? 1 : Math.min(0.8, 0.25 * level);
  if (random() >= oddChance) {
    const sides = pick(random, [3, 4, 6, 48]);
    const shape = Array.from({ length: sides }, (_, index) =>
      polar(turn + (index / sides) * TAU, SHAPE_SIZE / 2)
    );
    return { shape, target };
  }
  const kind = pick(random, hard ? STRANGE_KINDS : ODD_KINDS);
  const raw = sliceShape(kind, random);
  const rawHoles = sliceHoles(kind, random);
  const stretch = hard ? 0.75 + random() * 0.5 : 1;
  const mirror = random() < 0.5;
  return { ...placeShape(raw, rawHoles, stretch, mirror, turn), target };
}

function polar(angle: number, radius: number): Point {
  return [round2(50 + Math.cos(angle) * radius), round2(50 + Math.sin(angle) * radius)];
}

export function polygonArea(points: readonly Point[]): number {
  let twice = 0;
  for (let index = 0; index < points.length; index += 1) {
    const [x1, y1] = points[index];
    const [x2, y2] = points[(index + 1) % points.length];
    twice += x1 * y2 - x2 * y1;
  }
  return Math.abs(twice) / 2;
}

/**
 * The part of the polygon to the left of the line through a and b (Sutherland–Hodgman against one
 * half-plane). A concave polygon can come out as several pieces joined by zero-width edges along
 * the line, which add no area and draw nothing.
 */
export function clipLeft(points: readonly Point[], a: Point, b: Point): Point[] {
  const side = ([x, y]: Point) => (b[0] - a[0]) * (y - a[1]) - (b[1] - a[1]) * (x - a[0]);
  const out: Point[] = [];
  for (let index = 0; index < points.length; index += 1) {
    const current = points[index];
    const next = points[(index + 1) % points.length];
    const sc = side(current);
    const sn = side(next);
    if (sc >= 0) out.push(current);
    if (sc >= 0 !== sn >= 0) {
      const t = sc / (sc - sn);
      out.push([current[0] + (next[0] - current[0]) * t, current[1] + (next[1] - current[1]) * t]);
    }
  }
  return out;
}

/**
 * How the line through a and b splits the shape: the smaller side's share in percent (0 when the
 * line misses), and whether that's the left side. Holes don't count towards either side.
 */
export function splitShare(
  shape: readonly Point[],
  a: Point,
  b: Point,
  holes: readonly (readonly Point[])[] = []
): { share: number; left: boolean } {
  /** What's left of an outline's area once its holes' are taken away. */
  const solid = (area: (points: readonly Point[]) => number) =>
    holes.reduce((sum, hole) => sum - area(hole), area(shape));
  const total = solid(polygonArea);
  if (total === 0 || (a[0] === b[0] && a[1] === b[1])) return { share: 0, left: true };
  const left = (solid(points => polygonArea(clipLeft(points, a, b))) / total) * 100;
  return left <= 50 ? { share: left, left: true } : { share: 100 - left, left: false };
}

/** The split's score: how far the smaller side is from the target, in percentage points. */
export function splitScore(plan: SplitPlan, a: Point, b: Point): number {
  return round1(Math.abs(splitShare(plan.shape, a, b, plan.holes).share - plan.target));
}

// ---------------------------------------------------------------- tiles

export const TILE_LANES = 4;

export interface TilesPlan {
  /** Each row's dark tiles, as lane numbers, bottom row first. */
  rows: number[][];
  /** How long a wrong tap freezes the player. */
  freezeMs: number;
}

/** Rows of dark tiles. From HARD_FROM_LEVEL some rows have two, and wrong taps freeze longer. */
export function tilesPlan(seed: number, level: number): TilesPlan {
  const random = seededRandom(seed);
  const doubles = isHard(level) ? Math.min(0.4, 0.15 + 0.05 * (level - HARD_FROM_LEVEL)) : 0;
  const rows = Array.from({ length: 300 }, () => {
    const lane = Math.floor(random() * TILE_LANES);
    if (random() >= doubles) return [lane];
    const other = (lane + 1 + Math.floor(random() * (TILE_LANES - 1))) % TILE_LANES;
    return [lane, other];
  });
  return { rows, freezeMs: isHard(level) ? 900 : 600 };
}

// ---------------------------------------------------------------- candy

/** A time the jar's lid shuts, from the start of the round. */
export interface CandyLid {
  /** It starts to rattle, as a warning. */
  warnAt: number;
  /** It slams shut: taps from now bounce off it and knock a candy out. */
  shutAt: number;
  /** It lifts off again. */
  openAt: number;
}

export interface CandyPlan {
  /** In order, none overlapping. */
  lids: CandyLid[];
}

/** A tap on the shut lid knocks this many candies out of the jar. */
export const CANDY_KNOCK = 1;

/**
 * When the jar's lid shuts. Mashing with every finger gets a jar full fast, so the lid keeps
 * slamming shut, and each tap on it knocks a candy out: players have to watch it. Level 0 shuts it
 * two or three times with a long rattle first. Each level rattles for less time and leaves less
 * time open, so by the hard levels it's shutting every couple of seconds with barely a warning.
 */
export function candyPlan(seed: number, level: number): CandyPlan {
  const random = seededRandom(seed);
  const warnMs = Math.max(220, 800 - 70 * level);
  const openMs = Math.max(900, 4200 - 350 * level);
  const longest = isHard(level) ? 1100 : 850;
  const lids: CandyLid[] = [];
  let at = 1500 + random() * 1500;
  for (;;) {
    const shutAt = Math.round(at + warnMs);
    const openAt = shutAt + Math.round(450 + random() * (longest - 450));
    if (openAt > CANDY_MS) break;
    lids.push({ warnAt: Math.round(at), shutAt, openAt });
    at = openAt + openMs * (0.7 + random() * 0.6);
  }
  return { lids };
}

/** Whether the lid is open, rattling or shut `ms` into the round. */
export function lidAt(plan: CandyPlan, ms: number): 'open' | 'warn' | 'shut' {
  for (const lid of plan.lids) {
    if (ms < lid.warnAt) return 'open';
    if (ms < lid.shutAt) return 'warn';
    if (ms < lid.openAt) return 'shut';
  }
  return 'open';
}

/**
 * The candy jar's score: seconds to fill it, counting spill time. A jar still short at the end
 * scores more than the play time, by a tenth of a second for each missing candy, plus one, so it's
 * worse than any full jar and the results can still show how close it got.
 */
export function candyScore(finishMs: number | null, count: number): number {
  if (finishMs !== null) return round2(finishMs / 1000);
  const missing = CANDY_TARGET - Math.min(count, CANDY_TARGET);
  return round2(CANDY_MS / 1000 + (missing + 1) / 10);
}

/** How many candies a score was short by, or null for a full jar. */
function candyMissing(score: number): number | null {
  if (score <= CANDY_MS / 1000) return null;
  return Math.max(0, Math.round((score - CANDY_MS / 1000) * 10) - 1);
}

// ---------------------------------------------------------------- milestones and details

/**
 * Moments in a phone's minigame worth a sound and a pop on the big screen: every 10 tiles, a frozen
 * thumb, a wrong whack or a bomb, a half-full or full jar, a spill.
 */
export const EVENT_KINDS = [
  'streak',
  'freeze',
  'decoy',
  'bomb',
  'half',
  'full',
  'spill',
  'exact',
  'combo',
  'flinch',
  'bang',
  'found',
  'inflate',
  'stall',
  'packed',
  'board',
  'clash',
  'wheel',
  'caught',
  'saves',
  'goal',
  'snap',
  'served',
  'binned',
] as const;
export type EventKind = (typeof EVENT_KINDS)[number];

export function isEventKind(value: unknown): value is EventKind {
  return typeof value === 'string' && (EVENT_KINDS as readonly string[]).includes(value);
}

/** Extra facts a phone sends with its score, so others can see how it went. */
export interface Detail {
  /** Zero In: seconds from zero to the tap. Negative is early. */
  offset?: number;
  /** Slice: the two dots, in the shape's 100 × 100 box. */
  a?: Point;
  b?: Point;
  /** Tile Dash: wrong taps. */
  misses?: number;
  /** Whack-a-Mole: things whacked that weren't moles. */
  decoys?: number;
  /** Candy Jar: candies over the target. */
  spilled?: number;
  /** Head Count: the number guessed. */
  guess?: number;
  /** Quick Maths: wrong answers. */
  wrong?: number;
  /** Quick Draw: shots fired before the draw. */
  flinches?: number;
  /** Cup Shuffle: the cup tapped, counting from 0 on the left. */
  picked?: number;
  /** Balloon Pump: stalls from hitting the same pump twice. */
  stalls?: number;
  /** Trace It: the drawing, at most PATH_POINTS points in the shape's 100 × 100 box. */
  path?: Point[];
  /** Chess Sweep: boards that hit a dead end and reset. */
  resets?: number;
  /** Dart Wheel: darts that hit another dart or a pin. */
  clashes?: number;
  /** Red Light: 1 when caught moving on red. */
  caught?: number;
  /** Goalkeeper: shots that got past. */
  goals?: number;
  /** Birdwatching: photos that caught no bird sharp. */
  blurry?: number;
  /** Pizza Maker: pizzas binned for a wrong topping. */
  binned?: number;
}

/** The most points a Trace It drawing sends. Phones thin their drawing down to this. */
export const PATH_POINTS = 60;

type DetailType = 'number' | 'point' | 'path';

const DETAIL_FIELDS: Record<MinigameId, Partial<Record<keyof Detail, DetailType>>> = {
  countdown: { offset: 'number' },
  split: { a: 'point', b: 'point' },
  tiles: { misses: 'number' },
  moles: { decoys: 'number' },
  candy: { spilled: 'number' },
  count: { guess: 'number' },
  maths: { wrong: 'number' },
  quickdraw: { flinches: 'number' },
  cups: { picked: 'number' },
  balloon: { stalls: 'number' },
  packing: {},
  trace: { path: 'path' },
  chess: { resets: 'number' },
  darts: { clashes: 'number' },
  redlight: { caught: 'number' },
  keeper: { goals: 'number' },
  birds: { blurry: 'number' },
  pizza: { binned: 'number' },
};

const isFiniteNumber = (value: unknown): value is number =>
  typeof value === 'number' && Number.isFinite(value);

/** Keeps only the detail fields this minigame sends, as clamped numbers. */
/** A point in a drawing's 100 × 100 box, or null when it isn't one. Allows a little past the edges. */
function cleanPoint(raw: unknown): Point | null {
  if (!Array.isArray(raw) || raw.length !== 2 || !raw.every(isFiniteNumber)) return null;
  return [round1(clampTo(raw[0], -10, 110)), round1(clampTo(raw[1], -10, 110))];
}

function cleanField(type: DetailType, raw: unknown): number | Point | Point[] | null {
  if (type === 'number') return isFiniteNumber(raw) ? round2(clampTo(raw, -1000, 1000)) : null;
  if (type === 'point') return cleanPoint(raw);
  if (!Array.isArray(raw)) return null;
  const points = raw.slice(0, PATH_POINTS).map(cleanPoint);
  return points.every(point => point !== null) && points.length > 0 ? points : null;
}

/** Keeps only the detail fields this minigame sends, as clamped numbers, points and paths. */
export function cleanDetail(id: MinigameId, value: unknown): Detail | undefined {
  if (typeof value !== 'object' || value === null) return undefined;
  const input = value as Record<string, unknown>;
  const out: Record<string, unknown> = {};
  for (const [field, type] of Object.entries(DETAIL_FIELDS[id]) as [keyof Detail, DetailType][]) {
    const clean = cleanField(type, input[field]);
    if (clean !== null) out[field] = clean;
  }
  return Object.keys(out).length > 0 ? out : undefined;
}
