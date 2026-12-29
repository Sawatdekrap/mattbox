import { describe, expect, it } from 'vitest';
import { distance, judge } from './guess';

describe('judge', () => {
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
  ])('takes %s for %s', (guess, entry) => expect(judge(guess, entry)).toBe('right'));

  it.each([
    ['umbrela', 'umbrella'],
    ['umbrlela', 'umbrella'],
    ['procrastinatoin', 'procrastination'],
    ['big snail', 'snail'],
  ])('calls %s close to %s', (guess, entry) => expect(judge(guess, entry)).toBe('close'));

  it.each([
    ['bat', 'cat'],
    ['goat', 'boat'],
    ['machine', 'vending machine'],
    ['scat', 'cat'],
    ['!!!', 'cat'],
    ['', 'cat'],
  ])('calls %s wrong for %s', (guess, entry) => expect(judge(guess, entry)).toBe('wrong'));
});

describe('distance', () => {
  it('counts edits, and a swap of neighbours as one', () => {
    expect(distance('', 'abc')).toBe(3);
    expect(distance('kitten', 'sitting')).toBe(3);
    expect(distance('ab', 'ba')).toBe(1);
  });
});
