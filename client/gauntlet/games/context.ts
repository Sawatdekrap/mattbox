import type { Detail, EventKind, MinigameId } from '../../../src/game/gauntlet/minigames';

/** What a minigame running on a phone is given. Times are on the server's clock (see now()). */
export interface GameContext {
  /** An empty element filling the play area. The game draws everything inside it. */
  stage: HTMLElement;
  game: MinigameId;
  seed: number;
  level: number;
  threshold: number;
  startsAt: number;
  endsAt: number;
  now(): number;
  /**
   * Reports the score so far, or the final score, which locks it in. `live` is what the big screen
   * shows while the minigame runs, such as tiles tapped so far.
   */
  report(value: number, final: boolean, live?: number, detail?: Detail): void;
  /** Tells the big screen about a milestone, such as 10 tiles or a wave squashed, to cheer it. */
  event(kind: EventKind, value?: number): void;
}

export interface RunningGame {
  /** Stops its timers and listeners. The stage is emptied by the caller. */
  destroy(): void;
  /**
   * The player's running place among everyone in the round, ties shared, for minigames marked
   * liveRank. Called every so often while it plays.
   */
  rank?(place: number, of: number): void;
}

/** Calls fn every animation frame until stopped. */
export function everyFrame(fn: () => void): () => void {
  let id = 0;
  const loop = () => {
    fn();
    id = requestAnimationFrame(loop);
  };
  id = requestAnimationFrame(loop);
  return () => cancelAnimationFrame(id);
}

/** A pointer's position in an SVG's own coordinates. */
export function svgPoint(drawing: SVGSVGElement, event: PointerEvent): [number, number] {
  const matrix = drawing.getScreenCTM();
  if (!matrix) return [0, 0];
  const point = new DOMPoint(event.clientX, event.clientY).matrixTransform(matrix.inverse());
  return [point.x, point.y];
}

/**
 * Keeps a finger's moves coming to this element, even once it slides off. Browsers refuse this for
 * a tutorial's drawn fingers, which aren't real ones, but those always send their moves here.
 */
export function capture(target: Element, event: PointerEvent): void {
  if (event.isTrusted) target.setPointerCapture(event.pointerId);
}
