// Every message between Squiggle's rules and its pages, both ways. Types only.
import type {
  FillMessage,
  LineMessage,
  MoreMessage,
  SketchMessage,
  SketchStep,
  UndoMessage,
} from '../sketch/shared';
import type { Verdict } from './guess';

export type Phase = 'lobby' | 'pick' | 'draw' | 'reveal' | 'results';

export interface Settings {
  rounds: number;
  /** How long a drawing takes. */
  seconds: number;
  /** RISING (0), or a level from 1 to 3 for every round. */
  level: number;
}

export interface PlayerView {
  id: string;
  name: string;
  avatar: string;
  color: string;
  connected: boolean;
  score: number;
  /** Has got this turn's word. */
  got: boolean;
  /** Points from this turn. They join the score at the reveal. */
  gain: number;
}

export interface TurnView {
  /** Also the id of its drawing. */
  id: string;
  drawer: string;
  /** From 'draw' on: the word's letters, with BLANK for each still hidden. */
  blanks?: string;
  /** In 'reveal' only. */
  word?: string;
  /** In 'reveal': how many got it, of how many. */
  got?: number;
  of?: number;
  /** The drawer left before anyone got it, so it doesn't count. */
  dropped?: boolean;
}

export interface MatchView {
  /** Changes with every match. */
  id: string;
  round: number;
  rounds: number;
  level: number;
  /** When this phase ends. */
  endsAt: number;
  turn: TurnView;
  /** Who draws next, if anyone's left this round. */
  next?: string;
}

export interface RankView {
  pid: string;
  /** From 1. Players with the same score share a place. */
  place: number;
  score: number;
}

export interface DrawingView {
  id: string;
  pid: string;
  word: string;
  got: number;
  of: number;
  /** How many reactions it got. */
  likes: number;
}

export interface ResultsView {
  ranking: RankView[];
  drawings: DrawingView[];
  /** The drawing with the most reactions. */
  favourite?: string;
}

/** Only sent to the player it's about. */
export interface YouView {
  id: string;
  /** In 'pick', to the drawer: the words to pick from. */
  options?: string[];
  /** In 'draw', to the drawer and to anyone who's got it. */
  word?: string;
}

export interface StateMessage {
  t: 'state';
  now: number;
  phase: Phase;
  settings: Settings;
  players: PlayerView[];
  vip: string | null;
  match?: MatchView;
  results?: ResultsView;
  you?: YouView;
}

/** To a phone that joined or rejoined. `pid` is its private rejoin key: never broadcast it. */
export interface YouMessage {
  t: 'you';
  pid: string;
  name: string;
  avatar: string;
}

/** To big screens, as the drawer draws: a new step, more of the last line, or an undo. */
export type DrawMessage =
  | { t: 'draw'; id: string; n: number; step: SketchStep }
  | { t: 'draw'; id: string; n: number; more: number[] }
  | { t: 'draw'; id: string; undo: number };

export interface LogEntry {
  pid: string;
  /** What they guessed. Missing when they got it: the room only sees that they did. */
  text?: string;
}

/** To big screens: a new entry in the turn's guesses, or all of them so far. */
export interface LogMessage {
  t: 'log';
  turn: string;
  entries: LogEntry[];
  all: boolean;
}

/** To whoever guessed: how it went. Nobody else is told about a close one. */
export interface SaidMessage {
  t: 'said';
  turn: string;
  text: string;
  verdict: Verdict;
}

export interface ReactMessage {
  t: 'react';
  pid: string;
  /** Index into REACTIONS. */
  e: number;
}

/** To big screens: words just dealt, to remember for next time. */
export interface DealtMessage {
  t: 'dealt';
  /** Index into WORDS. */
  level: number;
  words: string[];
}

export interface KickedMessage {
  t: 'kicked';
}

export type SquiggleServerMessage =
  | StateMessage
  | YouMessage
  | SketchMessage
  | DrawMessage
  | LogMessage
  | SaidMessage
  | ReactMessage
  | DealtMessage
  | KickedMessage;

// ---------------------------------------------------------------- pages → game
// Type aliases rather than interfaces, so they fit the connection's Record<string, unknown>.

/** Sent on entering the game, and again after every reconnect. `pid` is a phone's rejoin key. */
export type HelloMessage =
  | { t: 'hello'; role: 'host' }
  | { t: 'hello'; role: 'player'; pid?: string | null; name?: string; avatar?: string };
export type JoinMessage = { t: 'join'; name: string; avatar: string };
/** Big screen: words it remembers being dealt, oldest first, a few at a time. */
export type SeenMessage = { t: 'seen'; level: number; words: string[] };

/** The drawer picks a word, by its index in `options`. */
export type PickMessage = { t: 'pick'; turn: string; i: number };
export type GuessMessage = { t: 'guess'; turn: string; text: string };
/** Anyone who's got it, or anyone but the drawer at the reveal. */
export type ReactInput = { t: 'react'; e: number };

/** Big screen, in the lobby. */
export type SettingsMessage = { t: 'settings'; settings: Partial<Settings> };
/** Big screen or VIP: start a match, from the lobby or the results. */
export type StartMessage = { t: 'start' };
/** Big screen: end this phase now. */
export type SkipMessage = { t: 'skip' };
/** Big screen, any time; VIP, from the results: back to the lobby, stopping any match. */
export type LobbyMessage = { t: 'lobby' };
export type KickMessage = { t: 'kick'; pid: string };

export type SquiggleClientMessage =
  | HelloMessage
  | JoinMessage
  | SeenMessage
  | PickMessage
  | LineMessage
  | MoreMessage
  | FillMessage
  | UndoMessage
  | GuessMessage
  | ReactInput
  | SettingsMessage
  | StartMessage
  | SkipMessage
  | LobbyMessage
  | KickMessage;

/**
 * A page's message as it arrives: phones are untrusted, so every field it should have may be
 * missing or of the wrong type until the game checks it.
 */
export type Unchecked<M> = { readonly [K in KeysOf<M>]?: unknown };
type KeysOf<M> = M extends unknown ? keyof M : never;
