// Whether a guess is the word. Forgiving about how it's typed, as everyone's on a phone keyboard.

/** A word or guess in plain lower case: no accents, spaces, punctuation, or article in front. */
function plain(text: string): string {
  return text
    .normalize('NFD')
    .replaceAll(/\p{M}/gu, '')
    .toLowerCase()
    .replaceAll('&', ' and ')
    .replaceAll(/['’.]/g, '')
    .replaceAll(/[^\p{L}\p{N}]+/gu, ' ')
    .trim()
    .replace(/^(the|an|a) (?=.)/, '')
    .replaceAll(' ', '');
}

/** Differing only by a plural ending. */
const samePlural = (a: string, b: string): boolean =>
  a === b || a === `${b}s` || b === `${a}s` || a === `${b}es` || b === `${a}es`;

/** Checks a guess against an entry in the word list: the word, then anything else it takes. */
export function isRight(guess: string, entry: string): boolean {
  const typed = plain(guess);
  return typed !== '' && entry.split('|').some(answer => samePlural(typed, plain(answer)));
}
