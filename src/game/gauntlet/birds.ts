/**
 * Birdwatching: the phone is a camera pointed at a big tree, bigger than the screen. Drag to look
 * around it, turn the focus ring until a bird is sharp, and press the shutter. Each bird counts once,
 * when it's photographed perched, wholly in the frame, not hidden behind leaves, and in focus: one
 * bird a photo. Like
 * minigames.ts, this must stay free of Node and DOM APIs: the server and the big screen may import
 * it too.
 *
 * The scene is a stack of flat layers at different depths, from the sky (1, far) to leaves right in
 * front of the lens (near 0). Each layer pans by a different amount (parallax), and blurs by how far
 * its depth is from the focus. Positions are in scene units: the view is VIEW_W × VIEW_H of them,
 * and each layer's own coordinates start at its top left.
 */
import { BIRDS_MS, HARD_FROM_LEVEL, isHard, seededRandom } from './minigames';

/** The view's size in scene units. Phones scale it to fit, keeping this shape. */
export const VIEW_W = 100;
export const VIEW_H = 130;
/** How far the camera pans, from its top left at 0,0, in scene units of a layer at parallax 1. */
export const PAN_X = 100;
export const PAN_Y = 70;
/** A bird must sit this far inside the edge of the view to count as in the frame. */
export const FRAME_INSET = 2;
/** Where the camera points and focuses when the round starts: on the far hills, so it needs work. */
export const START_CAMERA: Camera = { x: 50, y: 30 };
export const START_FOCUS = 0.95;
/** The shutter winds on for this long after each photo, so mashing it doesn't pay. */
export const WIND_MS = 450;
/** A bird takes this long to fly in to its perch, or off it. */
export const FLY_MS = 700;
/** The most a layer blurs, in scene units: phones turn it into pixels. */
export const MAX_BLUR = 2.6;
/** How much a layer blurs per unit of depth out of focus, in the same units as MAX_BLUR. */
const BLUR_PER_DEPTH = 10;
/**
 * A clump of leaves hides what's behind it within this share of its radius. Its edge is gappy, and
 * blurred it's see-through, so only its thick middle counts.
 */
const HIDE_SHARE = 0.6;

export type LayerName = 'sky' | 'back' | 'mid' | 'front' | 'lens';
/** Far to near: the sky and hills, a tree further back, the big tree, its front branches, leaves. */
export const LAYER_NAMES: readonly LayerName[] = ['sky', 'back', 'mid', 'front', 'lens'];
export const DEPTHS: Record<LayerName, number> = {
  sky: 1,
  back: 0.78,
  mid: 0.55,
  front: 0.32,
  lens: 0.08,
};

export const SPECIES = [
  'robin',
  'bluebird',
  'finch',
  'kingfisher',
  'parrot',
  'owl',
  'cardinal',
] as const;
export type Species = (typeof SPECIES)[number];

export interface Camera {
  x: number;
  y: number;
}

/** A curved, tapering branch: a quadratic curve from 0 to 1 through control point c. */
export interface Branch {
  x0: number;
  y0: number;
  cx: number;
  cy: number;
  x1: number;
  y1: number;
  /** Its thickness at each end. */
  w0: number;
  w1: number;
}

/** Something round that hides birds further back: a clump of leaves, or part of a trunk. */
export interface Cover {
  x: number;
  y: number;
  r: number;
  kind: 'leaves' | 'trunk';
}

export interface TreeLayer {
  name: LayerName;
  depth: number;
  parallax: number;
  width: number;
  height: number;
  trunk: Branch | null;
  branches: Branch[];
  cover: Cover[];
}

/** A bird on a perch for a while. A bird that comes back elsewhere has another perch. */
export interface Perch {
  /** Which bird: it only counts once, however many perches it has. */
  bird: number;
  species: Species;
  layer: LayerName;
  depth: number;
  /** Its middle, in its layer's coordinates, and the radius it fits in. */
  x: number;
  y: number;
  r: number;
  /** 1 looks right, -1 left. */
  facing: 1 | -1;
  /** It lands at arriveMs, flying in over the FLY_MS before, and leaves at leaveMs. */
  arriveMs: number;
  leaveMs: number;
}

export interface BirdsPlan {
  /** Far to near, as LAYER_NAMES. */
  layers: TreeLayer[];
  perches: Perch[];
  /** How many different birds there are. */
  birds: number;
  /** How far from a bird's depth the focus can be for it to come out sharp. */
  tolerance: number;
}

