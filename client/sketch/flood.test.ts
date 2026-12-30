import { describe, expect, it } from 'vitest';
import { floodFill } from './flood';

const W = 40;
const H = 30;

function paper(): Uint8ClampedArray {
  return new Uint8ClampedArray(W * H * 4).fill(255);
}
function set(data: Uint8ClampedArray, x: number, y: number, rgb: number[]): void {
  data.set([...rgb, 255], (y * W + x) * 4);
}
const get = (data: Uint8ClampedArray, x: number, y: number): number[] => [
  ...data.subarray((y * W + x) * 4, (y * W + x) * 4 + 4),
];

/** The same rules written the plain way: the alike area, then its edge. */
function plainFill(data: Uint8ClampedArray, x: number, y: number, rgb: number[]): void {
  const before = data.slice();
  const from = get(before, x, y);
  const alike = (px: number, py: number) => {
    const at = get(before, px, py);
    return [0, 1, 2].reduce((sum, i) => sum + Math.abs(at[i] - from[i]), 0) < 90;
  };
  const done = new Set<string>();
  const todo = [[x, y]];
  while (todo.length) {
    const [px, py] = todo.pop()!;
    if (px < 0 || py < 0 || px >= W || py >= H || done.has(`${px},${py}`)) continue;
    done.add(`${px},${py}`);
    set(data, px, py, rgb);
    if (alike(px, py)) todo.push([px - 1, py], [px + 1, py], [px, py - 1], [px, py + 1]);
  }
}

describe('floodFill', () => {
  it('stays inside a line, and covers its edge', () => {
    const data = paper();
    for (let y = 0; y < H; y += 1) for (const x of [10, 11]) set(data, x, y, [0, 0, 0]);
    floodFill(data, W, H, 2, 2, '#ff8000');
    expect(get(data, 0, H - 1)).toEqual([255, 128, 0, 255]);
    expect(get(data, 10, 5)).toEqual([255, 128, 0, 255]);
    expect(get(data, 11, 5)).toEqual([0, 0, 0, 255]);
    expect(get(data, 12, 5)).toEqual([255, 255, 255, 255]);
  });

  it('matches a plain fill on noisy pictures, one fill after another', () => {
    let seed = 7;
    const random = (max: number) => (seed = (seed * 48_271) % 2_147_483_647) % max;
    for (let round = 0; round < 20; round += 1) {
      const data = paper();
      for (let i = 0; i < 500; i += 1) {
        const shade = random(256);
        set(data, random(W), random(H), [shade, shade, random(256)]);
      }
      const plain = data.slice();
      for (const [color, rgb] of [
        ['#1b1d0e', [27, 29, 14]],
        ['#ffffff', [255, 255, 255]],
      ] as const) {
        const [x, y] = [random(W), random(H)];
        floodFill(data, W, H, x, y, color);
        plainFill(plain, x, y, [...rgb]);
      }
      expect(data).toEqual(plain);
    }
  });
});
