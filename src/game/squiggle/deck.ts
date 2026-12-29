import { randomInt } from '../random';
import { WORDS } from './words';

/**
 * Deals words, and only repeats one once its level has run out, oldest first. The big screen
 * remembers what's been dealt (the rules can't), and tells the game when it connects.
 */
export class Deck {
  /** What's been dealt from each level, oldest first. */
  private readonly seen: Set<string>[];

  constructor(private readonly words: readonly (readonly string[])[] = WORDS) {
    this.seen = words.map(() => new Set());
  }

  /** Takes in words an earlier game dealt, oldest first. Ones no longer in the list are ignored. */
  remember(level: number, dealt: readonly string[]): void {
    const known = new Set(this.words[level]);
    for (const word of dealt) if (known.has(word)) this.mark(level, word);
  }

  deal(level: number, count: number): string[] {
    const seen = this.seen[level];
    const fresh = this.words[level].filter(word => !seen.has(word));
    const dealt: string[] = [];
    while (dealt.length < count && fresh.length) {
      dealt.push(fresh.splice(randomInt(fresh.length), 1)[0]);
    }
    if (dealt.length < count) dealt.push(...[...seen].slice(0, count - dealt.length));
    for (const word of dealt) this.mark(level, word);
    return dealt;
  }

  private mark(level: number, word: string): void {
    // Taken out first, so that it goes back in as the newest.
    this.seen[level].delete(word);
    this.seen[level].add(word);
  }
}
