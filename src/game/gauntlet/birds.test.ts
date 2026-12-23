import { describe, expect, it } from 'vitest';
import {
  birdLayers,
  birdRadius,
  birdsPlan,
  blurFor,
  branchPoint,
  centreOn,
  clampCamera,
  DEPTHS,
  FLY_MS,
  focusTolerance,
  FRAME_INSET,
  frameFor,
  framing,
  hiddenShare,
  inSightAt,
  isHidden,
  isSharp,
  LAYER_NAMES,
  layerSize,
  MAX_BLUR,
  PAN_X,
  PAN_Y,
  parallax,
  perchedAt,
  scoreOf,
  START_CAMERA,
  START_FOCUS,
  startBirds,
  takePhoto,
  toView,
  VIEW_H,
  VIEW_W,
  WIND_MS,
} from './birds';
import type { BirdsPlan, BirdsState, Camera, Perch, TreeLayer } from './birds';
import { BIRDS_MS, formatScore, HARD_FROM_LEVEL, seededRandom, threshold } from './minigames';

const SEEDS = Array.from({ length: 40 }, (_, index) => index * 7919 + 3);
const LEVELS = [0, 1, 2, 3, 4, HARD_FROM_LEVEL, HARD_FROM_LEVEL + 3, HARD_FROM_LEVEL + 8, 40];

const average = (values: number[]) => values.reduce((sum, value) => sum + value, 0) / values.length;
const plansAt = (level: number) => SEEDS.map(seed => birdsPlan(seed, level));
const perchesAt = (level: number) => plansAt(level).flatMap(plan => plan.perches);

/** An empty layer, for hand-made plans. */
const layer = (name: TreeLayer['name'], cover: TreeLayer['cover'] = []): TreeLayer => ({
  name,
  depth: DEPTHS[name],
  parallax: parallax(DEPTHS[name]),
  ...layerSize(DEPTHS[name]),
  trunk: null,
  branches: [],
  cover,
});

/** A bird in the big tree, there all round, for hand-made plans. */
const perch = (bird: number, x: number, y: number, more: Partial<Perch> = {}): Perch => ({
  bird,
  species: 'robin',
  layer: 'mid',
  depth: DEPTHS.mid,
  x,
  y,
  r: 6,
  facing: 1,
  arriveMs: 0,
  leaveMs: BIRDS_MS,
  ...more,
});

const handPlan = (perches: Perch[], lens: TreeLayer['cover'] = []): BirdsPlan => ({
  layers: LAYER_NAMES.map(name => layer(name, name === 'lens' ? lens : [])),
  perches,
  birds: new Set(perches.map(one => one.bird)).size,
  tolerance: 0.1,
});

interface Skill {
  /** Time to spot the next bird and line up, before any panning. */
  aimMs: number;
  /** Time to pan one scene unit. */
  panMs: number;
  /** Time to turn the focus to another layer. */
  focusMs: number;
  /** The share of photos taken a little out of focus, then taken again. */
  fumble: number;
}

const GOOD: Skill = { aimMs: 300, panMs: 8, focusMs: 500, fumble: 0 };
const SLOPPY: Skill = { aimMs: 650, panMs: 14, focusMs: 1000, fumble: 0.35 };

/**
 * A player who knows where every bird is. Each time, they go for the bird they can photograph
 * soonest: panning to frame it in the clear, refocusing if it's on another layer, and waiting for
 * it to land and the shutter to wind on. They never chase a bird that's yet to fly in.
 */
/** The bird the player can photograph soonest, and when, or null if there's none to go for. */
function soonest(
  plan: BirdsPlan,
  state: BirdsState,
  player: { ms: number; camera: Camera; focus: number; skill: Skill },
  frameOf: (one: Perch) => Camera
): { perch: Perch; at: number } | null {
  const { ms, camera, focus, skill } = player;
  const known = plan.perches.filter(
    one => !state.snapped.includes(one.bird) && ms >= one.arriveMs - FLY_MS && ms < one.leaveMs
  );
  let best: { perch: Perch; at: number } | null = null;
  for (const one of known) {
    const frame = frameOf(one);
    const pan = Math.hypot(frame.x - camera.x, frame.y - camera.y) * skill.panMs;
    const refocus = isSharp(one.depth, focus, plan.tolerance) ? 0 : skill.focusMs;
    const at = Math.max(ms + skill.aimMs + pan + refocus, one.arriveMs + 150, state.readyAt);
    const inTime = at < one.leaveMs - 100 && at < BIRDS_MS;
    if (inTime && (!best || at < best.at)) best = { perch: one, at };
  }
  return best;
}

