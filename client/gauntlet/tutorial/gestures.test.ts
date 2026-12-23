import { describe, expect, it } from 'vitest';
import { drag, fingerAt, frameAt, hold, pinchAt, swipe, tap, tapFast, tapSides } from './gestures';
import type { Point } from './gestures';

const A: Point = [100, 100];
const B: Point = [200, 100];

describe('gestures', () => {
  it('shows a hand reaching in, touching, then leaving', () => {
    const touches = [tap(A, 1000)];
    expect(frameAt(touches, 100).hands).toEqual([]);
    expect(frameAt(touches, 600).hands[0].press).toBe(0);
    const down = frameAt(touches, 1050);
    expect(down.hands).toEqual([{ at: A, press: 1, side: 'right', opacity: 1 }]);
    expect(down.touches).toEqual([{ at: A }]);
    expect(down.ripples).toHaveLength(1);
    expect(frameAt(touches, 1200).touches).toEqual([]);
    expect(frameAt(touches, 2000).hands).toEqual([]);
  });

  it('keeps one hand on screen between taps, and lands every one', () => {
    const touches = tapFast(A, 1000, 5);
    expect(touches).toHaveLength(5);
    for (const { down, up } of touches) {
      expect(frameAt(touches, down).hands).toEqual([
        { at: A, press: 1, side: 'right', opacity: 1 },
      ]);
      expect(frameAt(touches, up + 10).hands).toHaveLength(1);
    }
  });

  it('taps with a hand on each side', () => {
    const touches = tapSides(A, B, 1000, 4);
    expect(touches.map(({ side }) => side)).toEqual(['left', 'right', 'left', 'right']);
    const { hands } = frameAt(touches, 1450);
    expect(hands.map(({ side, press }) => [side, press])).toEqual([
      ['left', 0],
      ['right', 1],
    ]);
  });

  it('fills a ring while holding, and spreads one on letting go', () => {
    const touches = [hold(A, 1000, 2000)];
    expect(frameAt(touches, 1500).touches).toEqual([{ at: A, held: 0.5 }]);
    expect(frameAt(touches, 1500).ripples).toEqual([]);
    expect(frameAt(touches, 2100).ripples).toHaveLength(1);
  });

  it('drags along its path with the finger down, leaving a line', () => {
    const on = drag([A, B], 1000, 2000);
    expect(fingerAt(on, 1000)).toEqual(A);
    expect(fingerAt(on, 1500)).toEqual([150, 100]);
    expect(fingerAt(on, 2000)).toEqual(B);
    expect(frameAt([on], 1500).trails[0]).toMatchObject({ points: [A, [150, 100]], arrow: true });
  });

  it('swipes and carries on past where it let go', () => {
    const on = swipe(A, B, 1000);
    expect(fingerAt(on, on.up)).toEqual(B);
    const [hand] = frameAt([on], on.up + 250).hands;
    expect(hand.at[0]).toBeGreaterThan(B[0]);
  });

  it('pinches open and closed', () => {
    expect(pinchAt(A, 'open', 0).pinch!.open).toBeLessThan(pinchAt(A, 'open', 1700).pinch!.open);
    expect(pinchAt(A, 'close', 0).pinch!.open).toBeGreaterThan(
      pinchAt(A, 'close', 1700).pinch!.open
    );
  });
});
