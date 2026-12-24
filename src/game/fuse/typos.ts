/*
 * Forgiveness for fat fingers on the phone's keyboard: a word with one letter that's the key next to
 * the one meant. Only a swap for a neighbouring key counts, and only when exactly one word fits, so
 * the game never picks between words for a player. Short words are left alone: one letter of three
 * is a different word, not a slip.
 */

/** Words shorter than this are never fixed. */
export const MIN_TYPO_LENGTH = 5;

const ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
/** How far in from the left each row starts, in keys, as on a phone's keyboard. */
const SHIFT = [0, 0.5, 1];

/** Each letter's neighbours on a QWERTY keyboard: beside it, and touching it above and below. */
const NEIGHBOURS: ReadonlyMap<string, string> = (() => {
  const at = new Map<string, { row: number; x: number }>();
  ROWS.forEach((row, r) => [...row].forEach((k, i) => at.set(k, { row: r, x: i + SHIFT[r] })));
  const out = new Map<string, string>();
  for (const [k, a] of at) {
    let near = '';
    for (const [other, b] of at) {
      if (other === k) continue;
      const rows = Math.abs(a.row - b.row);
      const dx = Math.abs(a.x - b.x);
      if ((rows === 0 && dx <= 1) || (rows === 1 && dx <= 0.5)) near += other;
    }
    out.set(k, near);
  }
  return out;
})();

export function neighbours(letter: string): string {
  return NEIGHBOURS.get(letter) ?? '';
}

/**
 * The one word that `accepts` takes and differs from `word` by a single letter swapped for a
 * neighbouring key, or null if there's none, or more than one, or `word` is too short to fix.
 */
export function fixTypo(word: string, accepts: (candidate: string) => boolean): string | null {
  if (word.length < MIN_TYPO_LENGTH) return null;
  let found: string | null = null;
  for (let at = 0; at < word.length; at += 1) {
    for (const letter of neighbours(word[at])) {
      const candidate = word.slice(0, at) + letter + word.slice(at + 1);
      if (candidate === found || !accepts(candidate)) continue;
      if (found) return null;
      found = candidate;
    }
  }
  return found;
}
