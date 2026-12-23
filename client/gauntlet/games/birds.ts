import {
  birdsPlan,
  blurFor,
  branchPoint,
  clampCamera,
  FLY_MS,
  framing,
  inSightAt,
  isHidden,
  isSharp,
  perchedAt,
  START_CAMERA,
  START_FOCUS,
  startBirds,
  takePhoto,
  VIEW_H,
  VIEW_W,
  WIND_MS,
} from '../../../src/game/gauntlet/birds';
import type {
  BirdsPlan,
  Branch,
  Camera,
  Cover,
  Perch,
  PhotoOutcome,
  Species,
  TreeLayer,
} from '../../../src/game/gauntlet/birds';
import { formatScore, isHard } from '../../../src/game/gauntlet/minigames';
import { buzz, el, replay, sound, svg } from '../common';
import { bigText, burst, flash, floatText, shake } from '../fx';
import { everyFrame } from './context';
import type { GameContext, RunningGame } from './context';
import './birds.css';

/** Below this many pixels a layer is drawn with no blur at all, which is cheaper to paint. */
const SHARP_PX = 0.4;
/** Dragging the focus ring its own width turns the focus from nearest to furthest. */
const FOCUS_PER_RING = 1;
/** A pan let go of mid-swipe glides on, slowing by this share every frame. */
const GLIDE = 0.9;
/** A polaroid shows for this long before it drops into the film strip. */
const POLAROID_MS = 900;

interface Look {
  name: string;
  /** Body, wing and tail, breast, and beak. */
  colors: [string, string, string, string];
}

const LOOKS: Record<Species, Look> = {
  robin: { name: 'Robin', colors: ['#8a5a3c', '#6b4329', '#ff8a3d', '#3b2a1e'] },
  bluebird: { name: 'Bluebird', colors: ['#4d8dff', '#2f62d6', '#ffb26b', '#2b2440'] },
  finch: { name: 'Goldfinch', colors: ['#ffd23f', '#2b2440', '#fff3a0', '#ff9db8'] },
  kingfisher: { name: 'Kingfisher', colors: ['#19b5c9', '#0e7fa6', '#ff8a3d', '#2b2440'] },
  parrot: { name: 'Parrot', colors: ['#2ee6a6', '#1c9e6e', '#ffd23f', '#ffd23f'] },
  owl: { name: 'Owl', colors: ['#a5784f', '#7a5235', '#f3dcb2', '#ffd23f'] },
  cardinal: { name: 'Cardinal', colors: ['#ff4d5e', '#d92d43', '#ff7b88', '#ff8a3d'] },
};

/** What a photo that caught nothing says on its polaroid. */
const MISSES: Record<Exclude<PhotoOutcome, 'caught' | 'winding'>, string> = {
  blurry: 'Blurry!',
  cropped: 'Cut off!',
  hidden: 'Hidden!',
  again: 'Got that one!',
  empty: 'No bird!',
};

/** Each layer's paint: bark, bark shadow, and two leaf greens. Further back is paler and bluer. */
const PAINT: Record<'back' | 'mid' | 'front' | 'lens', [string, string, string, string]> = {
  back: ['#9c7f8f', '#7f6475', '#8fd6b2', '#74c29e'],
  mid: ['#8a5530', '#6a3d1f', '#3ccf74', '#28ad5c'],
  front: ['#6b3d22', '#4e2a15', '#22a356', '#1a8a47'],
  lens: ['#2f4a1f', '#20361a', '#1b7a40', '#14612f'],
};

const f = (value: number) => value.toFixed(2);
const toRad = (degrees: number) => (degrees * Math.PI) / 180;

// ---------------------------------------------------------------- drawing birds