/**
 * A player who knows where every bird is. Each time, they go for the bird they can photograph
 * soonest: panning to frame it in the clear, refocusing if it's on another layer, and waiting for
 * it to land and the shutter to wind on. They never chase a bird that's yet to fly in. Some
 * photos they take a little out of focus, and have to refocus and take again.
 */
function playRound(plan: BirdsPlan, skill: Skill, seed: number): BirdsState {
  const random = seededRandom(seed);
  let state = startBirds();
  const player = { ms: 0, camera: START_CAMERA, focus: START_FOCUS, skill };
  const frames = new Map<Perch, Camera>();
  const frameOf = (one: Perch) => {
    if (!frames.has(one)) frames.set(one, frameFor(plan, one)!);
    return frames.get(one)!;
  };
  while (player.ms < BIRDS_MS) {
    const next = soonest(plan, state, player, frameOf);
    if (!next) {
      player.ms += 200;
      continue;
    }
    player.camera = frameOf(next.perch);
    player.focus = next.perch.depth;
    player.ms = next.at;
    if (random() < skill.fumble) {
      const off = { ...player, focus: player.focus + plan.tolerance * 1.8 };
      state = takePhoto(plan, state, off).state;
      player.ms += skill.focusMs * 0.6;
    }
    if (player.ms < Math.min(BIRDS_MS, next.perch.leaveMs)) {
      state = takePhoto(plan, state, player).state;
    }
  }
  return state;
}

/** The fewest birds perched at any moment of the round but its last 2.5 seconds. */
function fewestPerched(plan: BirdsPlan): number {
  let fewest = Infinity;
  for (let ms = 0; ms < BIRDS_MS - 2500; ms += 100) {
    fewest = Math.min(fewest, plan.perches.filter(one => perchedAt(one, ms)).length);
  }
  return fewest;
}

/** The shortest time a bird spends away between one perch and its next, counting its flights. */
function shortestRest(plan: BirdsPlan): number {
  let shortest = Infinity;
  for (const one of plan.perches) {
    const later = plan.perches.filter(
      other => other !== one && other.bird === one.bird && other.arriveMs >= one.arriveMs
    );
    for (const other of later) {
      shortest = Math.min(shortest, other.arriveMs - FLY_MS - (one.leaveMs + FLY_MS));
    }
  }
  return shortest;
}

/** How close a bird comes to another in its layer that's in sight at the same time, edge to edge. */
function closestNeighbour(plan: BirdsPlan, one: Perch): number {
  const together = plan.perches.filter(other => {
    const at = Math.max(one.arriveMs, other.arriveMs);
    return other !== one && other.layer === one.layer && inSightAt(other, at) && inSightAt(one, at);
  });
  return Math.min(
    Infinity,
    ...together.map(other => Math.hypot(other.x - one.x, other.y - one.y) - one.r - other.r)
  );
}

