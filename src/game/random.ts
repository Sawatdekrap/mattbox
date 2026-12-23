// Randomness for the game rules, from the Web Crypto API so the same code runs in Node (the
// server) and in a browser (a big screen that hosts the game itself).

const webCrypto: Crypto = globalThis.crypto;

/** `bytes` random bytes as lowercase hex. */
export function randomHex(bytes: number): string {
  const values = webCrypto.getRandomValues(new Uint8Array(bytes));
  let out = '';
  for (const value of values) out += value.toString(16).padStart(2, '0');
  return out;
}

/** `bytes` random bytes as unpadded base64url, for secrets such as host tokens. */
export function randomToken(bytes: number): string {
  const values = webCrypto.getRandomValues(new Uint8Array(bytes));
  let binary = '';
  for (const value of values) binary += String.fromCodePoint(value);
  return btoa(binary).replaceAll('+', '-').replaceAll('/', '_').replace(/=+$/, '');
}

/** A uniformly random integer in [0, max), for max up to 2^32. */
export function randomInt(max: number): number {
  if (!Number.isInteger(max) || max <= 0 || max > 2 ** 32) throw new RangeError(`Bad max: ${max}`);
  // Reject the top sliver of values that would make some results more likely than others.
  const limit = 2 ** 32 - (2 ** 32 % max);
  const word = new Uint32Array(1);
  for (;;) {
    webCrypto.getRandomValues(word);
    if (word[0] < limit) return word[0] % max;
  }
}

/** Compares two secrets in time that depends only on their length. */
export function sameSecret(given: string, expected: string): boolean {
  if (given.length !== expected.length) return false;
  let difference = 0;
  for (let index = 0; index < expected.length; index += 1) {
    difference |= given.charCodeAt(index) ^ expected.charCodeAt(index);
  }
  return difference === 0;
}