/** The extras some species have: a crest, a mask, a cap, a long beak or a long tail. */
function extras(species: Species): { head: string; tail: string; beak: string } {
  const beak = '<path class="bw-beak" d="M8.6 -6.2 L12.4 -4.6 L8.6 -3 Z"/>';
  switch (species) {
    case 'cardinal': {
      return {
        head: '<path class="bw-c1" d="M1.4 -8.6 L-2.6 -13.4 L4.4 -10 Z"/><path class="bw-mask" d="M6.4 -7.4 L10 -6 L8.4 -2.4 L5.4 -3.6 Z"/>',
        tail: '',
        beak,
      };
    }
    case 'finch': {
      return {
        head: '<path class="bw-mask" d="M1.4 -9.2 Q5 -11.4 8.4 -8 Q5 -8.4 1.8 -6.8 Z"/>',
        tail: '',
        beak,
      };
    }
    case 'kingfisher': {
      return {
        head: '',
        tail: '',
        beak: '<path class="bw-beak" d="M8.4 -6.4 L15.6 -4.2 L8.4 -2.8 Z"/>',
      };
    }
    case 'parrot': {
      return {
        head: '<circle class="bw-cheek" cx="5.4" cy="-3.6" r="1.6"/>',
        tail: '<path class="bw-c2" d="M-6 3 L-14.6 11.6 L-12 13 L-4.4 5.6 Z"/>',
        beak: '<path class="bw-beak" d="M8.2 -7 Q12.6 -7.2 11.4 -2.4 Q10.4 -4.6 8.2 -3.4 Z"/>',
      };
    }
    default: {
      return { head: '', tail: '', beak };
    }
  }
}

/** An owl looks straight out: a round body, tufts, big eyes and a small hooked beak. */
const OWL_ART = `<g class="bw-body">
  <path class="bw-c2 bw-tail" d="M-3 8 L0 11.6 L3 8 Z"/>
  <ellipse class="bw-c1" cx="0" cy="1.6" rx="8.4" ry="8.6"/>
  <ellipse class="bw-c3" cx="0" cy="4" rx="5.2" ry="5.4"/>
  <path class="bw-dots" d="M-2.4 2.6 v0.1 M0 4.6 v0.1 M2.4 2.6 v0.1 M-1.4 6.4 v0.1 M1.4 6.4 v0.1"/>
  <path class="bw-c2 bw-wing" d="M-8.2 -0.6 Q-10.2 5 -6 9.2 Q-5.4 3 -8.2 -0.6 Z"/>
  <path class="bw-c2 bw-wing bw-wing-r" d="M8.2 -0.6 Q10.2 5 6 9.2 Q5.4 3 8.2 -0.6 Z"/>
  <g class="bw-head">
    <path class="bw-c1" d="M-8 -6 L-7.4 -12 L-3.6 -8.4 Q0 -9.4 3.6 -8.4 L7.4 -12 L8 -6 Q8.4 0.4 0 0.4 Q-8.4 0.4 -8 -6 Z"/>
    <circle class="bw-c3" cx="-3.4" cy="-4.8" r="3.3"/><circle class="bw-c3" cx="3.4" cy="-4.8" r="3.3"/>
    <g class="bw-eyes"><circle class="bw-eye" cx="-3.4" cy="-4.8" r="1.7"/><circle class="bw-eye" cx="3.4" cy="-4.8" r="1.7"/></g>
    <circle class="bw-glint" cx="-2.8" cy="-5.4" r="0.6"/><circle class="bw-glint" cx="4" cy="-5.4" r="0.6"/>
    <path class="bw-beak" d="M-1.3 -2.6 L1.3 -2.6 L0 0.2 Z"/>
  </g>
  <path class="bw-leg" d="M-2.4 9.6 V11.4 M2.4 9.6 V11.4"/>
</g>`;

/** A bird in a 24 × 24 box round 0,0, perched with its feet at the bottom, looking right. */
function birdArt(species: Species): string {
  if (species === 'owl') return OWL_ART;
  const extra = extras(species);
  return `<g class="bw-body">
    <g class="bw-tail"><path class="bw-c2" d="M-6 2 L-13 7.6 L-11.6 0.4 Z"/>${extra.tail}</g>
    <ellipse class="bw-c1" cx="-0.6" cy="2" rx="8.2" ry="6.6"/>
    <path class="bw-c3" d="M0.6 -1.6 Q8.4 -1 6.6 4.6 Q4.4 8.4 -0.6 8 Q3.6 4 0.6 -1.6 Z"/>
    <path class="bw-c2 bw-wing" d="M-7.4 0 Q-1.6 -3.6 3.4 0.8 Q-1 7 -7.4 0 Z"/>
    <path class="bw-leg" d="M-1.6 8.2 V11.4 M1.6 8.2 V11.4"/>
    <g class="bw-head">
      <circle class="bw-c1" cx="4.4" cy="-5" r="5.2"/>
      ${extra.head}${extra.beak}
      <circle class="bw-eye" cx="6.4" cy="-6" r="1.5"/><circle class="bw-glint" cx="6.9" cy="-6.5" r="0.5"/>
    </g>
  </g>`;
}

