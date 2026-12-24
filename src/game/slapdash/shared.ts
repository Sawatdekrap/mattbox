/* What Slapdash's rules and pages share: the modes, their settings and the players' looks. */
import type { ModeId } from './messages';

export interface ModeInfo {
  id: ModeId;
  label: string;
  /** The players it needs. */
  minPlayers: number;
  /** One line for the mode picker. */
  blurb: string;
  /** What to do, shown while everyone puts their phone down. */
  how: string;
}

export const MODES: readonly ModeInfo[] = [
  {
    id: 'rush',
    label: 'Rush',
    minPlayers: 1,
    blurb: 'Your icon keeps popping up on different phones. Tap it as often as you can.',
    how: 'Tap your icon wherever it pops up. Tap someone else’s and they get the point.',
  },
  {
    id: 'echo',
    label: 'Echo',
    minPlayers: 1,
    blurb: 'Icons hop from phone to phone. Play it back together, in the same order.',
    how: 'Watch which icon lights up where, then tap them back in order, together. You share 3 lives.',
  },
  {
    id: 'elimination',
    label: 'Elimination',
    minPlayers: 2,
    blurb: 'Wait for it, then find your icon and tap it. The slowest is out.',
    how: 'Ignore the tricks. When everyone’s icons light up, tap yours. The slowest is out.',
  },
];

export const modeInfo = (id: ModeId): ModeInfo => MODES.find(mode => mode.id === id) ?? MODES[0];

/** The team's lives in Echo. */
export const ECHO_LIVES = 3;

export const RUSH_SECONDS: readonly number[] = [30, 60, 90];

/**
 * How a player looks on every phone: an icon in a colour. Nobody shares one, so there's a look for
 * each of the 24 players. The second 12 reuse the colours the other way round (`neon`: a coloured
 * icon and ring on black), so two players in one colour still look nothing alike.
 */
export interface Look {
  icon: string;
  color: string;
  neon: boolean;
  /** For "You're the red star". */
  name: string;
}

const COLOURS: readonly (readonly [name: string, color: string])[] = [
  ['red', '#FF5A4E'],
  ['sky blue', '#4DD8FF'],
  ['yellow', '#FFD23F'],
  ['purple', '#A97BFF'],
  ['green', '#34E07A'],
  ['orange', '#FF9231'],
  ['blue', '#4F7DFF'],
  ['pink', '#FF7CC4'],
  ['lime', '#C3F53D'],
  ['white', '#F7F2EA'],
  ['teal', '#00B5A5'],
  ['tan', '#C99463'],
];

const ICONS: readonly string[] = [
  'star',
  'drop',
  'bolt',
  'moon',
  'leaf',
  'fish',
  'anchor',
  'heart',
  'bell',
  'ghost',
  'boat',
  'mushroom',
  // The neon half.
  'cherry',
  'cloud',
  'crown',
  'gem',
  'cactus',
  'rocket',
  'umbrella',
  'flower',
  'note',
  'key',
  'house',
  'cat',
];

export const LOOKS: readonly Look[] = ICONS.map((icon, index) => {
  const [name, color] = COLOURS[index % COLOURS.length];
  return { icon, color, neon: index >= COLOURS.length, name: `${name} ${icon}` };
});
