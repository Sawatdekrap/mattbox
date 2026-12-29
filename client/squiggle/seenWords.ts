// The words this big screen has already dealt, so matches on other nights don't repeat them. The rules
// can't remember anything between games, so they're told when this screen connects.
import type { SeenMessage } from '../../src/game/squiggle/messages';
import { LEVEL_NAMES } from '../../src/game/squiggle/shared';

const KEY = 'squiggle.seen';
/** Letters of words in one message, which keeps it under the hub's MAX_MESSAGE_LENGTH. */
const LETTERS_PER_MESSAGE = 600;

/** Each level's words, oldest first. */
function read(): string[][] {
  let saved: unknown;
  try {
    saved = JSON.parse(localStorage.getItem(KEY) ?? 'null');
  } catch {
    /* storage unavailable, or not ours; start afresh */
  }
  const levels: unknown[] = Array.isArray(saved) ? saved : [];
  return LEVEL_NAMES.map((_, i) => {
    const words = levels[i];
    return Array.isArray(words) ? words.filter(word => typeof word === 'string') : [];
  });
}

export function rememberDealt(level: number, words: readonly string[]): void {
  const seen = read();
  if (!seen[level]) return;
  // A word that comes round again is the newest once more.
  seen[level] = [...seen[level].filter(word => !words.includes(word)), ...words];
  try {
    localStorage.setItem(KEY, JSON.stringify(seen));
  } catch {
    /* storage unavailable; words may repeat another night */
  }
}

/** Everything remembered, in messages small enough to send. */
export function seenMessages(): SeenMessage[] {
  return read().flatMap((words, level) => {
    const messages: SeenMessage[] = [];
    let room = 0;
    for (const word of words) {
      // Quotes, a comma, and accents or apostrophes.
      const size = word.length + 4;
      if (size > room) {
        messages.push({ t: 'seen', level, words: [] });
        room = LETTERS_PER_MESSAGE;
      }
      messages.at(-1)!.words.push(word);
      room -= size;
    }
    return messages;
  });
}
