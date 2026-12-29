// What Squiggle's rules and pages both need. No runtime dependencies, so phones stay small.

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

/** How long the drawer has to pick a word, in ms. */
export const PICK_MS = 10_000;
/** The word, and what everyone earned. */
export const REVEAL_MS = 7_000;

export const ROUND_OPTIONS: readonly number[] = [1, 2, 3];
/** How long a drawing takes, in seconds. */
export const SECONDS_OPTIONS: readonly number[] = [45, 60, 90];

/** 0 rises with each round; 1 to 3 stay on that level. */
export const RISING = 0;
export const LEVEL_NAMES: readonly string[] = ['Easy', 'Medium', 'Hard'];
export const LEVEL_HELP: readonly string[] = [
  'Easy words in round 1, medium in round 2, hard in round 3.',
  'One thing you can picture, like a snail or an umbrella.',
  'More to draw, like a vending machine or a haunted house.',
  'Ideas, sayings and long names, like déjà vu or pie in the sky.',
];

/** The longest guess, in characters. The longest answers fit. */
export const MAX_GUESS = 40;
/** Stands for a letter still to guess in a word's blanks. */
export const BLANK = '_';

/** Reactions to a drawing, by index. The pages draw them. */
export const REACTIONS = ['heart', 'laugh', 'wow', 'what'] as const;

/** About how long a match takes, in minutes. */
export function matchMinutes(players: number, rounds: number, seconds: number): number {
  // Pickers are usually quicker than the time they get, and drawings often end early.
  return Math.max(1, Math.round((players * rounds * (seconds + REVEAL_MS / 1000)) / 60));
}