const round1 = (value: number) => Math.round(value * 10) / 10;
const round2 = (value: number) => Math.round(value * 100) / 100;
const clamp = (value: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, value));
const between = (random: () => number, lo: number, hi: number) => lo + random() * (hi - lo);
const pick = <T>(random: () => number, items: readonly T[]): T =>
  items[Math.floor(random() * items.length)];

// ---------------------------------------------------------------- depth, parallax and focus

/** How far a layer moves as the camera pans one unit: far layers drift, near ones sweep past. */
export function parallax(depth: number): number {
  return round2(1.5 - depth);
}

/** A layer's size: big enough to fill the view wherever the camera pans. */
export function layerSize(depth: number): { width: number; height: number } {
  const p = parallax(depth);
  return { width: VIEW_W + PAN_X * p, height: VIEW_H + PAN_Y * p };
}

/** Where a point in a layer at this depth shows in the view, with the camera here. */
export function toView(depth: number, x: number, y: number, camera: Camera): Camera {
  const p = parallax(depth);
  return { x: x - camera.x * p, y: y - camera.y * p };
}

/** Keeps the camera within its pan. */
export function clampCamera(camera: Camera): Camera {
  return { x: clamp(camera.x, 0, PAN_X), y: clamp(camera.y, 0, PAN_Y) };
}

/** How blurred a layer at this depth is with the focus here, from 0 (sharp) to MAX_BLUR. */
export function blurFor(depth: number, focus: number): number {
  return round2(Math.min(MAX_BLUR, BLUR_PER_DEPTH * Math.abs(depth - focus)));
}

/** How close the focus must be to a bird's depth: generous at first, fussy later. */
export function focusTolerance(level: number): number {
  return round2(Math.max(0.05, 0.12 - 0.0052 * level));
}

/** True when a bird at this depth comes out sharp with the focus here. */
export function isSharp(depth: number, focus: number, tolerance: number): boolean {
  // A hair over, so a focus exactly on the edge counts, whatever the floating point says.
  return Math.abs(depth - focus) <= tolerance + 1e-9;
}

// ---------------------------------------------------------------- the tree

/** A point on a branch, from its base (0) to its tip (1), and its thickness there. */
export function branchPoint(branch: Branch, t: number): { x: number; y: number; w: number } {
  const u = 1 - t;
  return {
    x: u * u * branch.x0 + 2 * u * t * branch.cx + t * t * branch.x1,
    y: u * u * branch.y0 + 2 * u * t * branch.cy + t * t * branch.y1,
    w: branch.w0 + (branch.w1 - branch.w0) * t,
  };
}

/** A branch from one point to another, arching up by `bend` in the middle. */
function curve(
  from: [number, number],
  to: [number, number],
  bend: number,
  widths: [number, number]
): Branch {
  return {
    x0: round1(from[0]),
    y0: round1(from[1]),
    cx: round1((from[0] + to[0]) / 2),
    cy: round1((from[1] + to[1]) / 2 - bend),
    x1: round1(to[0]),
    y1: round1(to[1]),
    w0: widths[0],
    w1: widths[1],
  };
}

const clump = (x: number, y: number, r: number): Cover => ({
  x: round1(x),
  y: round1(y),
  r: round1(r),
  kind: 'leaves',
});

/** Circles up a trunk, so it hides what's behind it too. */
function trunkCover(trunk: Branch): Cover[] {
  const cover: Cover[] = [];
  for (let step = 0; step <= 20; step += 1) {
    const point = branchPoint(trunk, step / 20);
    cover.push({ x: round1(point.x), y: round1(point.y), r: round1(point.w / 2), kind: 'trunk' });
  }
  return cover;
}

interface TreeShape {
  /** Where the trunk stands, across its layer. */
  at: number;
  branches: number;
  /** How far branches reach out from the trunk, least and most. */
  reach: [number, number];
  /** The trunk's thickness at the ground and the top. */
  trunk: [number, number];
}

type TreeParts = Pick<TreeLayer, 'trunk' | 'branches' | 'cover'>;

/**
 * A tree: a trunk up from the ground, with branches off each side in turn, reaching up a little, and
 * a leafy clump on each tip and the top.
 */
