// Every message between Mugshot's rules and its pages, both ways. Types only.
import type { Face, Trait } from './faces';
import type { Photo } from './photos';
import type { SketchStep } from './shared';

export type Phase = 'lobby' | 'brief' | 'memory' | 'sketch' | 'vote' | 'reveal' | 'results';

export interface Settings {
  rounds: number;
  /** RISING (0), or a level from 1 to 5 for every round. */
  level: number;
}

export interface PlayerView {
  id: string;
  name: string;
  avatar: string;
  color: string;
  connected: boolean;
  /** In 'sketch': has finished drawing. */
  done: boolean;
}

/** The steps of a reveal: who voted for whom, then who did it, then the memories and sketches. */
export type RevealStep = 'votes' | 'suspect' | 'gallery';

export interface VoteView {
  pid: string;
  suspect: number;
}

/** Someone's "This sketch made me feel…". */
export interface FeelingView {
  pid: string;
  sketch: string;
  /** Index into FEELINGS. */
  word: number;
}

export interface SketchView {
  id: string;
  /** Who drew it. */
  pid: string;
  /** How many of each reaction, in REACTIONS order. */
  reactions: number[];
}

/** What a reveal gives away. Nothing here may be sent during the vote. */
export interface RevealView {
  step: RevealStep;
  votes: VoteView[];
  /** From the 'suspect' step on. */
  answer?: number;
  caught?: boolean;
  /** In 'gallery': the memory behind each sketch, in the order of `sketches`. */
  photos?: Photo[];
  feelings?: FeelingView[];
}

/** The suspect the room is voting on. */
export interface CaseView {
  id: string;
  /** Which of the round's cases it is, from 1. */
  number: number;
  of: number;
  faces: Face[];
  traits: Trait[];
  sketches: SketchView[];
  /** Voters who have picked someone, and those who are sure. */
  picked: string[];
  locked: string[];
  reveal?: RevealView;
}

export interface MatchView {
  /** Changes with every match, so pages know to forget the last one's sketches. */
  id: string;
  round: number;
  rounds: number;
  level: number;
  /** When this phase, or this step of the reveal, ends. */
  endsAt: number;
  /** Public ids of each suspect's artists this round. */
  groups: string[][];
  caught: number;
  closed: number;
  case?: CaseView;
}

export interface ClosedCase {
  round: number;
  face: Face;
  caught: boolean;
  /** Votes for the culprit, and votes in all. */
  hit: number;
  cast: number;
  artists: string[];
}

export interface AwardView {
  /** Index into REACTIONS. */
  reaction: number;
  count: number;
  sketch: string;
  pid: string;
}

export interface ResultsView {
  cases: ClosedCase[];
  awards: AwardView[];
}

/** Only sent to the player it's about. */
export interface YouView {
  id: string;
  /** This round's suspect, as an index into `groups`. Missing for anyone who joined mid-round. */
  group?: number;
  /** The sketch this phone is drawing, or drew, this round. */
  sketch?: string;
  /** In 'memory' only. */
  memory?: { face: Face; photo: Photo };
  /** In a case: this player's vote. */
  vote?: number;
  /** In a case: the words this artist has picked, by sketch. */
  feelings?: Record<string, number>;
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

/** Part of a sketch. Pieces come in order, and piece 0 starts it afresh. */
export interface SketchMessage {
  t: 'sketch';
  id: string;
  piece: number;
  of: number;
  steps: SketchStep[];
}

export interface ReactMessage {
  t: 'react';
  pid: string;
  sketch: string;
  /** Index into REACTIONS. */
  e: number;
}

export interface KickedMessage {
  t: 'kicked';
}

export type MugshotServerMessage =
  | StateMessage
  | YouMessage
  | SketchMessage
  | ReactMessage
  | KickedMessage;

// ---------------------------------------------------------------- pages → game
// Type aliases rather than interfaces, so they fit the connection's Record<string, unknown>.

/** Sent on entering the game, and again after every reconnect. `pid` is a phone's rejoin key. */
export type HelloMessage =
  | { t: 'hello'; role: 'host' }
  | { t: 'hello'; role: 'player'; pid?: string | null; name?: string; avatar?: string };
export type JoinMessage = { t: 'join'; name: string; avatar: string };

/** Drawing. `n` is the step's index in the sketch, so a message out of step is ignored. */
export type LineMessage = { t: 'line'; id: string; n: number; c: string; w: number; p: number[] };
/** More points for the last line. */
export type MoreMessage = { t: 'more'; id: string; n: number; p: number[] };
export type FillMessage = {
  t: 'fill';
  id: string;
  n: number;
  c: string;
  x: number;
  y: number;
};
/** Undo back to the first `n` steps. */
export type UndoMessage = { t: 'undo'; id: string; n: number };
export type DoneMessage = { t: 'done'; id: string; done: boolean };

/** A voter picks a suspect, and can change their mind until they lock it in. */
export type VoteMessage = { t: 'vote'; case: string; suspect: number };
export type LockMessage = { t: 'lock'; case: string };
/** Anyone, to a sketch in the current case. */
export type ReactInput = { t: 'react'; sketch: string; e: number };
/** The case's artists, about one of its sketches. */
export type FeelMessage = { t: 'feel'; sketch: string; word: number };

/** Big screen, in the lobby. */
export type SettingsMessage = { t: 'settings'; settings: Partial<Settings> };
/** Big screen or VIP: start a match, from the lobby or the results. */
export type StartMessage = { t: 'start' };
/** Big screen: end this phase, or this step of a reveal, now. */
export type SkipMessage = { t: 'skip' };
/** Big screen, any time; VIP, from the results: back to the lobby, stopping any match. */
export type LobbyMessage = { t: 'lobby' };
export type KickMessage = { t: 'kick'; pid: string };

export type MugshotClientMessage =
  | HelloMessage
  | JoinMessage
  | LineMessage
  | MoreMessage
  | FillMessage
  | UndoMessage
  | DoneMessage
  | VoteMessage
  | LockMessage
  | ReactInput
  | FeelMessage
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
