import { describe, expect, it } from 'vitest';
import { MAX_FILLS, MAX_POINTS, POINTS_PER_MESSAGE } from './shared';
import type { SketchStep } from './shared';
import { piecesOf, Sketch } from './sketch';

const INK = '#1b1d0e';

describe('Sketch', () => {
  it('builds lines and fills, and undoes them', () => {
    const sketch = new Sketch();
    expect(sketch.line(0, INK, 0, [10, 20])).toBe(true);
    expect(sketch.more(0, [30.4, 40.6, 50, 60])).toBe(true);
    expect(sketch.fill(1, '#ff0000', 5, 5)).toBe(true);
    expect(sketch.steps).toEqual([
      { k: 'line', c: INK, w: 0, p: [10, 20, 30, 41, 50, 60] },
      { k: 'fill', c: '#ff0000', x: 5, y: 5 },
    ]);
    expect(sketch.undoTo(1)).toBe(true);
    expect(sketch.steps).toHaveLength(1);
    expect(sketch.undoTo(0)).toBe(true);
    expect(sketch.steps).toHaveLength(0);
  });

  it('ignores steps out of order', () => {
    const sketch = new Sketch();
    expect(sketch.line(1, INK, 0, [1, 1])).toBe(false);
    expect(sketch.more(0, [1, 1])).toBe(false);
    sketch.line(0, INK, 0, [1, 1]);
    expect(sketch.line(0, INK, 0, [1, 1])).toBe(false);
    expect(sketch.more(1, [1, 1])).toBe(false);
    expect(sketch.undoTo(1)).toBe(false);
  });

  it('turns down anything malformed, and keeps points on the pad', () => {
    const sketch = new Sketch();
    for (const color of ['red', '#FFF', 'url(#x)', '"><script>', null]) {
      expect(sketch.line(0, color, 0, [1, 1])).toBe(false);
    }
    for (const points of [[], [1], ['1', 2], [NaN, 1], 'no', undefined, { length: 2 }]) {
      expect(sketch.line(0, INK, 0, points)).toBe(false);
    }
    for (const brush of [-1, 2, 0.5, '0']) expect(sketch.line(0, INK, brush, [1, 1])).toBe(false);
    expect(sketch.line(0, INK, 1, [-50, 9999])).toBe(true);
    expect(sketch.steps[0]).toMatchObject({ p: [0, 719] });
  });

  it('caps how much one phone can send', () => {
    const sketch = new Sketch();
    const points = Array.from({ length: POINTS_PER_MESSAGE * 2 }, () => 5);
    sketch.line(0, INK, 0, [1, 1]);
    let sent = 1;
    while (sketch.more(0, points)) sent += POINTS_PER_MESSAGE;
    expect(sent).toBeLessThanOrEqual(MAX_POINTS);
    expect(sketch.more(0, [...points, 1, 1])).toBe(false);
    for (let n = 1; n <= MAX_FILLS; n += 1) expect(sketch.fill(n, INK, 1, 1)).toBe(true);
    expect(sketch.fill(MAX_FILLS + 1, INK, 1, 1)).toBe(false);
    // Undoing gives the room back.
    sketch.undoTo(0);
    expect(sketch.line(0, INK, 0, points)).toBe(true);
  });
});

describe('piecesOf', () => {
  it('sends an empty sketch as one empty piece', () => {
    expect(piecesOf([])).toEqual([[]]);
  });

  it('splits a big sketch into small messages without gaps in its lines', () => {
    const p = Array.from({ length: 9000 }, (_, i) => i % 600);
    const steps: SketchStep[] = [
      { k: 'line', c: INK, w: 0, p },
      { k: 'fill', c: INK, x: 1, y: 2 },
      { k: 'line', c: INK, w: 1, p: [3, 4] },
    ];
    const pieces = piecesOf(steps);
    expect(pieces.length).toBeGreaterThan(4);
    for (const piece of pieces) expect(JSON.stringify(piece).length).toBeLessThan(12_000);
    const flat = pieces.flat();
    expect(flat.slice(-2)).toEqual(steps.slice(-2));
    const joined = flat.slice(0, -2).flatMap((step, i) => {
      if (step.k !== 'line') throw new Error('Not a line');
      return i ? step.p.slice(2) : step.p;
    });
    expect(joined).toEqual(p);
  });
});
