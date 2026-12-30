/*
 * Every message between Fuse's game (game.ts) and its pages, in both directions. The game builds
 * what it sends from these types and the pages read them, so the two sides can't drift apart.
 * Types only: nothing here ends up in a bundle.
 */

export type FuseLength = 'short' | 'classic' | 'long';
export type PromptLevel = 'rising' | 'easy' | 'medium' | 'hard';

export interface Settings {
  /** Lives each player starts a match with. */
  lives: number;
  fuse: FuseLength;
  prompts: PromptLevel;
}

/**
 * lobby → countdown → turn ⇄ boom → results. A turn ends with a word, which passes the bomb (still
 * a turn), or with the bomb going off (boom).
 */
export type Phase = 'lobby' | 'countdown' | 'turn' | 'boom' | 'results';

/** How hard the letters are: 0 easy, 1 medium, 2 hard. */
export type Tier = 0 | 1 | 2;

// ---------------------------------------------------------------- game → pages

export interface PlayerView {
  /** The public id. */
  id: string;
  name: string;
  avatar: string;
  color: string;
  connected: boolean;
  wins: number;
  /** Playing in the current match. Players who join mid-match wait for the next one. */
  inMatch: boolean;
  lives: number;
  /** Bonus letters ticked off so far, in BONUS_LETTERS order. */
  letters: string;
  /** Words played this match. */
  words: number;
}

/** The phone's own player. `id` is the public id. */
export interface YouView {
  id: string;
  name: string;
  avatar: string;
  color: string;
}

/**
 * After a boom the game plays out a little scene, one step at a time, so every screen keeps in step
 * (and a page that reloads mid-scene lands on the right moment):
 *
 * - `boom`: the bang, on its own.
 * - `life`: the victim loses a life, or is out. Their lives drop now, not at the bang.
 * - `examples`: "It could have been", with up to 3 words.
 * - `played`: the first example is played for the victim and the bomb moves on with it. Skipped
 *   when the match is over, or there was nothing to play.
 */
export type BoomStep = 'boom' | 'life' | 'examples' | 'played';

/** The bomb just went off. */
export interface BoomView {
  step: BoomStep;
  /** Public id of the player holding it. */
  victim: string;
  /** Lowercase. */
  prompt: string;
  /** Words that would have worked, lowercase. */
  examples: string[];
  /**
   * The consolation: the first example, played for the victim to send the bomb on. It's used up,
   * but it isn't their word: it doesn't count towards their words or bonus letters. Set at the
   * `played` step, and null before it.
   */
  played: string | null;
  /** The victim lost their last life. Known from the `life` step on. */
  out: boolean;
}

export interface MatchView {
  /** When the countdown ends and the first turn starts. */
  startsAt: number;
  /** Public id of whoever has the bomb. */
  holder: string | null;
  /** Who gets the bomb next, if the holder passes it now. */
  next: string | null;
  /** The letters a word must contain, lowercase. */
  prompt: string;
  /** Goes up with every turn, so a word for an earlier turn can't count for this one. */
  turn: number;
  turnStartedAt: number;
  /** What the holder has typed so far. */
  typing: string;
  tier: Tier;
  /** Words played this match, by everyone. */
  played: number;
  maxLives: number;
  /** Started by one player: practice, until they're out. */
  solo: boolean;
  /** The last word that passed the bomb. */
  lastWord: { pid: string; word: string } | null;
  boom: BoomView | null;
}

export interface Standing {
  id: string;
  /** 1 for the winner. Players knocked out later place higher. */
  place: number;
  words: number;
  longest: string | null;
  /** Lives earned from bonus letters. */
  earned: number;
}

/**
 * A highlight of the match, beside the longest word:
 *
 * - `closest`: the word played with the least fuse left. `value` is the ms there were to spare.
 * - `quickest`: the word played fastest after getting the bomb. `value` is the ms it took.
 * - `hardest`: the word played on the rarest letters. `value` is how many words have them.
 * - `heckled`: who got the most reactions while holding the bomb. `value` is how many.
 */
export type AwardKind = 'closest' | 'quickest' | 'hardest' | 'heckled';

