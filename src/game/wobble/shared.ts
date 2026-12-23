/*
 * What the rules and the pages both need: the buddies, the points table and the shared-word modes.
 * Phones import this, so it stays small and free of the rules themselves (those are in game.ts).
 */
import type { Scoring } from './messages';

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

/** Classic scoring, stretched so huge-board monsters stay worth chasing. */
export function points(length: number): number {
  if (length <= 4) return 1;
  if (length === 5) return 2;
  if (length === 6) return 3;
  if (length === 7) return 5;
  return 11 + (length - 8) * 4;
}

export interface ScoringMode {
  id: Scoring;
  /** The big screen's settings chip. */
  label: string;
  /** The big screen's explanation under the chips. */
  help: string;
  /** The rule pill on phones in the lobby. */
  rule: string;
}

/** The shared-word modes, in the order the big screen offers them. */
export const SCORING_MODES: readonly ScoringMode[] = [
  {
    id: 'friendly',
    label: 'Everyone scores',
    help: 'Every player who finds a word gets its points.',
    rule: 'Everyone scores',
  },
  {
    id: 'bonus',
    label: 'Solo finds double',
    help: 'Everyone scores, and words only one player found are worth double.',
    rule: 'Solo finds score double',
  },
  {
    id: 'classic',
    label: 'Shared words cancel',
    help: 'Classic rules: a word found by two or more players scores nothing.',
    rule: 'Shared words score nothing',
  },
];
