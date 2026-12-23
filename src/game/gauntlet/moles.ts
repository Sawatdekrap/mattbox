/**
 * Whack-a-Mole: moles pop up out of six holes, and a tap on one whacks it for a point. Other things
 * pop up too, and whacking one of those costs points: a bunny or a garden gnome costs one, and from
 * HARD_FROM_LEVEL a bomb costs two. Like minigames.ts, this must stay free of Node and DOM APIs: the
 * server and the big screen may import it too.
 *
 * As the level rises, moles start faking out: one peeks out of its hole, then ducks back down
 * without coming up, and something else often pops up in that hole straight after. Once hard,
 * bunnies and gnomes can come up wearing a mole mask.
 *
 * Times are in ms from the start of the round.
 */
import { isHard, seededRandom } from './minigames';

export const MOLE_HOLES = 6;
/** How long the round runs: the same as most minigames. */
const PLAY_MS = 10_000;
/** Nothing pops up before this, so the first one shows after the whistle. */
export const FIRST_POP_MS = 400;
/** Everything has gone back down by this. */
export const LAST_DOWN_MS = PLAY_MS - 150;
/** How long it takes to sink back into its hole. A hole stays empty a moment after, too. */
export const SINK_MS = 180;
const HOLE_REST_MS = 150;
/** How long a fake-out peek lasts, from starting to rise to starting to duck back down. */
export const PEEK_MS = { least: 280, most: 480 } as const;
/** The share of fake-outs followed by a non-mole in the same hole, decoys allowing. */
const FAKE_DECOY_CHANCE = 0.55;
/** The share of fake-outs that nothing follows at all. */
const FAKE_ALONE_CHANCE = 0.2;

export type DecoyKind = 'bunny' | 'gnome' | 'bomb';
export type PopKind = 'mole' | DecoyKind;

/** What whacking each non-mole costs. */
export const DECOY_COST: Record<DecoyKind, number> = { bunny: 1, gnome: 1, bomb: 2 };

export interface Pop {
  /** Which hole, from 0 to MOLE_HOLES - 1. */
  hole: number;
  kind: PopKind;
  /** When it starts to pop up, and when it starts to sink back down if nobody whacks it. */
  upAt: number;
  downAt: number;
  /** A mole faking out: it only peeks out, and can't be whacked. */
  peek: boolean;
  /** A bunny or gnome in a mole mask. Whacking it still costs a point. */
  mask: boolean;
}

export interface MolesPlan {
  /** In the order they pop up. */
  pops: Pop[];
}

/** How long each one stays up, give or take 15%: 1.15s at first, down to 0.5s by level 11. */
export function moleShowMs(level: number): number {
  return Math.max(500, 1150 - 60 * level);
}

/** How many are up at once, at most: 2 at first, 3 from level 2 and 4 from level 5. */
export function molesUp(level: number): number {
  return Math.min(4, 2 + Math.floor((level + 1) / 3));
}

/** The rest between one pop going down and the next in the same lane: shorter as levels rise. */
function laneGap(random: () => number, level: number): number {
  return Math.max(100, 200 - 10 * level) + random() * Math.max(220, 400 - 20 * level);
}

/** The share of pops that aren't moles: 15% at first, rising to 35%. Peeks don't count. */
export function decoyShare(level: number): number {
  return Math.min(0.35, 0.15 + 0.02 * level);
}

/** The share of pops that are fake-outs: none before level 3, then 10%, rising to 35%. */
export function fakeShare(level: number): number {
  return level < 3 ? 0 : Math.min(0.35, 0.1 + 0.04 * (level - 3));
}

/** The share of bunnies and gnomes in a mole mask: none until hard, then a quarter, up to 60%. */
export function maskShare(level: number): number {
  return isHard(level) ? Math.min(0.6, 0.25 + 0.05 * (level - 5)) : 0;
}

/** Which non-moles can pop up: bunnies at first, gnomes from level 2, bombs once hard. */
export function decoyKinds(level: number): DecoyKind[] {
  if (isHard(level)) return ['bunny', 'gnome', 'bomb'];
  return level >= 2 ? ['bunny', 'gnome'] : ['bunny'];
}

const between = (random: () => number, lo: number, hi: number) => lo + random() * (hi - lo);

const plainPop = (hole: number, upAt: number, length: number, peek = false): Pop => ({
  hole,
  kind: 'mole',
  upAt,
  downAt: upAt + length,
  peek,
  mask: false,
});

/**
 * A fake-out in a hole: a mole peeks and ducks back down, then, most of the time, something pops up
 * there straight after. Whatever comes after is left out when it wouldn't be down in time.
 */
