import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { MinigameId } from '../../src/game/gauntlet/minigames';
import type { RoundView } from './common';
import { PROGRESS_EVERY_MS, ScoreSender } from './scoreSender';

const roundOf = (game: MinigameId, mine?: RoundView['mine'], seed = 7): RoundView => ({
  n: 1,
  game,
  level: 0,
  seed,
  threshold: 5,
  tutorialAt: null,
  skips: [],
  startsAt: 0,
  endsAt: 10_000,
  mine,
});

describe('ScoreSender', () => {
  const send = vi.fn();
  const onFinal = vi.fn();
  let scores: ScoreSender;
  beforeEach(() => {
    vi.useFakeTimers();
    send.mockReset();
    onFinal.mockReset();
    scores = new ScoreSender(send);
  });
  afterEach(() => void vi.useRealTimers());

  it('sends only the latest progress, and nothing after the final', () => {
    const report = scores.start(roundOf('moles'), onFinal);
    report(1, false, 1);
    report(2, false, 2);
    vi.advanceTimersByTime(PROGRESS_EVERY_MS);
    expect(send.mock.calls).toEqual([[{ t: 'score', round: 1, value: 2, live: 2, final: false }]]);
    report(3, false, 3);
    report(4, true, 4);
    report(5, true, 5);
    vi.advanceTimersByTime(PROGRESS_EVERY_MS * 2);
    expect(send).toHaveBeenCalledTimes(2);
    expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ value: 4, final: true }));
    expect(onFinal.mock.calls).toEqual([[4]]);
  });

  it('sends a final score again until the game has it', () => {
    const round = roundOf('countdown');
    scores.start(round, onFinal)(0.2, true, undefined, { offset: 0.2 });
    send.mockReset();
    scores.catchUp(round);
    expect(send.mock.calls).toEqual([
      [{ t: 'score', round: 1, value: 0.2, detail: { offset: 0.2 }, final: true }],
    ]);
    scores.catchUp(roundOf('countdown', { value: 0.2, final: true }));
    expect(send).toHaveBeenCalledTimes(1);
  });

  it("doesn't take the same round of another match for this one", () => {
    scores.start(roundOf('moles'), onFinal)(9, true);
    send.mockReset();
    const next = roundOf('moles', undefined, 8);
    expect(scores.finalIn(roundOf('moles'))).toBe(9);
    expect(scores.finalIn(next)).toBeNull();
    scores.catchUp(next);
    expect(send).not.toHaveBeenCalled();
  });

  it('keeps the score from before a reload until it is beaten', () => {
    const report = scores.start(
      roundOf('moles', { value: 12, final: false, detail: { decoys: 1 } }),
      onFinal
    );
    report(0, false, 0);
    vi.advanceTimersByTime(PROGRESS_EVERY_MS);
    expect(send).not.toHaveBeenCalled();
    report(13, false, 13);
    vi.advanceTimersByTime(PROGRESS_EVERY_MS);
    expect(send).toHaveBeenLastCalledWith(expect.objectContaining({ value: 13, final: false }));
    report(4, true, 4);
    expect(send).toHaveBeenLastCalledWith(
      expect.objectContaining({ value: 12, live: 12, detail: { decoys: 1 }, final: true })
    );
    expect(onFinal).toHaveBeenCalledWith(12);
  });

  it('knows when lower is better', () => {
    const report = scores.start(roundOf('split', { value: 10, final: false }), onFinal);
    report(4, true);
    expect(onFinal).toHaveBeenCalledWith(4);
  });
});