/** The tick a photographed bird wears. */
const TICK_ART =
  '<g class="bw-tick"><circle r="4.6"/><path d="M-2.2 0.2 L-0.6 1.8 L2.4 -1.6"/></g>';

function birdSvg(perch: Pick<Perch, 'species' | 'facing'>, className: string): SVGSVGElement {
  const look = LOOKS[perch.species];
  const drawing = svg(
    `<svg viewBox="-13 -13 26 26"><g transform="scale(${perch.facing} 1)">${birdArt(perch.species)}</g><g transform="translate(8 -8)">${TICK_ART}</g></svg>`,
    className
  );
  for (const [index, color] of look.colors.entries())
    drawing.style.setProperty(`--c${index + 1}`, color);
  return drawing;
}

// ---------------------------------------------------------------- drawing the tree

/** A branch's outline: its curve, widened either side by its thickness, with a rounded tip. */
function ribbon(branch: Branch): string {
  const left: string[] = [];
  const right: string[] = [];
  const steps = 14;
  for (let step = 0; step <= steps; step += 1) {
    const t = step / steps;
    const here = branchPoint(branch, t);
    const ahead = branchPoint(branch, Math.min(1, t + 0.01));
    const behind = branchPoint(branch, Math.max(0, t - 0.01));
    const angle = Math.atan2(ahead.y - behind.y, ahead.x - behind.x);
    const nx = -Math.sin(angle) * (here.w / 2);
    const ny = Math.cos(angle) * (here.w / 2);
    left.push(`${f(here.x + nx)} ${f(here.y + ny)}`);
    right.unshift(`${f(here.x - nx)} ${f(here.y - ny)}`);
  }
  const tip = branch.w1 / 2;
  return `M${left.join(' L')} A${f(tip)} ${f(tip)} 0 0 0 ${right.join(' L')} Z`;
}

/** A clump of leaves: overlapping round puffs, outlined as one. */
function clumpArt(cover: Cover, paint: string[]): string {
  const puffs: [number, number, number][] = [[0, 0, 0.62]];
  for (let index = 0; index < 6; index += 1) {
    const angle = toRad(index * 60 + cover.x * 7);
    puffs.push([Math.cos(angle) * 0.5, Math.sin(angle) * 0.42, 0.42 + (index % 3) * 0.06]);
  }
  const circles = (className: string, grow: number) =>
    puffs
      .map(
        ([dx, dy, size]) =>
          `<circle class="${className}" cx="${f(cover.x + dx * cover.r)}" cy="${f(cover.y + dy * cover.r)}" r="${f(size * cover.r + grow)}"/>`
      )
      .join('');
  const shine = `<circle class="bw-shine" cx="${f(cover.x - cover.r * 0.3)}" cy="${f(cover.y - cover.r * 0.35)}" r="${f(cover.r * 0.22)}"/>`;
  return `<g style="--l1:${paint[2]};--l2:${paint[3]}">${circles('bw-puff-ink', 0.9)}${circles('bw-puff', 0)}${shine}</g>`;
}

/** Big leaves right against the lens, fanned out from a stalk. */
function lensArt(cover: Cover): string {
  const leaves: string[] = [];
  const count = 7;
  for (let index = 0; index < count; index += 1) {
    const angle = cover.x * 13 + (index * 360) / count;
    const long = cover.r * (0.9 + (index % 2) * 0.2);
    const wide = long * 0.46;
    leaves.push(
      `<g transform="translate(${f(cover.x)} ${f(cover.y)}) rotate(${f(angle)})"><path class="bw-leaf" d="M0 0 Q${f(long * 0.5)} ${f(-wide)} ${f(long)} 0 Q${f(long * 0.5)} ${f(wide)} 0 0 Z"/><path class="bw-rib" d="M1 0 H${f(long * 0.85)}"/></g>`
    );
  }
  return leaves.join('');
}

