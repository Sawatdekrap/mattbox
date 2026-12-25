import { describe, expect, it } from 'vitest';
import type { Face, Part } from './faces';
import { dealLineup, differences, LEVELS, PARTS, SUSPECTS } from './faces';
import { LEVEL_HELP, LEVEL_NAMES } from './shared';

const keys = Object.keys(PARTS) as Part[];
/** How far a face is from the other five, over every part's scale. */
const distance = (face: Face, all: Face[]): number =>
  all.reduce(
    (sum, other) =>
      sum + keys.reduce((n, k) => n + Math.abs(face[k] - other[k]) / (PARTS[k].length - 1), 0),
    0
  );

describe('lineups', () => {
  it('names and describes every level', () => {
    expect(LEVEL_NAMES).toHaveLength(LEVELS.length);
    expect(LEVEL_HELP).toHaveLength(LEVELS.length + 1);
  });

  it.each([1, 2, 3, 4, 5])(
    'deals six valid suspects who are far enough apart at level %i',
    level => {
      for (let i = 0; i < 100; i += 1) {
        const { faces, traits, answer } = dealLineup(level);
        expect(faces).toHaveLength(SUSPECTS);
        expect(traits).toHaveLength(SUSPECTS);
        expect(answer).toBeGreaterThanOrEqual(0);
        expect(answer).toBeLessThan(SUSPECTS);
        for (const [a, face] of faces.entries()) {
          for (const key of keys) expect(PARTS[key][face[key]]).toBeDefined();
          for (const other of faces.slice(a + 1)) {
            expect(differences(face, other)).toBeGreaterThanOrEqual(LEVELS[level - 1].apart);
          }
        }
      }
    }
  );

  it('gets more alike with every level', () => {
    const mean = [1, 2, 3, 4, 5].map(level => {
      let sum = 0;
      for (let i = 0; i < 150; i += 1) {
        const { faces } = dealLineup(level);
        sum += differences(faces[0], faces[1]);
      }
      return sum / 150;
    });
    expect(mean).toEqual([...mean].sort((a, b) => b - a));
  });

  it("doesn't let the most average or the oddest face give the culprit away", () => {
    const deals = 1500;
    let average = 0;
    let oddest = 0;
    for (let i = 0; i < deals; i += 1) {
      const { faces, answer } = dealLineup(1 + (i % 5));
      const far = faces.map(face => distance(face, faces));
      if (far.indexOf(Math.min(...far)) === answer) average += 1;
      if (far.indexOf(Math.max(...far)) === answer) oddest += 1;
    }
    // One in six, give or take five standard deviations.
    for (const hits of [average, oddest]) expect(Math.abs(hits / deals - 1 / 6)).toBeLessThan(0.05);
  });
});
