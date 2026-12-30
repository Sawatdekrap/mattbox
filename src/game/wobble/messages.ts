/*
 * Every message between Wobble's game (game.ts) and its pages, in both directions. The game builds
 * what it sends from these types and the pages read them, so the two sides can't drift apart.
 * Types only: nothing here ends up in a bundle.
 */

export type Scoring = 'friendly' | 'bonus' | 'classic';

export interface Settings {
  size: number;
  /** Seconds. */
  duration: number;
  minLen: number;
  scoring: Scoring;
}

export type Phase = 'lobby' | 'countdown' | 'playing' | 'timesup' | 'reveal' | 'results';

// ---------------------------------------------------------------- game → pages

export interface PlayerView {
  /** The public id. */
  id: string;
  name: string;
  avatar: string;
  color: string;
  connected: boolean;
  /** Took part in the current round, so they're in its results. */
  played: boolean;
  wins: number;
  /** Words found this round. */
  count: number;
  /** Score so far in the reveal, or the round's final score. */
  score: number;
}

/** The phone's own player. `id` is the public id. */
export interface YouView {
  id: string;
  name: string;
  avatar: string;
  color: string;
}

export interface RoundView {
  size: number;
  minLen: number;
  scoring: Scoring;
  /** Seconds. */
  duration: number;
  startsAt: number;
  endsAt: number;
  /** Hidden (null) during the countdown. */
  tiles: string[] | null;
}

export interface WordStep {
  kind: 'word';
  word: string;
  len: number;
  path: number[];
  base: number;
  /** Points each finder gets. */
  each: number;
  /** Player ids, first finder first. */
  finders: string[];
  shared: boolean;
  cancelled: boolean;
  doubled: boolean;
}

export interface GroupStep {
  kind: 'group';
  len: number;
  count: number;
}

export type RevealStep = WordStep | GroupStep;

/** Where the reveal has got to. */
export interface RevealView {
  index: number;
  total: number;
  wordIndex: number;
  words: number;
  /** Null before the first step. */
  step: RevealStep | null;
  speed: number;
  paused: boolean;
  /** Running scores by player id, for everyone in the round. */
  scores: Record<string, number>;
}

export interface Standing {
  id: string;
  score: number;
  count: number;
  best: string | null;
  rank: number;
}

export interface ResultsView {
  standings: Standing[];
  possible: number;
  found: number;
  longest: { word: string; path: number[]; finders: string[] } | null;
  missed: { word: string; path: number[] }[];
  scoring: Scoring;
}

/** Everything a page draws from. Sent on every change. */
export interface StateMessage {
  t: 'state';
  now: number;
  phase: Phase;
  settings: Settings;
  players: PlayerView[];
  vip: string | null;
  round?: RoundView;
  /** Phones that have joined only. */
  you?: YouView;
  /** Phones that have joined only: the words they've found this round. */
  myWords?: string[];
  reveal?: RevealView;
  results?: ResultsView;
}

/** To a phone that joined or rejoined. `pid` is its private rejoin key: never broadcast it. */
export interface YouMessage {
  t: 'you';
  pid: string;
  name: string;
  avatar: string;
}

export type WordResult = 'ok' | 'late' | 'bad' | 'short' | 'invalid' | 'dupe';

/** The verdict on a word a phone sent. */
export interface WordResultMessage {
  t: 'word';
  seq: number | null;
  result: WordResult;
  word?: string;
  /** With 'ok'. */
  pts?: number;
}

/** To big screens: someone found a word. `pid` is the public id. */
export interface FoundMessage {
  t: 'found';
  pid: string;
  count: number;
  len: number;
}

/** The reveal moved on a step, which shows for `duration` ms. */
export interface RevealMessage extends RevealView {
  t: 'reveal';
  duration: number;
}

export interface RevealControlMessage {
  t: 'revealCtl';
  speed: number;
  paused: boolean;
}

export interface KickedMessage {
  t: 'kicked';
}

export type WobbleServerMessage =
  | StateMessage
  | YouMessage
  | WordResultMessage
  | FoundMessage
  | RevealMessage
  | RevealControlMessage
  | KickedMessage;

// ---------------------------------------------------------------- pages → game
// Type aliases rather than interfaces, so they fit the connection's Record<string, unknown>.

/** Sent on entering the game, and again after every reconnect. `pid` is a phone's rejoin key. */
export type HelloMessage =
  | { t: 'hello'; role: 'host' }
  | { t: 'hello'; role: 'player'; pid?: string | null; name?: string; avatar?: string };

/** A phone joins, or changes its name and buddy. */
export type JoinMessage = { t: 'join'; name: string; avatar: string };

/** A phone's word, as the dice it went through. `seq` comes back with the verdict. */
export type WordMessage = { t: 'word'; seq: number; path: number[] };

/** Big screen, in the lobby. */
export type SettingsMessage = { t: 'settings'; settings: Partial<Settings> };

/** Big screen or VIP: start a round, from the lobby or the results. */
export type StartMessage = { t: 'start' };

/** Big screen or VIP: back to the lobby. */
export type LobbyMessage = { t: 'lobby' };

/** Big screen: end the round now. */
export type EndMessage = { t: 'end' };

/** Big screen: control the reveal. */
export type RevealControl =
  | { t: 'reveal'; action: 'pause' | 'resume' | 'skip' }
  | { t: 'reveal'; action: 'speed'; speed: number };

/** Big screen: remove a player, by public id. */
export type KickMessage = { t: 'kick'; pid: string };

export type WobbleClientMessage =
  | HelloMessage
  | JoinMessage
  | WordMessage
  | SettingsMessage
  | StartMessage
  | LobbyMessage
  | EndMessage
  | RevealControl
  | KickMessage;

/**
 * A page's message as it arrives: phones are untrusted, so every field it should have may be
 * missing or of the wrong type until the game checks it.
 */
export type Unchecked<M> = { readonly [K in KeysOf<M>]?: unknown };

/** Every field name of every message in a union. */
type KeysOf<M> = M extends unknown ? keyof M : never;