function tree(
  random: () => number,
  size: { width: number; height: number },
  shape: TreeShape
): TreeParts {
  const { width, height } = size;
  const base = shape.at + between(random, -8, 8);
  const top = base + between(random, -10, 10);
  const trunk = curve([base, height + 4], [top, height * 0.1], 0, shape.trunk);
  trunk.cx = round1(base + between(random, -12, 12));
  const branches: Branch[] = [];
  const cover: Cover[] = [];
  let side = random() < 0.5 ? -1 : 1;
  for (let index = 0; index < shape.branches; index += 1) {
    const t = 0.25 + (0.6 * (index + between(random, 0.1, 0.9))) / shape.branches;
    const from = branchPoint(trunk, t);
    const reach = between(random, ...shape.reach);
    const x = clamp(from.x + side * reach, 12, width - 12);
    const y = from.y - between(random, 4, 22);
    const widths: [number, number] = [round1(shape.trunk[1] * 0.75), 2];
    branches.push(curve([from.x, from.y], [x, y], between(random, 4, 12), widths));
    cover.push(clump(x + side * 3, y - 4, between(random, 10, 15)));
    side = -side;
  }
  cover.push(clump(top, height * 0.1, between(random, 16, 20)), ...trunkCover(trunk));
  return { trunk, branches, cover };
}

/** Branches reaching in from each side in turn, with no trunk: the near side of the big tree. */
function frontBranches(random: () => number, size: { width: number; height: number }): TreeParts {
  const { width, height } = size;
  const branches: Branch[] = [];
  const cover: Cover[] = [];
  let side = random() < 0.5 ? -1 : 1;
  const count = 3;
  for (let index = 0; index < count; index += 1) {
    const y0 = height * (0.2 + (0.62 * (index + between(random, 0.1, 0.9))) / count);
    const x0 = side < 0 ? -6 : width + 6;
    const x1 = x0 - side * between(random, 70, 100);
    const y1 = y0 - between(random, -6, 18);
    branches.push(curve([x0, y0], [x1, y1], between(random, 6, 14), [8, 2.4]));
    cover.push(clump(x1 - side * 4, y1 - 3, between(random, 11, 15)));
    side = -side;
  }
  return { trunk: null, branches, cover };
}

/** Big leaves right in front of the lens. More of them as the level rises. */
function lensLeaves(
  random: () => number,
  size: { width: number; height: number },
  level: number
): Cover[] {
  const count = Math.min(8, 2 + Math.floor((level * 2) / 5));
  return Array.from({ length: count }, () =>
    clump(
      between(random, 0, size.width),
      between(random, 0, size.height * 0.85),
      between(random, 14, 22)
    )
  );
}

/** What's drawn in a layer: the tree behind, the big tree, its front branches, or lens leaves. */
function layerParts(
  random: () => number,
  name: LayerName,
  size: { width: number; height: number },
  level: number
): TreeParts {
  switch (name) {
    case 'back': {
      const at = size.width * (random() < 0.5 ? 0.3 : 0.7);
      return tree(random, size, { at, branches: 4, reach: [28, 44], trunk: [8, 3.5] });
    }
    case 'mid': {
      const at = size.width / 2;
      return tree(random, size, { at, branches: 6, reach: [45, 72], trunk: [20, 8] });
    }
    case 'front': {
      return frontBranches(random, size);
    }
    case 'lens': {
      return { trunk: null, branches: [], cover: lensLeaves(random, size, level) };
    }
    case 'sky': {
      return { trunk: null, branches: [], cover: [] };
    }
  }
}

function treeLayers(random: () => number, level: number): TreeLayer[] {
  return LAYER_NAMES.map(name => {
    const depth = DEPTHS[name];
    const size = layerSize(depth);
    const parts = layerParts(random, name, size, level);
    return { name, depth, parallax: parallax(depth), ...size, ...parts };
  });
}

// ---------------------------------------------------------------- seeing a bird

/** Whether a bird is on its perch `ms` into the round: not still flying in, and not yet gone. */
export function perchedAt(perch: Perch, ms: number): boolean {
  return ms >= perch.arriveMs && ms < perch.leaveMs;
}

/** Whether a bird is anywhere in sight `ms` into the round: perched, or flying in or off. */
export function inSightAt(perch: Perch, ms: number): boolean {
  return ms >= perch.arriveMs - FLY_MS && ms < perch.leaveMs + FLY_MS;
}

