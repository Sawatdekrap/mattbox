// The suspects: what a face is made of, and dealing lineups of six that are as alike as the level
// asks. The pages draw faces (client/mugshot/face.ts) from the numbers here.
import { randomInt } from '../random';

const SIZES = ['Tiny', 'Small', 'Medium', 'Large', 'Huge'];
const TONES = ['Pale', 'Light', 'Medium', 'Deep', 'Dark'];

/**
 * Every part of a face and its values. Each list runs along a scale (short to long, thin to thick,
 * sad to happy), so neighbours look alike: the harder levels rely on it. client/mugshot/face.ts
 * draws them by index, so change both together.
 */
export const PARTS = {
  height: ['Very short', 'Short', 'Average', 'Tall', 'Very tall'],
  build: SIZES,
  skin: ['Red', 'Orange', 'Yellow', 'Green', 'Teal', 'Blue', 'Purple', 'Pink'],
  skinTone: TONES,
  shape: ['Long', 'Oval', 'Round', 'Square', 'Pointed', 'Pear', 'Wide'],
  headSize: SIZES,
  earSize: SIZES,
  hair: [
    'Bald',
    'Buzz cut',
    'Short crop',
    'Side part',
    'Quiff',
    'Spikes',
    'Mohawk',
    'Curls',
    'Bun',
    'Bob',
    'Long',
  ],
  hairSize: SIZES,
  hairColor: ['Grey', 'Blond', 'Brown', 'Orange', 'Red', 'Pink', 'Purple', 'Blue', 'Green'],
  hairTone: TONES,
  brows: ['Thin', 'Arched', 'Notched', 'Thick', 'Bushy', 'Monobrow'],
  browSize: SIZES,
  browTilt: ['Furious', 'Cross', 'Level', 'Unsure', 'Worried'],
  browY: ['Very high', 'High', 'Middle', 'Low', 'Very low'],
  eyes: ['Beady', 'Narrow', 'Sleepy', 'Round', 'Crossed', 'Lashes'],
  eyeSize: SIZES,
  eyeGap: ['Very close', 'Close', 'Middle', 'Wide', 'Very wide'],
  nose: ['Nostrils', 'Button', 'Triangle', 'Hooked', 'Long', 'Bulb'],
  noseSize: SIZES,
  mouth: ['Frown', 'Gasp', 'Flat', 'Smirk', 'Smile', 'Toothy'],
  mouthSize: SIZES,
  facial: ['None', 'Stubble', 'Moustache', 'Handlebar', 'Goatee', 'Beard', 'Big beard'],
  facialSize: SIZES,
  extra: ['None', 'Mole', 'Scar', 'Plaster', 'Earring', 'Glasses', 'Eyepatch'],
} as const satisfies Record<string, readonly string[]>;

export type Part = keyof typeof PARTS;
/** A face: for each part, the index of its value in PARTS. */
export type Face = Record<Part, number>;

const PART_KEYS = Object.keys(PARTS) as Part[];
/** The middle of a five-step scale. */
const MIDDLE = 2;

/**
 * Decoration: dealt at random, so never a clue. A memory is a cropped photo, which can't show how
 * big someone is.
 */
const DECORATION: readonly Part[] = ['height', 'build'];

const BIG: readonly Part[] = ['skin', 'shape', 'hair', 'hairColor', 'facial'];
const FEATURES: readonly Part[] = [
  'brows',
  'eyes',
  'nose',
  'mouth',
  'extra',
  'skinTone',
  'hairTone',
  'hairSize',
];
const DETAILS: readonly Part[] = [
  'browTilt',
  'browY',
  'browSize',
  'eyeSize',
  'eyeGap',
  'noseSize',
  'mouthSize',
  'earSize',
  'facialSize',
];

interface Level {
  /** How many big parts, features and details differ. */
  take: readonly [big: number, features: number, details: number];
  /** How many different values each of those has across the six. */
  types: number;
  /** Those values are neighbours on their scale. */
  near: boolean;
  /** The fewest visible differences between any two of the six. */
  apart: number;
}

