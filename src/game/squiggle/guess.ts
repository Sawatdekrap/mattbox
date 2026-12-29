// Whether a guess is the word. Forgiving about how it's typed, as everyone's on a phone keyboard.

/** A word or guess as plain lower-case words: no accents, punctuation, or article in front. */
function plain(text: string): string {
  return text
    .normalize('NFD')
    .replaceAll(/\p{M}/gu, '')
    .toLowerCase()
    .replaceAll('&', ' and ')
    .replaceAll(/['’.]/g, '')
    .replaceAll(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/^(the|an|a) (?=.)/, '');
}

/** Differing only by a plural ending. */
const samePlural = (a: string, b: string): boolean =>
  a === b || a === `${b}s` || b === `${a}s` || a === `${b}es` || b === `${a}es`;

/** Edits between two words: letters added, dropped, changed, or two neighbours swapped. */
export function distance(a: string, b: string): number {
  let before: number[] = [];
  let last = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const same = a[i - 1] === b[j - 1];
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (same ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        row[j] = Math.min(row[j], before[j - 2] + 1);
      }
    }
    before = last;
    last = row;
  }
  return last[b.length];
}

/** Shorter words than this are never close: one letter of four makes a different word. */
const MIN_CLOSE = 5;
/** From this length, two slips are still close. */
const LONG = 9;

export type Verdict = 'right' | 'close' | 'wrong';

/** Checks a guess against an entry in the word list: the word, then anything else it takes. */
export function judge(guess: string, entry: string): Verdict {
  const words = plain(guess);
  const typed = words.replaceAll(' ', '');
  if (!typed) return 'wrong';
  let close = false;
  for (const answer of entry.split('|')) {
    const answerWords = plain(answer);
    const target = answerWords.replaceAll(' ', '');
    if (samePlural(typed, target)) return 'right';
    // "Big snail" has the word in it, so the room mustn't see it.
    if (` ${words} `.includes(` ${answerWords} `)) close = true;
    const slips = target.length < MIN_CLOSE ? 0 : target.length < LONG ? 1 : 2;
    if (Math.abs(typed.length - target.length) <= slips && distance(typed, target) <= slips) {
      close = true;
    }
  }
  return close ? 'close' : 'wrong';
}