/**
 * Where a bird is in the view's frame: wholly 'in' it (FRAME_INSET inside its edge), 'cropped' when
 * its middle is in view but part of it is cut off, or 'out'.
 */
export function framing(perch: Perch, camera: Camera): 'in' | 'cropped' | 'out' {
  const { x, y } = toView(perch.depth, perch.x, perch.y, camera);
  const reach = perch.r + FRAME_INSET;
  if (x >= reach && x <= VIEW_W - reach && y >= reach && y <= VIEW_H - reach) return 'in';
  if (x >= 0 && x <= VIEW_W && y >= 0 && y <= VIEW_H) return 'cropped';
  return 'out';
}

/** True when leaves or a trunk nearer the camera hide the bird's middle, with the camera here. */
export function isHidden(plan: BirdsPlan, perch: Perch, camera: Camera): boolean {
  const bird = toView(perch.depth, perch.x, perch.y, camera);
  return plan.layers.some(
    layer =>
      layer.depth < perch.depth &&
      layer.cover.some(cover => {
        const at = toView(layer.depth, cover.x, cover.y, camera);
        return Math.hypot(at.x - bird.x, at.y - bird.y) < cover.r * HIDE_SHARE;
      })
  );
}

/** The camera that puts a bird in the middle of the view, as near as its pan allows. */
export function centreOn(perch: Perch): Camera {
  const p = parallax(perch.depth);
  return clampCamera({ x: (perch.x - VIEW_W / 2) / p, y: (perch.y - VIEW_H / 2) / p });
}

/** Steps away from a camera, nearest first, to search for one that frames a bird in the clear. */
const NUDGES = (() => {
  const steps: Camera[] = [];
  for (let x = -PAN_X; x <= PAN_X; x += 2.5) {
    for (let y = -PAN_Y; y <= PAN_Y; y += 2.5) steps.push({ x, y });
  }
  return steps.sort((a, b) => Math.hypot(a.x, a.y) - Math.hypot(b.x, b.y));
})();

/**
 * The camera nearest the one centred on a bird that has it wholly in frame and not hidden, or null
 * when there's none. The plan only places birds that have one.
 */
export function frameFor(plan: BirdsPlan, perch: Perch): Camera | null {
  const centre = centreOn(perch);
  for (const nudge of NUDGES) {
    const camera = { x: centre.x + nudge.x, y: centre.y + nudge.y };
    const inPan = camera.x >= 0 && camera.x <= PAN_X && camera.y >= 0 && camera.y <= PAN_Y;
    if (inPan && framing(perch, camera) === 'in' && !isHidden(plan, perch, camera)) return camera;
  }
  return null;
}

// ---------------------------------------------------------------- birds

/** How big a bird is: big at first, smaller as the level rises, and smaller further back. */
export function birdRadius(level: number, depth: number): number {
  return round1(Math.max(5.5, 9 - 0.25 * level) * (1.25 - 0.45 * depth));
}

/** The layers birds perch in: only the big tree at first, then its front, then the tree behind. */
export function birdLayers(level: number): LayerName[] {
  if (level < 1) return ['mid'];
  if (level < 4) return ['mid', 'front'];
  return ['back', 'mid', 'front'];
}

/** The share of birds placed where leaves or the trunk hide them until the camera moves. */
export function hiddenShare(level: number): number {
  return round2(Math.min(0.5, 0.06 * level));
}

/** Two perches overlap in time if both birds could be in sight at once. */
const overlapsInTime = (a: Perch, b: Perch) =>
  a.arriveMs - FLY_MS < b.leaveMs + FLY_MS && b.arriveMs - FLY_MS < a.leaveMs + FLY_MS;

/**
 * Finds a spot on a branch in the bird's layer, clear of the birds there at the same time, that can
 * be photographed in the clear. Tries for one that's hidden when centred on, if asked. Null if none
 * fits.
 */
