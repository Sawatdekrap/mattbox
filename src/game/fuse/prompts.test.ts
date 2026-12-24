import { describe, expect, it } from 'vitest';
import { PromptBank, TIER_MIN_WORDS } from './prompts';
import { Dictionary } from '../wobble/dictionary';
import { loadWobbleDictionary } from '../wobble/dictionaryFile';

describe('PromptBank', () => {
  const small = new PromptBank(
    Dictionary.fromWords(['cat', 'cats', 'scat', 'catch', 'bat', 'habit', 'orbit', 'tact'])
  );

  it('counts the words each chunk is in, once per word', () => {
    expect(small.count('at')).toBe(5);
    expect(small.count('cat')).toBe(4);
    expect(small.count('ta')).toBe(1);
    expect(small.count('bit')).toBe(2);
    expect(small.count('zz')).toBe(0);
    expect(small.count('nope')).toBe(0);
  });

  it('finds example words longer than the prompt, leaving out used ones', () => {
    const examples = small.examples('cat', new Set(['cats']), 5);
    expect(examples.toSorted()).toEqual(['catch', 'scat']);
    expect(small.examples('bit', new Set(), 1)).toHaveLength(1);
    expect(small.examples('qq', new Set())).toEqual([]);
  });

  it('sorts the real word list into tiers by how many words fit', () => {
    const bank = PromptBank.for(loadWobbleDictionary());
    for (const [tier, chunks] of bank.tiers.entries()) {
      expect(chunks.length).toBeGreaterThan(100);
      for (const chunk of chunks.slice(0, 50)) {
        expect(bank.count(chunk)).toBeGreaterThanOrEqual(TIER_MIN_WORDS[tier]);
        if (tier > 0) expect(bank.count(chunk)).toBeLessThan(TIER_MIN_WORDS[tier - 1]);
      }
    }
    expect(bank.tiers[0]).toContain('ing');
  });

  it('avoids letters dealt recently', () => {
    const bank = PromptBank.for(loadWobbleDictionary());
    const recent: string[] = [];
    const dealt = Array.from({ length: 30 }, () => bank.pick(1, recent));
    expect(new Set(dealt).size).toBe(30);
    expect(recent).toEqual(dealt);
  });
});
