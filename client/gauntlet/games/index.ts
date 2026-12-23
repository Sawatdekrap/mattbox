import type { MinigameId } from '../../../src/game/gauntlet/minigames';
import { runBalloon } from './balloon';
import { runBirds } from './birds';
import { runCandy } from './candy';
import { runChess } from './chess';
import type { GameContext, RunningGame } from './context';
import { runCount } from './count';
import { runCountdown } from './countdown';
import { runCups } from './cups';
import { runDarts } from './darts';
import { runKeeper } from './keeper';
import { runMaths } from './maths';
import { runMoles } from './moles';
import { runPacking } from './packing';
import { runPizza } from './pizza';
import { runQuickdraw } from './quickdraw';
import { runRedlight } from './redlight';
import { runSplit } from './split';
import { runTiles } from './tiles';
import { runTrace } from './trace';

export type { GameContext, RunningGame } from './context';

/** Each minigame's phone side. Add new ones here, and to MINIGAMES in minigames.ts. */
export const RUNNERS: Record<MinigameId, (ctx: GameContext) => RunningGame> = {
  countdown: runCountdown,
  split: runSplit,
  tiles: runTiles,
  moles: runMoles,
  candy: runCandy,
  count: runCount,
  maths: runMaths,
  quickdraw: runQuickdraw,
  cups: runCups,
  balloon: runBalloon,
  packing: runPacking,
  trace: runTrace,
  chess: runChess,
  darts: runDarts,
  redlight: runRedlight,
  keeper: runKeeper,
  birds: runBirds,
  pizza: runPizza,
};
