/**
 * What each minigame's tutorial says, and for how long. The server needs the length, to know when to
 * move on to the round's intro, and phones need the words. How each step is acted out is in
 * client/gauntlet/tutorial/. Like minigames.ts, this must stay free of Node and DOM APIs.
 *
 * All the words live here so every tutorial talks the same way:
 * - The title is what to do, in four words or so, starting with a verb where it can: "Tap the moles".
 * - The text is why, or what happens if you don't, in one short line.
 *
 * A tutorial is the same whatever the round, and covers everything the minigame can throw at you,
 * later rounds included. It leaves out the bar, which the intro shows straight after.
 */
import type { MinigameId } from './minigames';

export interface TutorialStep {
  /** Names the step, so its script can be found. */
  id: string;
  title: string;
  text: string;
  /** How long the step is acted out for, once there's been READ_MS to read its words. */
  ms: number;
}

/** Every minigame has one, in the order of MINIGAME_IDS. TypeScript flags any that's missing. */
const TUTORIALS = {
  countdown: [
    { id: 'watch', title: 'Watch the timer', text: 'You tap when it gets to zero', ms: 3000 },
    { id: 'jump', title: 'Look out for jumps', text: 'They add time or take it off', ms: 2900 },
    { id: 'vanish', title: 'Keep counting', text: 'It vanishes, so count in your head', ms: 3000 },
    { id: 'tap', title: 'Tap at zero', text: 'Early or late, the closer the better', ms: 3800 },
  ],
  split: [
    { id: 'share', title: 'Cut off this much', text: "It's a share of the whole shape", ms: 2800 },
    { id: 'drag', title: 'Drag the dots', text: 'The line cuts off the pink piece', ms: 5400 },
    { id: 'lock', title: 'Lock it in', text: 'The closer you are, the better', ms: 3800 },
  ],
  tiles: [
    { id: 'tap', title: 'Tap the dark tile', text: 'Always go for the bottom row', ms: 3600 },
    { id: 'fast', title: 'Go fast', text: 'Each tile is a point', ms: 2900 },
    { id: 'both', title: 'Tap both', text: 'Some rows have two dark tiles', ms: 3000 },
    { id: 'avoid', title: "Don't tap the gaps", text: 'A wrong tap freezes you', ms: 3200 },
  ],
  moles: [
    { id: 'tap', title: 'Tap the moles', text: 'Each one is a point', ms: 4400 },
    { id: 'quick', title: 'Be quick', text: 'They duck back down', ms: 3200 },
    {
      id: 'avoid',
      title: "Don't tap these",
      text: 'Bunnies and gnomes cost a point. Bombs cost two',
      ms: 4600,
    },
  ],
  candy: [
    { id: 'fill', title: 'Tap fast to fill it', text: 'Each tap drops a candy in', ms: 3500 },
    { id: 'lid', title: "Wait while it's shut", text: 'Tapping the lid knocks one out', ms: 4500 },
    { id: 'stop', title: 'Stop at 100', text: 'Each extra spills and costs a second', ms: 3900 },
  ],
  count: [
    { id: 'count', title: 'Count the shapes', text: 'Big or small, before they vanish', ms: 4650 },
    { id: 'type', title: 'Type how many', text: 'Then tap the tick to lock it in', ms: 3600 },
    { id: 'close', title: 'Get it spot on', text: 'Too many is as bad as too few', ms: 3300 },
  ],
  maths: [
    { id: 'type', title: 'Type the answer', text: 'Work out the sum first', ms: 3200 },
    { id: 'tick', title: 'Tap the tick', text: 'Get a point, then do the next one', ms: 3300 },
    { id: 'wrong', title: "Don't guess", text: 'A wrong answer locks the keypad', ms: 5300 },
  ],
  quickdraw: [
    { id: 'wait', title: 'Wait for "DRAW"', text: 'It can come at any moment', ms: 3000 },
    { id: 'early', title: "Don't fire early", text: 'It jams your gun and adds 0.5s', ms: 4200 },
    { id: 'fire', title: 'Tap on "DRAW"', text: 'The faster you fire, the better', ms: 4300 },
  ],
  cups: [
    { id: 'watch', title: 'Watch the ball', text: 'See which cup it hides under', ms: 3100 },
    {
      id: 'follow',
      title: 'Follow its cup',
      text: 'The ball stays under it as it moves',
      ms: 4000,
    },
    { id: 'tap', title: 'Tap its cup', text: 'You only get one guess', ms: 3500 },
  ],
  balloon: [
    { id: 'turns', title: 'Tap left, then right', text: 'Each tap pumps up the balloon', ms: 3400 },
    { id: 'fast', title: 'Go fast', text: 'Each pump is a point', ms: 3200 },
    { id: 'stall', title: "Don't repeat a side", text: 'It stalls both pumps', ms: 4700 },
  ],
  packing: [
    { id: 'drag', title: 'Drag in the boxes', text: 'The more you fit, the better', ms: 4900 },
    {
      id: 'turn',
      title: 'Tap a box to turn it',
      text: 'Some only fit the other way round',
      ms: 2900,
    },
    { id: 'fill', title: 'Fill the crate', text: 'It ships, and the next one comes', ms: 4100 },
  ],
  trace: [
    {
      id: 'look',
      title: 'Remember the shape',
      text: 'It vanishes once you start drawing',
      ms: 3000,
    },
    { id: 'draw', title: 'Draw it in one go', text: 'Lifting your finger ends it', ms: 5000 },
    {
      id: 'match',
      title: 'Match it closely',
      text: 'Get the place and the size right too',
      ms: 3700,
    },
  ],
  chess: [
    {
      id: 'take',
      title: 'Tap a piece to take it',
      text: 'Every move must take a glowing one',
      ms: 3500,
    },
    {
      id: 'stuck',
      title: "Don't get stuck",
      text: 'With none to take, the board resets',
      ms: 3700,
    },
    {
      id: 'clear',
      title: 'Clear the board',
      text: 'Then the next one slides in',
      ms: 4900,
    },
  ],
  darts: [
    {
      id: 'throw',
      title: 'Tap to throw a dart',
      text: 'Each one that sticks is a point',
      ms: 3600,
    },
    {
      id: 'clash',
      title: 'Avoid darts and pins',
      text: 'Hitting either one stuns you',
      ms: 4700,
    },
    { id: 'fill', title: 'Fill the wheel', text: 'It bursts, and the next one drops in', ms: 4300 },
  ],
  redlight: [
    { id: 'run', title: 'Hold to run', text: 'Every metre counts, up to 100', ms: 3200 },
    { id: 'stop', title: 'Let go on red', text: 'Stay still while it looks at you', ms: 4000 },
    { id: 'caught', title: "Don't run on red", text: 'Get caught and you score nothing', ms: 4800 },
  ],
  keeper: [
    { id: 'dive', title: 'Tap a side to dive', text: 'You move one place that way', ms: 3400 },
    { id: 'save', title: 'Be where it lands', text: 'Each save is a point', ms: 3800 },
    { id: 'cross', title: 'Tap twice to cross', text: 'One tap only gets you halfway', ms: 4000 },
  ],
  birds: [
    { id: 'look', title: 'Drag to look around', text: 'Birds sit all over the tree', ms: 3200 },
    { id: 'focus', title: 'Turn the focus ring', text: "Blurry birds don't count", ms: 3100 },
    { id: 'snap', title: 'Tap to take a photo', text: 'Each bird is a point', ms: 2900 },
    { id: 'another', title: 'Find another bird', text: 'Each one only counts once', ms: 4100 },
  ],
  pizza: [
    { id: 'read', title: 'Read the order', text: 'Tap each topping it lists', ms: 3700 },
    { id: 'double', title: 'Tap twice for 2×', text: 'Finish the order for a point', ms: 4000 },
    { id: 'wrong', title: "Don't add extras", text: 'A wrong topping bins the pizza', ms: 4200 },
  ],
} satisfies Record<MinigameId, TutorialStep[]>;

export type TutorialId = keyof typeof TUTORIALS;

export const TUTORIAL_IDS = Object.keys(TUTORIALS) as TutorialId[];

export function tutorialSteps(game: TutorialId): readonly TutorialStep[] {
  return TUTORIALS[game];
}

/** Each step starts with this long to read its words, before anything moves. */
export const READ_MS = 1000;

/** How long a tutorial runs in all, reading time included. */
export function tutorialMs(steps: readonly TutorialStep[]): number {
  return steps.reduce((total, step) => total + READ_MS + step.ms, 0);
}