describe('birdwatching', () => {
  it('builds the same plan from the same seed, and a different one from another', () => {
    expect(birdsPlan(42, 3)).toEqual(birdsPlan(42, 3));
    expect(birdsPlan(42, HARD_FROM_LEVEL + 2)).toEqual(birdsPlan(42, HARD_FROM_LEVEL + 2));
    expect(birdsPlan(42, 3)).not.toEqual(birdsPlan(43, 3));
  });

  it('pans near layers further than far ones, and sizes each to fill the view', () => {
    expect(parallax(DEPTHS.sky)).toBe(0.5);
    expect(parallax(DEPTHS.lens)).toBeCloseTo(1.42);
    for (let index = 1; index < LAYER_NAMES.length; index += 1) {
      expect(DEPTHS[LAYER_NAMES[index]]).toBeLessThan(DEPTHS[LAYER_NAMES[index - 1]]);
    }
    expect(layerSize(DEPTHS.sky)).toEqual({ width: 150, height: 165 });
    expect(toView(DEPTHS.sky, 60, 40, { x: 20, y: 10 })).toEqual({ x: 50, y: 35 });
    // Panning the camera to its far corner brings each layer's far corner to the view's.
    for (const name of LAYER_NAMES) {
      const { width, height } = layerSize(DEPTHS[name]);
      const corner = toView(DEPTHS[name], width, height, { x: PAN_X, y: PAN_Y });
      expect(corner.x).toBeCloseTo(VIEW_W);
      expect(corner.y).toBeCloseTo(VIEW_H);
    }
    expect(clampCamera({ x: -5, y: 500 })).toEqual({ x: 0, y: PAN_Y });
    expect(clampCamera({ x: 30, y: 20 })).toEqual({ x: 30, y: 20 });
  });

  it('blurs layers by how far they are from the focus, up to a limit', () => {
    expect(blurFor(0.55, 0.55)).toBe(0);
    expect(blurFor(0.55, 0.65)).toBeCloseTo(1);
    expect(blurFor(0.55, 0.45)).toBeCloseTo(1);
    expect(blurFor(0.08, 1)).toBe(MAX_BLUR);
    expect(blurFor(0.32, 0.55)).toBeGreaterThan(blurFor(0.45, 0.55));
    // The focus the round starts at leaves every layer with birds blurred.
    for (const name of ['back', 'mid', 'front'] as const) {
      expect(blurFor(DEPTHS[name], START_FOCUS)).toBeGreaterThan(1);
    }
  });

  it('tightens the focus tolerance as the level rises, never so far it vanishes', () => {
    expect(focusTolerance(0)).toBeCloseTo(0.12);
    for (let level = 0; level < 20; level += 1) {
      expect(focusTolerance(level + 1)).toBeLessThanOrEqual(focusTolerance(level));
    }
    expect(focusTolerance(14)).toBeCloseTo(0.05);
    expect(focusTolerance(40)).toBeCloseTo(0.05);
    // Once birds sit in more than one layer, no focus has two layers sharp at once.
    expect(DEPTHS.mid - DEPTHS.front).toBeGreaterThan(2 * focusTolerance(1));
    expect(DEPTHS.back - DEPTHS.mid).toBeGreaterThan(2 * focusTolerance(4));
    expect(isSharp(0.55, 0.65, 0.1)).toBe(true);
    expect(isSharp(0.55, 0.45, 0.1)).toBe(true);
    expect(isSharp(0.55, 0.66, 0.1)).toBe(false);
  });

  it('follows a branch from its base to its tip, thinning as it goes', () => {
    const branch = { x0: 0, y0: 0, cx: 10, cy: -10, x1: 20, y1: 0, w0: 6, w1: 2 };
    expect(branchPoint(branch, 0)).toEqual({ x: 0, y: 0, w: 6 });
    expect(branchPoint(branch, 1)).toEqual({ x: 20, y: 0, w: 2 });
    expect(branchPoint(branch, 0.5)).toEqual({ x: 10, y: -5, w: 4 });
  });

  it('ramps up birds, layers, hiding places and smaller birds as the level rises', () => {
    const birds = (level: number) => average(plansAt(level).map(plan => plan.birds));
    const hidden = (level: number) =>
      average(
        plansAt(level).flatMap(plan =>
          plan.perches.map(one => (isHidden(plan, one, centreOn(one)) ? 1 : 0))
        )
      );
    const layers = (level: number) => new Set(perchesAt(level).map(one => one.layer));
    expect(birds(0)).toBe(5);
    for (let level = 0; level < 15; level += 1) {
      expect(birds(level + 1)).toBeGreaterThanOrEqual(birds(level) - 0.2);
      for (const name of LAYER_NAMES) {
        expect(birdRadius(level + 1, DEPTHS[name])).toBeLessThanOrEqual(
          birdRadius(level, DEPTHS[name])
        );
      }
      expect(hiddenShare(level + 1)).toBeGreaterThanOrEqual(hiddenShare(level));
    }
    expect(birds(HARD_FROM_LEVEL + 8)).toBeGreaterThan(birds(0) + 5);
    expect(birdRadius(12, DEPTHS.mid)).toBeLessThan(birdRadius(0, DEPTHS.mid) * 0.7);
    for (const one of perchesAt(7)) expect(one.r).toBe(birdRadius(7, one.depth));
    expect(birdRadius(0, DEPTHS.front)).toBeGreaterThan(birdRadius(0, DEPTHS.back));
    expect(hidden(0)).toBeLessThan(0.15);
    expect(hidden(HARD_FROM_LEVEL + 3)).toBeGreaterThan(hidden(0) + 0.25);
    expect(hiddenShare(40)).toBe(0.5);
    expect([...layers(0)]).toEqual(['mid']);
    expect(layers(1)).toEqual(new Set(birdLayers(1)));
    expect(layers(3)).toEqual(new Set(['mid', 'front']));
    expect(layers(4)).toEqual(new Set(['back', 'mid', 'front']));
    expect(average(plansAt(40).map(plan => plan.layers[4].cover.length))).toBe(8);
  });

  it('has every bird there all round at first, and one landing partway at level 4', () => {
    const late = (level: number) =>
      average(plansAt(level).map(plan => plan.perches.filter(one => one.arriveMs > 0).length));
    for (const level of [0, 1, 2, 3]) {
      for (const one of perchesAt(level))
        expect(one).toMatchObject({ arriveMs: 0, leaveMs: BIRDS_MS });
    }
    expect(late(4)).toBeGreaterThan(0.8);
    for (const one of perchesAt(4)) expect(one.leaveMs).toBe(BIRDS_MS);
    expect(Math.max(...perchesAt(4).map(one => one.arriveMs))).toBeLessThanOrEqual(9000);
  });

  it('has birds come and go when hard, some coming back somewhere else', () => {
    for (const level of [HARD_FROM_LEVEL, HARD_FROM_LEVEL + 6]) {
      for (const plan of plansAt(level)) {
        expect(plan.perches.filter(one => one.leaveMs < BIRDS_MS).length).toBeGreaterThan(5);
        const stays = plan.perches.map(one => one.leaveMs - one.arriveMs);
        expect(Math.min(...stays)).toBeGreaterThanOrEqual(2400);
        expect(Math.max(...stays)).toBeLessThanOrEqual(5200);
        // A bird is never in two places at once, and rests between visits.
        expect(shortestRest(plan)).toBeGreaterThanOrEqual(0);
        // The tree never empties, but in the last moments.
        expect(fewestPerched(plan)).toBeGreaterThanOrEqual(2);
      }
      const returns = plansAt(level).map(plan => plan.perches.length - plan.birds);
      expect(average(returns)).toBeGreaterThan(1);
    }
  });

  it('always puts birds on the scene, apart, and where they can be photographed in the clear', () => {
    for (const level of LEVELS) {
      for (const plan of plansAt(level)) {
        const layers = new Map(plan.layers.map(one => [one.name, one]));
        for (const one of plan.perches) {
          const home = layers.get(one.layer)!;
          expect(one.depth).toBe(home.depth);
          expect(one.x - one.r).toBeGreaterThanOrEqual(FRAME_INSET);
          expect(one.x + one.r).toBeLessThanOrEqual(home.width - FRAME_INSET);
          expect(one.y - one.r).toBeGreaterThanOrEqual(FRAME_INSET);
          expect(one.y + one.r).toBeLessThanOrEqual(home.height - FRAME_INSET);
          const frame = frameFor(plan, one);
          expect(frame).not.toBeNull();
          expect(framing(one, frame!)).toBe('in');
          expect(isHidden(plan, one, frame!)).toBe(false);
          expect(closestNeighbour(plan, one)).toBeGreaterThan(0);
        }
      }
    }
  });

  it('knows when a bird is perched, and when it is flying in or off', () => {
    const visit = perch(0, 50, 50, { arriveMs: 2000, leaveMs: 5000 });
    expect(perchedAt(visit, 1999)).toBe(false);
    expect(inSightAt(visit, 1999)).toBe(true);
    expect(inSightAt(visit, 2000 - FLY_MS - 1)).toBe(false);
    expect(perchedAt(visit, 2000)).toBe(true);
    expect(perchedAt(visit, 4999)).toBe(true);
    expect(perchedAt(visit, 5000)).toBe(false);
    expect(inSightAt(visit, 5000 + FLY_MS - 1)).toBe(true);
    expect(inSightAt(visit, 5000 + FLY_MS)).toBe(false);
  });

  it('frames a bird wholly in view, cut off at the edge, or out of it', () => {
    const p = parallax(DEPTHS.mid);
    const one = perch(0, 100, 100);
    const centred = centreOn(one);
    expect(centred.x * p).toBeCloseTo(100 - VIEW_W / 2);
    expect(centred.y * p).toBeCloseTo(100 - VIEW_H / 2);
    expect(framing(one, centred)).toBe('in');
    // Just room for it inside the inset at the left edge, then not.
    const edge = (100 - one.r - FRAME_INSET) / p;
    expect(framing(one, { x: edge, y: centred.y })).toBe('in');
    expect(framing(one, { x: edge + 0.5, y: centred.y })).toBe('cropped');
    expect(framing(one, { x: 100 / p + 1, y: centred.y })).toBe('out');
    expect(framing(one, { x: centred.x, y: (100 - one.r / 2) / p })).toBe('cropped');
    expect(framing(one, { x: centred.x, y: (100 + 1) / p })).toBe('out');
    // Asked to centre on a bird near the scene's corner, the camera stops at its pan's end.
    expect(centreOn(perch(0, 4, 4))).toEqual({ x: 0, y: 0 });
  });

  it('hides birds behind nearer leaves, and finds a camera that sees round them', () => {
    const one = perch(0, 100, 100);
    // A clump of leaves right in front of the bird when the camera's centred on it.
    const at = toView(DEPTHS.mid, 100, 100, centreOn(one));
    const camera = centreOn(one);
    const lens = parallax(DEPTHS.lens);
    const leaves = {
      x: at.x + camera.x * lens,
      y: at.y + camera.y * lens,
      r: 12,
      kind: 'leaves' as const,
    };
    const plan = handPlan([one], [leaves]);
    expect(isHidden(plan, one, camera)).toBe(true);
    const frame = frameFor(plan, one)!;
    expect(isHidden(plan, one, frame)).toBe(false);
    expect(framing(one, frame)).toBe('in');
    // Leaves further back than the bird hide nothing.
    const behind = handPlan([one]);
    behind.layers[1].cover.push({ ...leaves, r: 500 });
    expect(isHidden(behind, one, camera)).toBe(false);
    // Leaves too big to see round leave no way to photograph it.
    expect(frameFor(handPlan([one], [{ ...leaves, r: 500 }]), one)).toBeNull();
  });

  it('photographs the sharp bird nearest the middle, once, and winds on', () => {
    const a = perch(0, 100, 100);
    const b = perch(1, 115, 100);
    const plan = handPlan([a, b]);
    const camera = centreOn(a);
    let state = startBirds();
    let result = takePhoto(plan, state, { focus: 0.55, camera, ms: 1000 });
    expect(result.outcome).toBe('caught');
    expect(result.caught).toBe(a);
    expect(result.subject).toBe(a);
    state = result.state;
    expect(state).toEqual({ snapped: [0], blurry: 0, shots: 1, readyAt: 1000 + WIND_MS });
    // Too soon: the shutter is still winding on, and nothing changes.
    result = takePhoto(plan, state, { focus: 0.55, camera, ms: 1000 + WIND_MS - 1 });
    expect(result).toEqual({ state, outcome: 'winding', caught: null, subject: null });
    // Then the other one, then neither again.
    result = takePhoto(plan, state, { focus: 0.6, camera, ms: 1000 + WIND_MS });
    expect(result.caught).toBe(b);
    state = result.state;
    expect(scoreOf(state)).toBe(2);
    result = takePhoto(plan, state, { focus: 0.55, camera, ms: 3000 });
    expect(result.outcome).toBe('again');
    expect(result.subject).toBe(a);
    expect(result.caught).toBeNull();
    expect(result.state).toMatchObject({ snapped: [0, 1], blurry: 1, shots: 3 });
  });

  it('says why a photo missed', () => {
    const one = perch(0, 100, 100);
    const camera = centreOn(one);
    const plan = handPlan([one]);
    const shoot = (focus: number, at: Camera, ms = 1000, inPlan = plan) =>
      takePhoto(inPlan, startBirds(), { focus, camera: at, ms }).outcome;
    expect(shoot(0.3, camera)).toBe('blurry');
    // Each says which bird it's about, for the picture.
    expect(takePhoto(plan, startBirds(), { focus: 0.3, camera, ms: 1000 }).subject).toBe(one);
    expect(takePhoto(plan, startBirds(), { focus: 0.55, camera, ms: 99_000 }).subject).toBeNull();
    expect(shoot(0.55, { x: camera.x + 45, y: camera.y })).toBe('cropped');
    expect(shoot(0.55, { x: 0, y: 0 }, 1000, handPlan([perch(0, 180, 180)]))).toBe('empty');
    const lens = parallax(DEPTHS.lens);
    const at = toView(DEPTHS.mid, 100, 100, camera);
    const leaves = {
      x: at.x + camera.x * lens,
      y: at.y + camera.y * lens,
      r: 12,
      kind: 'leaves' as const,
    };
    expect(shoot(0.55, camera, 1000, handPlan([one], [leaves]))).toBe('hidden');
    // A bird not landed yet, or flown off, isn't there to photograph.
    const visiting = handPlan([{ ...one, arriveMs: 2000, leaveMs: 4000 }]);
    expect(shoot(0.55, camera, 1500, visiting)).toBe('empty');
    expect(shoot(0.55, camera, 3000, visiting)).toBe('caught');
    expect(shoot(0.55, camera, 4000, visiting)).toBe('empty');
  });

  it('counts a bird that comes back only once', () => {
    const first = perch(3, 100, 100, { arriveMs: 0, leaveMs: 3000 });
    const again = perch(3, 60, 120, { arriveMs: 5000, leaveMs: 9000 });
    const plan = handPlan([first, again]);
    let state = takePhoto(plan, startBirds(), {
      focus: 0.55,
      camera: centreOn(first),
      ms: 1000,
    }).state;
    const result = takePhoto(plan, state, { focus: 0.55, camera: centreOn(again), ms: 6000 });
    expect(result.outcome).toBe('again');
    state = result.state;
    expect(scoreOf(state)).toBe(1);
    expect(state.blurry).toBe(1);
  });

  it('sets a bar a quick, sure photographer clears, and a slow, fumbling one does not later on', () => {
    const scores = (level: number, skill: Skill) =>
      plansAt(level).map((plan, index) => scoreOf(playRound(plan, skill, index)));
    // The quick one clears it every round, however the birds fall, with a bird or more to spare.
    for (let level = 0; level <= 15; level += 1) {
      expect(Math.min(...scores(level, GOOD))).toBeGreaterThan(threshold('birds', level));
    }
    // The slow one gets by while birds sit still, and falls short once the bar reaches 6.
    for (let level = 0; level < 4; level += 1) {
      expect(Math.min(...scores(level, SLOPPY))).toBeGreaterThanOrEqual(threshold('birds', level));
    }
    for (let level = 12; level <= 15; level += 1) {
      expect(average(scores(level, SLOPPY))).toBeLessThan(threshold('birds', level));
    }
    expect(threshold('birds', 0)).toBe(2);
    expect(threshold('birds', 40)).toBe(6);
    expect(formatScore('birds', 1)).toBe('1 bird');
    expect(formatScore('birds', 6)).toBe('6 birds');
  });
});