function placeBird(
  random: () => number,
  plan: BirdsPlan,
  bird: Omit<Perch, 'x' | 'y' | 'r'>,
  level: number,
  hidden: boolean
): Perch | null {
  const layer = plan.layers.find(one => one.name === bird.layer)!;
  const r = birdRadius(level, layer.depth);
  for (let attempt = 0; attempt < 80; attempt += 1) {
    const branch = pick(random, layer.branches);
    const on = branchPoint(branch, between(random, 0.3, 0.88));
    const perch: Perch = { ...bird, x: round1(on.x), y: round1(on.y - on.w / 2 - r * 0.85), r };
    const fits =
      perch.x >= r + FRAME_INSET &&
      perch.x <= layer.width - r - FRAME_INSET &&
      perch.y >= r + FRAME_INSET &&
      perch.y <= layer.height - r - FRAME_INSET;
    const crowded = plan.perches.some(
      other =>
        other.layer === perch.layer &&
        overlapsInTime(other, perch) &&
        Math.hypot(other.x - perch.x, other.y - perch.y) < (other.r + perch.r) * 1.15
    );
    // Half the tries hold out for a hidden spot, when one is asked for.
    const shown = hidden && attempt < 40 && !isHidden(plan, perch, centreOn(perch));
    if (fits && !crowded && !shown && frameFor(plan, perch)) return perch;
  }
  return null;
}

/** When each bird lands: all there from the start, but from level 4 a few land partway. */
function steadyTimes(random: () => number, level: number, count: number): number[] {
  const late = level < 4 ? 0 : Math.min(3, level - 3);
  return Array.from({ length: count }, (_, index) =>
    index < count - late ? 0 : Math.round(between(random, 2500, 9000))
  );
}

type Visit = Pick<Perch, 'bird' | 'arriveMs' | 'leaveMs'>;

/**
 * The hard variant's comings and goings: birds land, stay a few seconds and fly off, and may land
 * again somewhere else later, birds that have landed least first. There are always a few in the tree.
 */
function comingsAndGoings(random: () => number, level: number, birds: number): Visit[] {
  const over = level - HARD_FROM_LEVEL;
  const perched = over < 4 ? 4 : 3;
  const stay: [number, number] = [
    Math.max(2400, 3600 - 120 * over),
    Math.max(3400, 5200 - 180 * over),
  ];
  const planned: Visit[] = [];
  const landings = Array.from({ length: birds }, () => 0);
  for (let t = 0; t < BIRDS_MS - 1500; t += Math.round(between(random, 100, 250))) {
    // A bird that flew off needs a moment before it comes back.
    const away = (bird: number) =>
      planned.every(one => one.bird !== bird || one.leaveMs + FLY_MS + 400 <= t);
    // Birds set off in time to land just before others leave, so the tree never empties.
    const landsAt = t === 0 ? 0 : t + FLY_MS;
    while (planned.filter(one => one.leaveMs > landsAt + 200).length < perched) {
      const free = landings.map((_, bird) => bird).filter(bird => away(bird));
      if (free.length === 0) break;
      const fewest = Math.min(...free.map(bird => landings[bird]));
      const bird = pick(
        random,
        free.filter(one => landings[one] === fewest)
      );
      landings[bird] += 1;
      planned.push({
        bird,
        arriveMs: landsAt,
        leaveMs: Math.round(landsAt + between(random, ...stay)),
      });
    }
  }
  return planned;
}

/**
 * The round's tree and birds. Level 0 has five big birds in the big tree, there all round, with
 * plenty of focus to spare. Each level adds birds and spreads them over more layers (the tree's
 * front from 1, the tree behind from 3), makes them smaller and the focus fussier, hides more of
 * them behind leaves, and from 3 has a few land partway. From HARD_FROM_LEVEL they come and go.
 */
export function birdsPlan(seed: number, level: number): BirdsPlan {
  const random = seededRandom(seed);
  const hard = isHard(level);
  const plan: BirdsPlan = {
    layers: treeLayers(random, level),
    perches: [],
    birds: 0,
    tolerance: focusTolerance(level),
  };
  const layers = birdLayers(level);
  const firstLayer = Math.floor(random() * layers.length);
  const birds = hard
    ? Math.min(14, 9 + Math.floor((level - HARD_FROM_LEVEL) / 2))
    : Math.min(9, 5 + level);
  const species = Array.from({ length: birds }, () => pick(random, SPECIES));
  const times: Visit[] = hard
    ? comingsAndGoings(random, level, birds)
    : steadyTimes(random, level, birds).map((arriveMs, bird) => ({
        bird,
        arriveMs,
        leaveMs: BIRDS_MS,
      }));
  const share = hiddenShare(level);
  for (const [index, time] of times.entries()) {
    const layer = layers[(firstLayer + index) % layers.length];
    const bird = {
      ...time,
      species: species[time.bird],
      layer,
      depth: DEPTHS[layer],
      facing: random() < 0.5 ? (-1 as const) : (1 as const),
    };
    const perch = placeBird(random, plan, bird, level, random() < share);
    if (perch) plan.perches.push(perch);
  }
  plan.birds = new Set(plan.perches.map(perch => perch.bird)).size;
  return plan;
}