/** Rolling hills, a sun and clouds behind everything. */
function skyArt(layer: TreeLayer): string {
  const { width, height } = layer;
  const hill = (base: number, bump: number, className: string) => {
    let d = `M0 ${f(height)} L0 ${f(base)}`;
    for (let x = 0; x < width; x += 30) {
      d += ` Q${f(x + 15)} ${f(base - bump * (x % 60 === 0 ? 1 : 0.55))} ${f(x + 30)} ${f(base)}`;
    }
    return `<path class="${className}" d="${d} L${f(width)} ${f(height)} Z"/>`;
  };
  const cloud = (x: number, y: number, size: number) =>
    `<g class="bw-cloud" transform="translate(${f(x)} ${f(y)}) scale(${f(size)})"><path d="M-10 4 Q-12 -2 -6 -2 Q-5 -8 1 -7 Q6 -10 8 -3 Q13 -2 11 4 Z"/></g>`;
  return [
    `<defs><linearGradient id="bw-sky" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#5cc8ff"/><stop offset="0.7" stop-color="#bdeeff"/><stop offset="1" stop-color="#fff1c9"/></linearGradient></defs>`,
    `<rect width="${f(width)}" height="${f(height)}" fill="url(#bw-sky)"/>`,
    `<g class="bw-sun"><circle cx="${f(width * 0.78)}" cy="${f(height * 0.16)}" r="11"/></g>`,
    cloud(width * 0.22, height * 0.12, 1.3),
    cloud(width * 0.55, height * 0.26, 0.9),
    cloud(width * 0.9, height * 0.36, 1.1),
    hill(height * 0.72, 16, 'bw-hill-far'),
    hill(height * 0.82, 10, 'bw-hill-near'),
  ].join('');
}

/** A layer of the tree: grass, leaf clumps behind, then the trunk and branches over them. */
function treeArt(layer: TreeLayer): string {
  if (layer.name === 'sky') return skyArt(layer);
  if (layer.name === 'lens') return layer.cover.map(cover => lensArt(cover)).join('');
  const paint = PAINT[layer.name];
  const parts: string[] = [];
  if (layer.trunk) {
    const { width, height } = layer;
    parts.push(
      `<path class="bw-grass" d="M-2 ${f(height - 9)} Q${f(width * 0.25)} ${f(height - 15)} ${f(width / 2)} ${f(height - 10)} T${f(width + 2)} ${f(height - 11)} V${f(height + 2)} H-2 Z"/>`
    );
  }
  for (const cover of layer.cover) if (cover.kind === 'leaves') parts.push(clumpArt(cover, paint));
  const wood = [layer.trunk, ...layer.branches].filter((branch): branch is Branch => !!branch);
  for (const branch of wood) {
    parts.push(
      `<path class="bw-wood" style="--b1:${paint[0]};--b2:${paint[1]}" d="${ribbon(branch)}"/>`
    );
  }
  if (layer.trunk) {
    const { x0, y0, x1, y1 } = layer.trunk;
    const bark = [0.3, 0.5, 0.7].map(t => {
      const x = x0 + (x1 - x0) * t;
      const y = y0 + (y1 - y0) * t;
      return `M${f(x - 2)} ${f(y)} q2 -6 0 -12`;
    });
    parts.push(`<path class="bw-bark" style="--b2:${paint[1]}" d="${bark.join(' ')}"/>`);
  }
  return parts.join('');
}

// ---------------------------------------------------------------- the game

interface ShownLayer {
  layer: TreeLayer;
  node: HTMLElement;
  /** The blur last set, in pixels, so it's only touched when it changes. */
  blur: number;
}

interface ShownBird {
  perch: Perch;
  node: SVGSVGElement;
  layer: ShownLayer;
  /** Whether it was in sight, and perched, last frame, to chirp as it lands. */
  seen: boolean;
  landed: boolean;
}

interface Drag {
  kind: 'pan' | 'focus';
  x: number;
  y: number;
  at: number;
}

/**
 * Birdwatching: the phone is a camera looking into a tree. Drag the view to look around, drag the
 * lens's focus ring until a bird is sharp, and press the shutter to photograph it. Each bird counts
 * once. Out-of-focus layers blur, near ones pan further than far ones, and leaves right in front of
 * the lens get in the way.
 */