export interface Award {
  kind: AwardKind;
  /** Public id of who won it. */
  pid: string;
  /** The word it was for, lowercase. Empty for `heckled`. */
  word: string;
  /** The letters it was played on, lowercase. Empty for `heckled`. */
  prompt: string;
  value: number;
}

export interface ResultsView {
  standings: Standing[];
  solo: boolean;
  /** The match's longest word, and who played it. */
  longest: { pid: string; word: string } | null;
  /** Up to 3 highlights, in `AwardKind` order, each to a different player where it can be. */
  awards: Award[];
  played: number;
}

/** Everything a page draws from. Sent on every change. */
export interface StateMessage {
  t: 'state';
  now: number;
  phase: Phase;
  settings: Settings;
  /** In seating order: the order the bomb goes round. */
  players: PlayerView[];
  vip: string | null;
  match?: MatchView;
  results?: ResultsView;
  /** Phones that have joined only. */
  you?: YouView;
}

/** To a phone that joined or rejoined. `pid` is its private rejoin key: never broadcast it. */
export interface YouMessage {
  t: 'you';
  pid: string;
  name: string;
  avatar: string;
}

/** What the holder has typed, as they type it. */
export interface TypingMessage {
  t: 'typing';
  turn: number;
  text: string;
}

export type WordResult = 'ok' | 'noprompt' | 'short' | 'invalid' | 'used';

/** The holder tried a word. Everyone hears, so the big screen can cheer or shake. */
export interface TriedMessage {
  t: 'tried';
  pid: string;
  word: string;
  result: WordResult;
  /** With 'ok': bonus letters this word ticked off. */
  fresh?: string;
  /** With 'ok': the word finished the bonus letters and earned a life. */
  life?: boolean;
  /** With 'ok': what was typed, when the game fixed a typo in it to make `word`. */
  typed?: string;
}

/** To big screens: someone without the bomb sent a reaction. */
export interface ReactMessage {
  t: 'react';
  pid: string;
  /** Index into REACTIONS. */
  e: number;
}

export interface KickedMessage {
  t: 'kicked';
}

export type FuseServerMessage =
  | StateMessage
  | YouMessage
  | TypingMessage
  | TriedMessage
  | ReactMessage
  | KickedMessage;

// ---------------------------------------------------------------- pages → game
// Type aliases rather than interfaces, so they fit the connection's Record<string, unknown>.

/** Sent on entering the game, and again after every reconnect. `pid` is a phone's rejoin key. */
export type HelloMessage =
  | { t: 'hello'; role: 'host' }
  | { t: 'hello'; role: 'player'; pid?: string | null; name?: string; avatar?: string };

/** A phone joins, or changes its name and buddy. */
export type JoinMessage = { t: 'join'; name: string; avatar: string };

/** The holder's letters so far, for the big screen to show. */
export type TypeMessage = { t: 'type'; turn: number; text: string };

/** The holder's word. */
export type WordMessage = { t: 'word'; turn: number; text: string };

/** Anyone without the bomb: a reaction, by index into REACTIONS. */
export type ReactInput = { t: 'react'; e: number };

/** Big screen, in the lobby. */
export type SettingsMessage = { t: 'settings'; settings: Partial<Settings> };

/** Big screen or VIP: start a match, from the lobby or the results. */
export type StartMessage = { t: 'start' };

/** Big screen, any time; VIP, from the results: back to the lobby, stopping any match. */
export type LobbyMessage = { t: 'lobby' };

/** Big screen: remove a player, by public id. */
export type KickMessage = { t: 'kick'; pid: string };

export type FuseClientMessage =
  | HelloMessage
  | JoinMessage
  | TypeMessage
  | WordMessage
  | ReactInput
  | SettingsMessage
  | StartMessage
  | LobbyMessage
  | KickMessage;

/**
 * A page's message as it arrives: phones are untrusted, so every field it should have may be
 * missing or of the wrong type until the game checks it.
 */
export type Unchecked<M> = { readonly [K in KeysOf<M>]?: unknown };

/** Every field name of every message in a union. */
type KeysOf<M> = M extends unknown ? keyof M : never;