// ---------------------------------------------------------------- taking photos

export interface BirdsState {
  /** The birds photographed sharp so far, in order. How many is the score. */
  snapped: number[];
  /** Photos that caught no new bird. */
  blurry: number;
  shots: number;
  /** The shutter is winding on until then. */
  readyAt: number;
}

/**
 * What a photo got: a new bird ('caught'), or else why not, the most useful reason first: a bird in
 * frame but out of focus, one cut off by the frame's edge, one behind leaves, only birds already
 * photographed, or no bird at all. 'winding' took no photo: the shutter wasn't ready.
 */
export type PhotoOutcome =
  | 'caught'
  | 'blurry'
  | 'cropped'
  | 'hidden'
  | 'again'
  | 'empty'
  | 'winding';

export interface Photo {
  focus: number;
  camera: Camera;
  /** When, from the start of the round. */
  ms: number;
}

export function startBirds(): BirdsState {
  return { snapped: [], blurry: 0, shots: 0, readyAt: 0 };
}

export const scoreOf = (state: BirdsState): number => state.snapped.length;

/**
 * Why a photo that caught nothing new failed, from what was in front of the camera, and the bird
 * it was about, if any.
 */
function missReason(
  plan: BirdsPlan,
  state: BirdsState,
  photo: Photo
): { outcome: PhotoOutcome; subject: Perch | null } {
  const perched = plan.perches.filter(perch => perchedAt(perch, photo.ms));
  const inFrame = perched.filter(perch => framing(perch, photo.camera) === 'in');
  const clear = inFrame.filter(perch => !isHidden(plan, perch, photo.camera));
  const reasons: [PhotoOutcome, Perch | undefined][] = [
    ['blurry', clear.find(perch => !state.snapped.includes(perch.bird))],
    ['cropped', perched.find(perch => framing(perch, photo.camera) === 'cropped')],
    ['hidden', inFrame.find(perch => !clear.includes(perch))],
    ['again', clear[0]],
  ];
  for (const [outcome, subject] of reasons) if (subject) return { outcome, subject };
  return { outcome: 'empty', subject: null };
}

/** How far a bird's middle is from the middle of the view, with the camera here. */
function offCentre(perch: Perch, camera: Camera): number {
  const { x, y } = toView(perch.depth, perch.x, perch.y, camera);
  return Math.hypot(x - VIEW_W / 2, y - VIEW_H / 2);
}

/**
 * Takes a photo, and says what it got: `caught` is the new bird it got, if any, and `subject` is
 * the bird in the picture, caught or why not. It catches one bird not already photographed: of those perched, wholly in frame,
 * in the clear and sharp, the one nearest the middle. One bird a photo means three in a row in
 * view still take three presses of the shutter, winding on between each.
 */
export function takePhoto(
  plan: BirdsPlan,
  state: BirdsState,
  photo: Photo
): { state: BirdsState; outcome: PhotoOutcome; caught: Perch | null; subject: Perch | null } {
  if (photo.ms < state.readyAt) return { state, outcome: 'winding', caught: null, subject: null };
  const sharp = plan.perches.filter(
    perch =>
      !state.snapped.includes(perch.bird) &&
      perchedAt(perch, photo.ms) &&
      isSharp(perch.depth, photo.focus, plan.tolerance) &&
      framing(perch, photo.camera) === 'in' &&
      !isHidden(plan, perch, photo.camera)
  );
  let caught: Perch | null = null;
  for (const one of sharp) {
    if (!caught || offCentre(one, photo.camera) < offCentre(caught, photo.camera)) caught = one;
  }
  return {
    state: {
      snapped: caught ? [...state.snapped, caught.bird] : state.snapped,
      blurry: state.blurry + (caught ? 0 : 1),
      shots: state.shots + 1,
      readyAt: photo.ms + WIND_MS,
    },
    ...(caught ? { outcome: 'caught', subject: caught } : missReason(plan, state, photo)),
    caught,
  };
}