export function runBirds(
  ctx: GameContext,
  plan: BirdsPlan = birdsPlan(ctx.seed, ctx.level)
): RunningGame {
  const hard = isHard(ctx.level);

  // The scene: a stack of layers, each with its art and its birds.
  const scene = el('div', 'bw-scene');
  const shownLayers: ShownLayer[] = plan.layers.map(layer => {
    const art = svg(
      `<svg viewBox="0 0 ${f(layer.width)} ${f(layer.height)}" preserveAspectRatio="none">${treeArt(layer)}</svg>`,
      'bw-art'
    );
    const node = el('div', `bw-layer bw-${layer.name}`);
    node.style.setProperty('--w', String(layer.width));
    node.style.setProperty('--h', String(layer.height));
    node.append(art);
    scene.append(node);
    return { layer, node, blur: -1 };
  });
  const birds: ShownBird[] = plan.perches.map(perch => {
    const layer = shownLayers.find(one => one.layer.name === perch.layer)!;
    const node = birdSvg(perch, 'bw-bird');
    node.style.setProperty('--x', String(perch.x - perch.r * 1.08));
    node.style.setProperty('--y', String(perch.y - perch.r * 1.08));
    node.style.setProperty('--s', String(perch.r * 2.16));
    // Each bird bobs and flicks in its own time.
    // eslint-disable-next-line sonarjs/pseudo-random -- cosmetic only
    node.style.setProperty('--idle', `${(-Math.random() * 3).toFixed(2)}s`);
    node.toggleAttribute('hidden', true);
    // Birds go in front of their own layer's art, and of any further back.
    layer.node.append(node);
    return { perch, node, layer, seen: false, landed: false };
  });

  const blink = el('div', 'bw-blink');
  const corners = el('div', 'bw-corners', el('i'), el('i'), el('i'), el('i'), el('b'));
  const focusDot = el('span', 'bw-af', 'AF');
  focusDot.hidden = hard;
  const count = el('b', 'bw-count', '0');
  const need = el('span', 'bw-need', `Need ${ctx.threshold}`);
  const flighty = el('span', 'bw-flighty', 'Flighty!');
  flighty.hidden = !hard;
  const hud = el(
    'div',
    'bw-hud',
    count,
    el('div', 'bw-sub', el('span', '', 'birds'), need, flighty)
  );
  const ready = el(
    'div',
    'bw-ready',
    el('b', '', 'Get ready…'),
    el('span', '', 'Drag to look, focus, snap!')
  );
  const verdict = el('div', 'bw-verdict');
  scene.append(blink, corners);
  const view = el('div', 'bw-view', scene, hud, focusDot, ready, verdict);

  // The camera's body: the film strip, the focus ring and the shutter.
  const strip = el('div', 'bw-strip');
  const track = el('div', 'bw-track');
  const marks: [number, string][] = [
    [0, '0.3'],
    [0.2, '0.5'],
    [0.4, '1'],
    [0.6, '3'],
    [0.8, '10'],
    [1, '∞'],
  ];
  for (const [at, label] of marks) {
    const mark = el('span', 'bw-mark', label);
    mark.style.setProperty('--at', String(at));
    track.append(mark);
  }
  for (let tick = 0; tick <= 20; tick += 1) {
    const line = el('i', tick % 4 === 0 ? 'bw-tickmark big' : 'bw-tickmark');
    line.style.setProperty('--at', String(tick / 20));
    track.append(line);
  }
  const scale = el('div', 'bw-scale', track, el('b', 'bw-needle'));
  const ribs = el('div', 'bw-ribs');
  const ring = el('div', 'bw-ring', scale, ribs, el('span', 'bw-ring-label', '◀ FOCUS ▶'));
  const shutter = el('button', 'bw-shutter', el('i'));
  shutter.type = 'button';
  shutter.setAttribute('aria-label', 'Take a photo');
  const controls = el('div', 'bw-controls', ring, shutter);
  const body = el('div', 'bw-cam', strip, controls);
  const wrap = el('div', 'bw', view, body);
  wrap.classList.toggle('hard', hard);
  ctx.stage.append(wrap);

  const timers: number[] = [];
  const later = (fn: () => void, ms: number) => {
    timers.push(setTimeout(fn, ms) as unknown as number);
  };

  /** Pixels per scene unit, and the ring's width in pixels. */
  let unit = 3.6;
  let ringWidth = 240;
  let camera: Camera = { ...START_CAMERA };
  let focus = START_FOCUS;
  let glide = { x: 0, y: 0 };
  let state = startBirds();
  let started = false;
  let done = false;
  let safe = false;
  let lastTick = START_FOCUS;
  const drags = new Map<number, Drag>();

  // ------------------------------------------------------------ focus and blur

  /** Sets each layer's blur for the focus, the ring's ribs and scale, and the focus-confirm light. */
  const drawFocus = () => {
    for (const shown of shownLayers) {
      // In quarter-pixel steps, so turning the ring only re-blurs a layer when its blur shows a change.
      const px = Math.round(blurFor(shown.layer.depth, focus) * unit * 4) / 4;
      if (px === shown.blur) continue;
      shown.blur = px;
      shown.node.style.setProperty('--blur', `${px.toFixed(2)}px`);
      shown.node.classList.toggle('sharp', px < SHARP_PX);
    }
    track.style.transform = `translateX(${(-focus * ringWidth * FOCUS_PER_RING).toFixed(1)}px)`;
    ribs.style.backgroundPositionX = `${(-focus * ringWidth * FOCUS_PER_RING).toFixed(1)}px`;
  };

  // ------------------------------------------------------------ layout

  /** Fits the scene in the viewfinder at the shape the plan expects, as big as it goes. */
  const fit = () => {
    const box = view.getBoundingClientRect();
    unit = Math.max(0.5, Math.min(box.width / VIEW_W, box.height / VIEW_H));
    scene.style.setProperty('--u', `${unit.toFixed(3)}px`);
    ringWidth = Math.max(80, ring.getBoundingClientRect().width);
    ring.style.setProperty('--ring', `${ringWidth.toFixed(1)}px`);
    for (const shown of shownLayers) shown.blur = -1;
    drawFocus();
  };

  /** The light that shows something in frame is sharp: easy levels only. */
  const confirmFocus = (ms: number) => {
    if (hard) return;
    const locked = plan.perches.some(
      perch =>
        perchedAt(perch, ms) &&
        !state.snapped.includes(perch.bird) &&
        isSharp(perch.depth, focus, plan.tolerance) &&
        framing(perch, camera) === 'in' &&
        !isHidden(plan, perch, camera)
    );
    if (locked && !focusDot.classList.contains('on')) {
      sound.tone(2200, 0.05, { type: 'square', volume: 0.06 });
      sound.tone(2200, 0.05, { type: 'square', volume: 0.06, at: sound.time + 0.08 });
    }
    focusDot.classList.toggle('on', locked);
  };

  const turnFocus = (by: number) => {
    focus = Math.min(1, Math.max(0, focus + by));
    if (Math.abs(focus - lastTick) >= 0.04) {
      lastTick = focus;
      sound.tone(1600 + focus * 900, 0.02, { type: 'square', volume: 0.05 });
      buzz(4);
    }
    drawFocus();
  };

  // ------------------------------------------------------------ panning

  const panBy = (dx: number, dy: number) => {
    camera = clampCamera({ x: camera.x - dx / unit, y: camera.y - dy / unit });
  };

  const placeLayers = () => {
    for (const { layer, node } of shownLayers) {
      const x = -camera.x * layer.parallax * unit;
      const y = -camera.y * layer.parallax * unit;
      node.style.transform = `translate3d(${x.toFixed(1)}px, ${y.toFixed(1)}px, 0)`;
    }
  };

  // ------------------------------------------------------------ birds coming and going

  const chirp = (high = 1) => {
    // eslint-disable-next-line sonarjs/pseudo-random -- cosmetic only
    const pitch = (2400 + Math.random() * 900) * high;
    sound.tone(pitch, 0.06, { type: 'sine', volume: 0.12, slide: 1.35 });
    sound.tone(pitch * 1.1, 0.07, { type: 'sine', volume: 0.1, slide: 1.4, at: sound.time + 0.09 });
  };

  /** Where a bird flying in or off is, from its perch, in scene units, and whether it's flying. */
  const flightOffset = (perch: Perch, ms: number): [number, number] | null => {
    if (ms < perch.arriveMs) {
      const k = Math.max(0, (perch.arriveMs - ms) / FLY_MS);
      return [-perch.facing * 70 * k, -48 * k * k + 6 * Math.sin(k * Math.PI)];
    }
    if (ms >= perch.leaveMs) {
      const k = Math.min(1, (ms - perch.leaveMs) / FLY_MS);
      return [perch.facing * 80 * k * k, -60 * k];
    }
    return null;
  };

  const moveBirds = (ms: number) => {
    for (const bird of birds) {
      const inSight = inSightAt(bird.perch, ms);
      if (inSight !== bird.seen) {
        bird.seen = inSight;
        bird.node.toggleAttribute('hidden', !inSight);
      }
      if (!inSight) continue;
      const offset = flightOffset(bird.perch, ms);
      bird.node.classList.toggle('flying', !!offset);
      bird.node.style.translate = offset
        ? `${(offset[0] * unit).toFixed(1)}px ${(offset[1] * unit).toFixed(1)}px`
        : '';
      const landed = perchedAt(bird.perch, ms);
      if (landed && !bird.landed && bird.perch.arriveMs > 0 && started) chirp();
      bird.landed = landed;
    }
  };

  // ------------------------------------------------------------ photos

  const detail = () => ({ blurry: state.blurry });
  const report = () => ctx.report(state.snapped.length, false, state.snapped.length, detail());

  const showScore = () => {
    const score = state.snapped.length;
    count.textContent = String(score);
    replay(count, 'bump');
    const passing = score >= ctx.threshold;
    count.classList.toggle('safe', passing);
    need.classList.toggle('safe', passing);
    if (passing && !safe) {
      safe = true;
      const box = need.getBoundingClientRect();
      floatText(box.left + box.width / 2, box.bottom + 30, 'Safe!', 'good');
      sound.chord();
    }
  };

  /** Where a bird is on screen, in viewport pixels. */
  const screenOf = (perch: Perch): [number, number] => {
    const box = scene.getBoundingClientRect();
    const p = plan.layers.find(layer => layer.name === perch.layer)!.parallax;
    return [box.left + (perch.x - camera.x * p) * unit, box.top + (perch.y - camera.y * p) * unit];
  };

  /** A polaroid of the photo pops up, then drops into the film strip if it got a bird. */
  const polaroid = (caught: Perch | null, subject: Perch | null, outcome: PhotoOutcome) => {
    const picture = el('div', `bw-pic bw-pic-${outcome}`);
    if (subject) picture.append(birdSvg(subject, 'bw-pic-bird'));
    const caption = caught
      ? `+1 ${LOOKS[caught.species].name}!`
      : MISSES[outcome as keyof typeof MISSES];
    const card = el(
      'div',
      `bw-polaroid ${caught ? 'good' : 'bad'}`,
      picture,
      el('span', '', caption)
    );
    // eslint-disable-next-line sonarjs/pseudo-random -- cosmetic only
    card.style.setProperty('--tilt', `${(Math.random() * 14 - 7).toFixed(1)}deg`);
    view.append(card);
    later(() => {
      card.classList.add('away');
      if (!caught) return;
      const thumb = el('div', 'bw-thumb', birdSvg(caught, 'bw-thumb-bird'));
      strip.append(thumb);
      replay(thumb, 'pop-in');
      strip.scrollLeft = strip.scrollWidth;
    }, POLAROID_MS);
    later(() => card.remove(), POLAROID_MS + 500);
  };

  const onCaught = (caught: Perch) => {
    // Every perch the bird has wears its tick, so it's plain it's done if it comes back.
    for (const bird of birds) if (bird.perch.bird === caught.bird) replay(bird.node, 'got');
    const [x, y] = screenOf(caught);
    burst(x, y, { count: 18, spread: 120, size: 9 });
    floatText(x, y - 30, '+1', 'good');
    const score = state.snapped.length;
    if (score % 5 === 0) bigText(`${score} BIRDS!`, 'good');
    sound.good();
    sound.streak(Math.min(6, 2 + score));
    chirp(1.2);
    buzz([20, 30, 40]);
    ctx.event('snap', score);
    showScore();
  };

  const onMissed = () => {
    sound.tone(330, 0.12, { type: 'triangle', volume: 0.18, slide: 0.7 });
    replay(view, 'bw-nope');
    buzz([30, 40, 30]);
  };

  const shoot = (ms: number) => {
    const result = takePhoto(plan, state, { focus, camera, ms });
    if (result.outcome === 'winding') {
      replay(shutter, 'jolt');
      sound.tone(140, 0.06, { type: 'square', volume: 0.1 });
      buzz(15);
      return;
    }
    state = result.state;
    replay(blink, 'snap');
    replay(shutter, 'press');
    flash('#ffffff', 0.55);
    sound.noiseHit(0.05, { filter: 'highpass', freq: 3500, volume: 0.45 });
    sound.tone(1900, 0.03, { type: 'square', volume: 0.12 });
    sound.tone(200, (WIND_MS - 80) / 1000, {
      type: 'sawtooth',
      volume: 0.05,
      slide: 1.8,
      cutoff: 1400,
      at: sound.time + 0.06,
    });
    buzz(12);
    shutter.style.setProperty('--wind', '0');
    if (result.caught) onCaught(result.caught);
    else onMissed();
    polaroid(result.caught, result.subject, result.outcome);
    report();
  };

  // ------------------------------------------------------------ input

  const onDown = (event: PointerEvent) => {
    event.preventDefault();
    if (done) return;
    const target = event.target as Element;
    if (target.closest('.bw-shutter')) {
      const ms = ctx.now() - ctx.startsAt;
      if (ms >= 0 && ctx.now() < ctx.endsAt) shoot(ms);
      return;
    }
    const kind = target.closest('.bw-cam') ? 'focus' : 'pan';
    // One finger at a time on each: a second would move it twice as fast.
    if ([...drags.values()].some(drag => drag.kind === kind)) return;
    drags.set(event.pointerId, { kind, x: event.clientX, y: event.clientY, at: performance.now() });
    if (kind === 'pan') glide = { x: 0, y: 0 };
    else ring.classList.add('held');
  };

  const onMove = (event: PointerEvent) => {
    const drag = drags.get(event.pointerId);
    if (!drag || done) return;
    const dx = event.clientX - drag.x;
    const dy = event.clientY - drag.y;
    const at = performance.now();
    const ms = ctx.now() - ctx.startsAt;
    if (drag.kind === 'focus') {
      // The ring's surface follows the finger, so the scale slides past the needle the same way.
      if (ms >= 0) turnFocus(-dx / (ringWidth * FOCUS_PER_RING));
    } else if (ms >= 0) {
      panBy(dx, dy);
      const dt = Math.max(1, at - drag.at);
      glide = { x: (dx / dt) * 16, y: (dy / dt) * 16 };
    }
    drags.set(event.pointerId, { ...drag, x: event.clientX, y: event.clientY, at });
  };

  const onUp = (event: PointerEvent) => {
    const drag = drags.get(event.pointerId);
    drags.delete(event.pointerId);
    if (drag?.kind === 'focus') ring.classList.remove('held');
    // A swipe that stopped before letting go doesn't glide.
    if (drag?.kind === 'pan' && performance.now() - drag.at > 80) glide = { x: 0, y: 0 };
  };

  // ------------------------------------------------------------ over time

  const begin = () => {
    started = true;
    ready.hidden = true;
    wrap.classList.add('live');
    sound.go();
    buzz(20);
  };

  const windTick = (ms: number) => {
    const left = state.readyAt - ms;
    const wound = left <= 0 ? 1 : 1 - left / WIND_MS;
    shutter.style.setProperty('--wind', wound.toFixed(3));
    shutter.classList.toggle('wound', wound >= 1);
  };

  const glideTick = () => {
    const panning = [...drags.values()].some(drag => drag.kind === 'pan');
    if (panning || (Math.abs(glide.x) < 0.2 && Math.abs(glide.y) < 0.2)) return;
    panBy(glide.x, glide.y);
    glide = { x: glide.x * GLIDE, y: glide.y * GLIDE };
  };

  const finish = () => {
    done = true;
    drags.clear();
    const score = state.snapped.length;
    ctx.report(score, true, score, detail());
    count.textContent = String(score);
    wrap.classList.remove('live');
    const good = score >= ctx.threshold;
    verdict.textContent = `${formatScore('birds', score)}${good ? '!' : ': not enough!'}`;
    verdict.className = `bw-verdict ${good ? 'good' : 'bad'}`;
    replay(verdict, 'slam');
    wrap.classList.add(good ? 'won' : 'lost');
    const box = view.getBoundingClientRect();
    if (good) {
      sound.good();
      sound.streak(5);
      burst(box.left + box.width / 2, box.top + box.height * 0.45, { count: 30, spread: 220 });
    } else {
      sound.bad();
      shake('small');
      buzz(80);
    }
  };

  const stop = everyFrame(() => {
    const time = ctx.now();
    const ms = time - ctx.startsAt;
    if (!started && ms >= 0) begin();
    if (started && !done) {
      glideTick();
      windTick(ms);
      confirmFocus(ms);
      if (time >= ctx.endsAt) finish();
    }
    placeLayers();
    moveBirds(Math.min(ms, ctx.endsAt - ctx.startsAt));
  });

  fit();
  // Fonts can land after the first layout and change the camera body's height.
  later(fit, 400);
  placeLayers();
  addEventListener('resize', fit);
  wrap.addEventListener('pointerdown', onDown);
  addEventListener('pointermove', onMove);
  addEventListener('pointerup', onUp);
  addEventListener('pointercancel', onUp);
  ctx.report(0, false, 0);

  return {
    destroy() {
      stop();
      removeEventListener('resize', fit);
      wrap.removeEventListener('pointerdown', onDown);
      removeEventListener('pointermove', onMove);
      removeEventListener('pointerup', onUp);
      removeEventListener('pointercancel', onUp);
      for (const timer of timers) clearTimeout(timer);
    },
  };
}
