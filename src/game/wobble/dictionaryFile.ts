// Node only: reads the Wobble dictionary from disk for the game server and the tests. A big screen
// that hosts a game itself fetches the same file instead (see client/party/localHost.ts).
import { Dictionary, dictionaryLeaser } from './dictionary';
import log from '../../logger';
import { readFileSync } from 'node:fs';
import path from 'node:path';

/** The packed word list, next to this module in src/ and out/. `npm run build:dictionary` writes it. */
export const DICTIONARY_FILE = path.join(__dirname, 'words.dawg');

/**
 * The ~275,000-word Letterpress list plus EXTRA_WORDS, read from DICTIONARY_FILE. It's about 750 KB
 * and loads in a few milliseconds.
 */
export function loadWobbleDictionary(): Dictionary {
  const started = Date.now();
  const bytes = readFileSync(DICTIONARY_FILE);
  const dictionary = Dictionary.fromBytes(bytes);
  log.info({ bytes: bytes.length, ms: Date.now() - started }, 'loaded the Wobble dictionary');
  return dictionary;
}

/**
 * The Wobble dictionary for one game. Games share one copy: it loads when the first Wobble game
 * starts and is dropped when the last one releases it, so the server only holds it while Wobble
 * is being played.
 */
export const leaseWobbleDictionary = dictionaryLeaser(loadWobbleDictionary, () =>
  log.info('dropped the Wobble dictionary')
);
