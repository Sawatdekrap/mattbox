import type { TutorialId } from '../../../src/game/gauntlet/tutorials';
import { balloonTutorial } from './balloon';
import { birdsTutorial } from './birds';
import { candyTutorial } from './candy';
import { chessTutorial } from './chess';
import { countTutorial } from './count';
import { countdownTutorial } from './countdown';
import { cupsTutorial } from './cups';
import { dartsTutorial } from './darts';
import { keeperTutorial } from './keeper';
import { mathsTutorial } from './maths';
import { molesTutorial } from './moles';
import { packingTutorial } from './packing';
import { pizzaTutorial } from './pizza';
import { quickdrawTutorial } from './quickdraw';
import { redlightTutorial } from './redlight';
import type { TutorialScript } from './script';
import { splitTutorial } from './split';
import { tilesTutorial } from './tiles';
import { traceTutorial } from './trace';

/** How each tutorial is acted out. TypeScript flags any in tutorials.ts that's missing here. */
export const SCRIPTS: Record<TutorialId, () => TutorialScript> = {
  countdown: countdownTutorial,
  split: splitTutorial,
  tiles: tilesTutorial,
  moles: molesTutorial,
  candy: candyTutorial,
  count: countTutorial,
  maths: mathsTutorial,
  quickdraw: quickdrawTutorial,
  cups: cupsTutorial,
  balloon: balloonTutorial,
  packing: packingTutorial,
  trace: traceTutorial,
  chess: chessTutorial,
  darts: dartsTutorial,
  redlight: redlightTutorial,
  keeper: keeperTutorial,
  birds: birdsTutorial,
  pizza: pizzaTutorial,
};
