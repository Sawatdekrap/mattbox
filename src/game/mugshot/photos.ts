// The memories: photos of a suspect with something in the way. The rules pick scenes that together
// show what tells the lineup apart; client/mugshot/photo.ts draws them, hiding exactly what this says.
import type { Part } from './faces';
import { shuffle } from './faces';
import { randomInt } from '../random';

/** What part of the face is covered: from below, above, one side, both sides, or in strips. */
export type Cover = 'bottom' | 'top' | 'side' | 'sides' | 'strips';

export const SCENES = {
  hedge: 'bottom',
  menu: 'bottom',
  bus: 'bottom',
  rain: 'top',
  party: 'top',
  thumb: 'top',
  tree: 'side',
  corner: 'side',
  passerby: 'side',
  lift: 'sides',
  curtains: 'sides',
  blinds: 'strips',
} as const satisfies Record<string, Cover>;

export type Scene = keyof typeof SCENES;
const SCENE_IDS = Object.keys(SCENES) as Scene[];

export interface Photo {
  scene: Scene;
  /** Covers the other side. Only for scenes that cover a side. */
  flip: boolean;
  level: number;
}

/**
 * Where each cover's edge is at levels 1, 2 and 3 up, in the units faces are drawn in (200 wide,
 * eyes at y 112, chin at about 190). Strips are the share covered.
 */
export const COVER_EDGES = {
  bottom: [176, 149, 123],
  top: [46, 80, 123],
  side: [132, 100, 84],
  sides: [
    [48, 152],
    [64, 136],
    [78, 122],
  ],
  strips: [0.3, 0.45, 0.6],
} as const;
/** Strips repeat this often, starting from the top of the drawing. */
export const STRIP_HEIGHT = 34;
export const STRIPS_TOP = -90;

/** The index into COVER_EDGES: levels past 3 hide no more, as their lineups are hard enough. */
export const coverStep = (level: number): 0 | 1 | 2 =>
  (Math.min(3, Math.max(1, level)) - 1) as 0 | 1 | 2;

/** Whether a photo covers a point on the face. */
export function isCovered(photo: Photo, pointX: number, y: number): boolean {
  const step = coverStep(photo.level);
  const x = photo.flip ? 200 - pointX : pointX;
  switch (SCENES[photo.scene]) {
    case 'bottom':
      return y > COVER_EDGES.bottom[step];
    case 'top':
      return y < COVER_EDGES.top[step];
    case 'side':
      return x > COVER_EDGES.side[step];
    case 'sides':
      return x < COVER_EDGES.sides[step][0] || x > COVER_EDGES.sides[step][1];
    case 'strips':
      return (y - STRIPS_TOP) % STRIP_HEIGHT < STRIP_HEIGHT * COVER_EDGES.strips[step];
  }
}

interface Spots {
  at: readonly (readonly [x: number, y: number])[];
  /** How many of them must be in view for the part to count as seen. */
  need: number;
}

const HAIR: Spots = {
  at: [
    [100, 40],
    [60, 66],
    [140, 66],
  ],
  need: 1,
};
const BROWS: Spots = {
  at: [
    [76, 88],
    [124, 88],
  ],
  need: 1,
};
const EYES: Spots = {
  at: [
    [76, 112],
    [124, 112],
  ],
  need: 1,
};
const NOSE: Spots = { at: [[100, 134]], need: 1 };
const MOUTH: Spots = {
  at: [
    [90, 162],
    [110, 162],
  ],
  need: 1,
};
const FACIAL: Spots = {
  at: [
    [100, 176],
    [80, 150],
    [120, 150],
  ],
  need: 1,
};

/** Where to look for each part. Parts that aren't here, such as skin, always show. */
const SPOTS: Partial<Record<Part, Spots>> = {
  hair: HAIR,
  hairSize: HAIR,
  hairColor: HAIR,
  hairTone: HAIR,
  brows: BROWS,
  browSize: BROWS,
  browTilt: BROWS,
  browY: BROWS,
  eyes: EYES,
  eyeSize: EYES,
  eyeGap: { ...EYES, need: 2 },
  nose: NOSE,
  noseSize: NOSE,
  mouth: MOUTH,
  mouthSize: MOUTH,
  facial: FACIAL,
  facialSize: FACIAL,
  shape: {
    at: [
      [46, 140],
      [154, 140],
      [62, 170],
      [138, 170],
    ],
    need: 1,
  },
  earSize: {
    at: [
      [36, 124],
      [164, 124],
    ],
    need: 1,
  },
  // Which side an extra is on depends on what it is, so most of the places it could be must show.
  extra: {
    at: [
      [66, 143],
      [132, 146],
      [165, 145],
      [124, 112],
    ],
    need: 3,
  },
};

export function shows(photo: Photo, part: Part): boolean {
  const spots = SPOTS[part];
  if (!spots) return true;
  return spots.at.filter(([x, y]) => !isCovered(photo, x, y)).length >= spots.need;
}

/** The share of `parts` that at least one of the photos shows. */
export function shareShown(photos: readonly Photo[], parts: readonly Part[]): number {
  if (!parts.length) return 1;
  return parts.filter(part => photos.some(photo => shows(photo, part))).length / parts.length;
}

const TRIES = 150;

/**
 * A different scene for each artist, chosen so that together they show most of what tells the lineup
 * apart. An artist working alone can't see it all.
 */
export function pickPhotos(varied: readonly Part[], artists: number, level: number): Photo[] {
  const enough = artists > 1 ? 0.85 : 0.6;
  let best: Photo[] = [];
  let bestShare = -1;
  for (let tries = 0; tries < TRIES && bestShare < enough; tries += 1) {
    const photos = shuffle(SCENE_IDS)
      .slice(0, artists)
      .map(scene => ({ scene, flip: SCENES[scene] === 'side' && randomInt(2) === 1, level }));
    const share = shareShown(photos, varied);
    if (share > bestShare) {
      best = photos;
      bestShare = share;
    }
  }
  return best;
}
