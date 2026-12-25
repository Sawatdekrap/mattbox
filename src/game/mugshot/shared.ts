// What Mugshot's rules and pages both need. No runtime dependencies, so phones stay small.

/** The buddies players can pick. */
export const AVATARS: readonly string[] = [
  '🦊',
  '🐸',
  '🐙',
  '🦉',
  '🐼',
  '🐯',
  '🦄',
  '🐵',
  '🐧',
  '🐨',
  '🦁',
  '🐷',
  '🐶',
  '🐱',
  '🦖',
  '🦀',
  '🐝',
  '🦩',
  '🐳',
  '🦔',
  '👽',
  '🤖',
  '👻',
  '🎃',
];

/** Everyone gets this long, in ms. */
export const MEMORY_MS = 10_000;
export const SKETCH_MS = 60_000;
export const VOTE_MS = 60_000;

/** The sketch pad's size. Points on it are whole numbers. */
export const PAD_WIDTH = 600;
export const PAD_HEIGHT = 720;
/** Line widths, by index: thin and thick. */
export const BRUSHES: readonly number[] = [9, 34];
/** The colours offered beside the picker, which gives any other. */
export const INKS: readonly string[] = [
  '#1b1d0e',
  '#fff7e3',
  '#9b97a3',
  '#875231',
  '#ffcfae',
  '#f26d60',
  '#c22b2b',
  '#ff9d4d',
  '#ffd84f',
  '#86d36b',
  '#2f8a45',
  '#4fc9c4',
  '#3274d6',
  '#8446c9',
  '#ff8dba',
];

/** The most one sketch can hold. A busy minute of drawing stays well under. */
export const MAX_STEPS = 400;
export const MAX_POINTS = 6000;
/** Fills are slow to draw, so there are fewer of them. */
export const MAX_FILLS = 60;
/** Points in one message from a phone, which keeps it under the hub's MAX_MESSAGE_LENGTH. */
export const POINTS_PER_MESSAGE = 90;

/** One step of a sketch: a line (x, y, x, y… in `p`) or a fill. */
export type SketchStep =
  | { k: 'line'; c: string; w: number; p: number[] }
  | { k: 'fill'; c: string; x: number; y: number };

/** Reactions anyone can send to a sketch, by index. The pages draw them. */
export const REACTIONS = ['heart', 'surprise', 'thinking', 'what'] as const;
export type Reaction = (typeof REACTIONS)[number];

/** "This sketch made me feel…", picked by the artists while everyone else votes. */
export const FEELINGS: readonly string[] = [
  'scared',
  'confused',
  'hungry',
  'seen',
  'queasy',
  'intense joy',
  'suspicious',
  'in love',
  'homesick',
  'itchy',
  'proud',
  'betrayed',
  'sleepy',
  'judged',
  'rich',
  'ten years older',
  'watched',
  'nostalgic',
  'thirsty',
  'powerful',
];
/** How many of them each artist is offered for a sketch. */
export const FEELINGS_OFFERED = 4;

export const ROUND_OPTIONS: readonly number[] = [1, 2, 3];

/** How alike the six in a lineup are, easiest first. The rules are in faces.ts, in the same order. */
export const LEVEL_NAMES: readonly string[] = ['Obvious', 'Clear', 'Tricky', 'Sly', 'Fiendish'];
/** 0 rises with each round; 1 to 5 stay on that level. */
export const RISING = 0;
export const LEVEL_HELP: readonly string[] = [
  'Starts with six strangers. Each round the suspects look more alike and the memories show less.',
  'Six strangers. Everything about them is different.',
  'Different people, but some of them share a feature or two.',
  'Cousins. Only seven things differ, and only slightly.',
  'Siblings. Five small things differ.',
  'Near twins. Three tiny details differ. Good luck.',
];