/** Easiest first, as in LEVEL_NAMES. */
export const LEVELS: readonly Level[] = [
  { take: [5, 8, 9], types: 6, near: false, apart: 12 },
  { take: [5, 5, 3], types: 5, near: false, apart: 7 },
  { take: [3, 3, 1], types: 4, near: true, apart: 4 },
  { take: [0, 3, 2], types: 4, near: true, apart: 3 },
  { take: [0, 0, 3], types: 3, near: true, apart: 2 },
];

export const SUSPECTS = 6;

/** How a suspect fidgets in the lineup. '' only breathes and blinks. Never a clue. */
export const TRAITS = [
  'sway',
  'twitch',
  'shake',
  'talk',
  'shifty',
  'yawn',
  'chew',
  'wink',
] as const;
export type Trait = (typeof TRAITS)[number] | '';
const TRAITS_IN_LINEUP = 3;

export interface Lineup {
  faces: Face[];
  traits: Trait[];
  /** Which of `faces` did it. */
  answer: number;
  /** The parts that differ between the six. */
  varied: Part[];
}

export function shuffle<T>(items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

const range = (n: number): number[] => Array.from({ length: n }, (_, i) => i);

function randomFace(): Face {
  const face = Object.fromEntries(
    PART_KEYS.map(part => [part, randomInt(PARTS[part].length)])
  ) as Face;
  for (const part of DECORATION) face[part] = MIDDLE;
  // The size of a head doesn't show in a memory either, but scales everything on it, so it's fixed.
  face.headSize = MIDDLE;
  return face;
}

/** The part this one hangs on: the colour of a bald head can't be seen. */
function hangsOn(part: Part): Part | undefined {
  if (part === 'hairSize' || part === 'hairColor' || part === 'hairTone') return 'hair';
  return part === 'facialSize' ? 'facial' : undefined;
}

function unseen(part: Part, face: Face): boolean {
  const on = hangsOn(part);
  return on !== undefined && face[on] === 0;
}

/** How many differences between two faces can be seen. */
export function differences(a: Face, b: Face): number {
  return PART_KEYS.filter(part => a[part] !== b[part] && !unseen(part, a) && !unseen(part, b))
    .length;
}

/** One part's value for each of the six, shared out evenly, in random order. */
function valuesFor(part: Part, { types, near }: Level): number[] {
  const count = PARTS[part].length;
  const width = Math.min(types, count);
  const from = near ? randomInt(count - width + 1) : 0;
  const values = shuffle(
    near ? range(count).slice(from, from + width) : shuffle(range(count)).slice(0, width)
  );
  return shuffle(range(SUSPECTS).map(i => values[i % width]));
}

/**
 * Deals six suspects, one of whom did it. All six are dealt the same way and the culprit is picked
 * from them at random, so nobody stands out as the most average or the oddest: without a sketch,
 * every guess is one in six.
 */
export function dealLineup(level: number): Lineup {
  const rules = LEVELS[Math.min(LEVELS.length, Math.max(1, level)) - 1];
  for (;;) {
    const base = randomFace();
    const varied: Part[] = [];
    [BIG, FEATURES, DETAILS].forEach((group, i) => {
      const usable = group.filter(part => {
        const on = hangsOn(part);
        return !unseen(part, base) || (on !== undefined && varied.includes(on));
      });
      varied.push(...shuffle(usable).slice(0, rules.take[i]));
    });
    const faces = range(SUSPECTS).map(() => ({ ...base }));
    for (const part of varied) {
      valuesFor(part, rules).forEach((value, i) => (faces[i][part] = value));
    }
    const tooAlike = faces.some((a, i) =>
      faces.slice(i + 1).some(b => differences(a, b) < rules.apart)
    );
    if (tooAlike) continue;
    for (const part of DECORATION) {
      const count = PARTS[part].length;
      shuffle([...range(count), randomInt(count)]).forEach((v, i) => (faces[i][part] = v));
    }
    const traits: Trait[] = shuffle(TRAITS).slice(0, TRAITS_IN_LINEUP);
    while (traits.length < SUSPECTS) traits.push('');
    return { faces, traits: shuffle(traits), answer: randomInt(SUSPECTS), varied };
  }
}

/** The face as it appears in a memory, without the decoration, so it can't mislead. */
export function photoFace(face: Face): Face {
  return { ...face, height: MIDDLE, build: MIDDLE };
}
