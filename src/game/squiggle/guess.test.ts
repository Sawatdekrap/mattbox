import { describe, expect, it } from 'vitest';
import { isRight } from './guess';

describe('isRight', () => {
  it.each([
    ['Snail', 'snail'],
    ['a snail', 'snail'],
    ['snails', 'snail'],
    ['couch', 'sofa|couch'],
    ['DEJA VU', 'déjà vu'],
    ['yoyo', 'yo-yo'],
    ['ferriswheel', 'Ferris wheel|big wheel'],
    ['last supper', 'The Last Supper'],
    ['rubiks cube', "Rubik's cube"],
    ['salt & pepper', 'salt and pepper'],
  ])('takes %s for %s', (guess, entry) => expect(isRight(guess, entry)).toBe(true));

  it.each([
    ['umbrela', 'umbrella'],
    ['big snail', 'snail'],
    ['bat', 'cat'],
    ['goat', 'boat'],
    ['machine', 'vending machine'],
    ['scat', 'cat'],
    ['!!!', 'cat'],
    ['', 'cat'],
  ])('calls %s wrong for %s', (guess, entry) => expect(isRight(guess, entry)).toBe(false));
});
