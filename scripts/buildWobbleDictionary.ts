/**
 * Rebuilds Wobble's packed dictionary (src/game/wobble/words.dawg) from the Letterpress word list
 * and EXTRA_WORDS. Run it with `npm run build:dictionary` after changing either.
 */
import { Dictionary, EXTRA_WORDS } from '../src/game/wobble/dictionary';
import { DICTIONARY_FILE } from '../src/game/wobble/dictionaryFile';
import { writeFileSync } from 'node:fs';

const words = require('an-array-of-english-words') as string[];

const bytes = Dictionary.fromWords([...words, ...EXTRA_WORDS]).toBytes();
writeFileSync(DICTIONARY_FILE, bytes);
console.log(`Wrote ${bytes.length} bytes to ${DICTIONARY_FILE}`);