function fakeOut(random: () => number, hole: number, upAt: number, length: number): Pop[] {
  const peek = plainPop(hole, upAt, Math.round(between(random, PEEK_MS.least, PEEK_MS.most)), true);
  const followAt = peek.downAt + SINK_MS + Math.round(between(random, 30, 150));
  const alone = random() < FAKE_ALONE_CHANCE || followAt + length > LAST_DOWN_MS;
  return alone ? [peek] : [peek, plainPop(hole, followAt, length)];
}

/**
 * The round's pops. Each of molesUp(level) "lanes" pops something up, waits for it to go down, rests
 * a moment, and pops the next, in whichever hole is free. Lanes start staggered, so pops don't
 * bunch up. A hole is never used again until what was in it has sunk and it has rested.
 *
 * Some pops are fake-outs (fakeShare): a mole peeks, ducks back down, and usually something pops
 * up in the same hole just after, more often than not a non-mole. Exactly decoyShare(level) of the
 * pops that aren't peeks are non-moles, so every round has about as many moles as any other at its
 * level. The first pop is always a real mole.
 */
export function molesPlan(seed: number, level: number): MolesPlan {
  const random = seededRandom(seed);
  const show = moleShowMs(level);
  const lanes = molesUp(level);
  const fakes = fakeShare(level);
  // Fake-outs come every so many pops in each lane, not at random, so every round loses about the
  // same time to them and has about as many moles as any other at its level.
  const every = fakes > 0 ? Math.max(2, Math.round(1 / fakes)) : Infinity;
  const count = Array.from({ length: lanes }, () => Math.floor(random() * 4));
  const freeAt = Array.from({ length: MOLE_HOLES }, () => 0);
  const next = Array.from(
    { length: lanes },
    (_, lane) => FIRST_POP_MS + (lane * show) / lanes + random() * 150
  );
  const pops: Pop[] = [];
  /** Pops that come straight after a fake-out in the same hole. */
  const followers = new Set<Pop>();
  for (;;) {
    const lane = next.indexOf(Math.min(...next));
    if (!Number.isFinite(next[lane])) break;
    const upAt = Math.round(next[lane]);
    const free = freeAt.flatMap((at, hole) => (at <= upAt ? [hole] : []));
    if (free.length === 0) {
      next[lane] = upAt + 100;
      continue;
    }
    const hole = free[Math.floor(random() * free.length)];
    const length = Math.round(show * between(random, 0.85, 1.15));
    count[lane] += 1;
    const fake = pops.length > 0 && count[lane] % every === 0;
    const turn = fake ? fakeOut(random, hole, upAt, length) : [plainPop(hole, upAt, length)];
    if (turn.at(-1)!.downAt > LAST_DOWN_MS) {
      next[lane] = Infinity;
      continue;
    }
    pops.push(...turn);
    if (turn.length > 1) followers.add(turn[1]);
    const downAt = turn.at(-1)!.downAt;
    freeAt[hole] = downAt + SINK_MS + HOLE_REST_MS;
    next[lane] = downAt + laneGap(random, level);
  }
  pops.sort((a, b) => a.upAt - b.upAt);
  dealDecoys(random, level, pops, followers);
  return { pops };
}

/**
 * Turns decoyShare(level) of the real pops into non-moles: fake-outs' followers first, more often
 * than not, then the rest at random. Never the first pop. Bunnies and gnomes may wear a mole mask.
 */
function dealDecoys(
  random: () => number,
  level: number,
  pops: Pop[],
  followers: ReadonlySet<Pop>
): void {
  const kinds = decoyKinds(level);
  const real = pops.filter(pop => !pop.peek);
  let left = Math.round(real.length * decoyShare(level));
  const chosen: Pop[] = [];
  for (const pop of real) {
    if (left > 0 && followers.has(pop) && random() < FAKE_DECOY_CHANCE) {
      chosen.push(pop);
      left -= 1;
    }
  }
  const rest = real.slice(1).filter(pop => !chosen.includes(pop));
  for (let index = rest.length - 1; index > 0; index -= 1) {
    const swap = Math.floor(random() * (index + 1));
    [rest[index], rest[swap]] = [rest[swap], rest[index]];
  }
  chosen.push(...rest.slice(0, left));
  const masks = maskShare(level);
  for (const pop of chosen) {
    pop.kind = kinds[Math.floor(random() * kinds.length)];
    pop.mask = pop.kind !== 'bomb' && random() < masks;
  }
}

/** What a whack is worth: a point for a mole, less the cost for anything else. */
export function whackValue(kind: PopKind): number {
  return kind === 'mole' ? 1 : -DECOY_COST[kind];
}
