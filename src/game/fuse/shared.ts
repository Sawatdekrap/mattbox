/*
 * What Fuse's rules and pages both need: the buddies, the bonus letters, the settings' options and
 * the reactions. Phones import this, so it stays small and free of the rules themselves (game.ts).
 */
import type { FuseLength, PromptLevel } from './messages';

/** The buddies a player can pick. The game swaps any other for a default. */
export const AVATARS: readonly string[] = [
  '🦊',
  '🐸',
  '🐼',
  '🐙',
  '🦄',
  '🐯',
  '🐨',
  '🐵',
  '🐧',
  '🦁',
  '🐷',
  '🐰',
  '🐻',
  '🐔',
  '🦖',
  '🐳',
  '🦉',
  '🐝',
  '🐢',
  '🦋',
  '🐌',
  '🦀',
  '🦔',
  '🐹',
];

/**
 * Play a word using every one of these letters, across as many turns as it takes, to earn a life.
 * J, Q, X and Z are left out: too few words have them.
 */
export const BONUS_LETTERS = 'abcdefghiklmnoprstuvwy';

/** Lives can't go above this, or above the starting lives if those are more. */
export const MAX_LIVES = 3;

export const LIVES_OPTIONS: readonly number[] = [1, 2, 3];

export interface FuseOption {
  id: FuseLength;
  label: string;
  /** The rule pill on phones in the lobby. */
  rule: string;
  /** The bomb's hidden fuse is a random time in this range, in seconds. */
  min: number;
  max: number;
  /** A word that leaves the fuse shorter than this tops it up to this, in seconds. */
  turn: number;
  /**
   * A word adds up to this many seconds to the fuse: all of it when the fuse is nearly out, less
   * the more is left, and none once `max` is left. So a long run of words can't stack up minutes.
   */
  bonus: number;
}

/** How long the bomb's fuse can be, shortest first. */
export const FUSE_OPTIONS: readonly FuseOption[] = [
  { id: 'short', label: 'Short', rule: 'Short fuse', min: 8, max: 20, turn: 5, bonus: 2 },
  { id: 'classic', label: 'Classic', rule: 'Classic fuse', min: 15, max: 40, turn: 8, bonus: 3 },
  { id: 'long', label: 'Long', rule: 'Long fuse', min: 25, max: 60, turn: 10, bonus: 4 },
];

export interface PromptOption {
  id: PromptLevel;
  label: string;
  /** The big screen's explanation under the chips. */
  help: string;
  /** The rule pill on phones in the lobby. */
  rule: string;
}

export const PROMPT_OPTIONS: readonly PromptOption[] = [
  {
    id: 'rising',
    label: 'Rising',
    help: 'Easy letters to start with, then harder ones as the words pile up.',
    rule: 'Letters get harder',
  },
  {
    id: 'easy',
    label: 'Easy',
    help: 'Letters that thousands of words have, like ING or ER.',
    rule: 'Easy letters',
  },
  {
    id: 'medium',
    label: 'Medium',
    help: 'Letters that hundreds of words have, like SCO or WH.',
    rule: 'Medium letters',
  },
  {
    id: 'hard',
    label: 'Hard',
    help: 'Letters only a few hundred words have, like DW or THY.',
    rule: 'Hard letters',
  },
];

/** The reactions a player without the bomb can send up from their seat. */
export const REACTIONS: readonly string[] = ['😱', '🔥', '👏', '😂', '🤯', '🙈'];

/** The longest word a phone can send. Longer ones are cut off. */
export const MAX_WORD_LENGTH = 30;
