/*
 * Every message between Slapdash's game (game.ts) and its pages, in both directions.
 * Types only: nothing here ends up in a bundle.
 */

export type ModeId = 'rush' | 'echo' | 'last';

export interface Settings {
  mode: ModeId;
  /** How long a match of Rush lasts. */
  rushSeconds: number;
}

/**
 * lobby → ready → countdown → play → results. In `ready` the phones go on the table, and the game
 * moves on only while every one of them has its start button held down.
 */
export type Phase = 'lobby' | 'ready' | 'countdown' | 'play' | 'results';

/**
 * Where a mode is within `play`.
 *
 * - Rush: always `go`.
 * - Echo: `intro` (whose go it is), `show` (the hops), `repeat`, then `pass` or `miss`.
 * - Last one standing: `wait`, `flash`, then `out` (or `nobody`, if nobody tapped).
 * - Any: `paused`, when too few phones are left on the table to carry on.
 */
export type Stage =
  | 'go'
  | 'intro'
  | 'show'
  | 'repeat'
  | 'pass'
  | 'miss'
  | 'wait'
  | 'flash'
  | 'out'
  | 'nobody'
  | 'paused';

// ---------------------------------------------------------------- game → pages

export interface PlayerView {
  /** The public id. */
  id: string;
  name: string;
  /** Index into LOOKS. */
  look: number;
  connected: boolean;
  wins: number;
  /** Holding their phone's start button. */
  holding: boolean;
  /** Playing in the current match. Players who join mid-match wait for the next one. */
  inMatch: boolean;
  /** Knocked out of this match. */
  out: boolean;
  /**
   * Rush: icons tapped. Echo: the longest run repeated. Last one standing: fastest tap in ms.
   * 0 when there's none yet.
   */
  score: number;
  /** Last one standing: the tap in the round just played, in ms. */
  tapMs: number | null;
}

export interface MatchView {
  mode: ModeId;
  stage: Stage;
  /** When play starts, on the game's clock. */
  startsAt: number;
  /** Rush: when it ends. */
  endsAt: number | null;
  round: number;
  /** Echo: whose go it is. */
  turn: string | null;
  /** Echo: hops in this round's runs, and how many have been repeated on this go. */
  length: number;
  done: number;
  /** Last one standing: who just went out. */
  justOut: string[];
}

export interface Standing {
  id: string;
  /** From 1. Players who tie share a place. */
  place: number;
  score: number;
}

export interface ResultsView {
  mode: ModeId;
  solo: boolean;
  /** More than one when they tied; empty when nobody earned it. */
  winners: string[];
  standings: Standing[];
}

export interface StateMessage {
  t: 'state';
  now: number;
  phase: Phase;
  players: PlayerView[];
  settings: Settings;
  /** The player who can pick a mode and start from their phone. */
  vip: string | null;
  /** Public id of this phone's own player. */
  you: string | null;
  match?: MatchView;
  results?: ResultsView;
}

/** What's lit on one pad (half a phone, or a whole one). */
export interface Cell {
  /** Different every time a pad lights up, so a tap says which lighting it was aimed at. */
  n: number;
  /**
   * - `icon`: a player's look, to be tapped or watched.
   * - `out`: the look of a player who just went out.
   * - `fake`: a trick. It may have an icon (`look`), a colour (`tint`), both, or neither (white).
   */
  kind: 'icon' | 'out' | 'fake';
  /** Whose icon, as an index into LOOKS. */
  look: number | null;
  /** Fakes: whose colours, as an index into LOOKS. */
  tint: number | null;
  /** The note to play as it lights up. */
  note: number | null;
}

/** What one phone shows. Sent to that phone only, whenever it changes. */
export interface PadMessage {
  t: 'pad';
  /** The whole phone is one pad, drawn from cells[0]. */
  whole: boolean;
  cells: [Cell | null, Cell | null];
  /** Echo: what a tap on each pad looks and sounds like, drawn by the phone at once. */
  press: { look: number; notes: [number, number] } | null;
}

/** Rush: a player's new score, for the big screen. */
export interface ScoreMessage {
  t: 'score';
  id: string;
  score: number;
}

export type SlapdashServerMessage =
  | StateMessage
  | PadMessage
  | ScoreMessage
  /** This phone's private rejoin key, and what it's remembered by. */
  | { t: 'you'; pid: string; name: string; look: number }
  /** Echo: the tap on this pad was wrong. */
  | { t: 'wrong'; half: 0 | 1 }
  | { t: 'kicked' };

// ---------------------------------------------------------------- pages → game

export type SlapdashClientMessage =
  | { t: 'hello'; pid?: string | null; name?: string; look?: number }
  | { t: 'join'; name: string; look?: number }
  /** The start button went down or up. */
  | { t: 'hold'; on: boolean }
  /** The phone's page was shown or hidden (it locked, or another app is up). */
  | { t: 'awake'; on: boolean }
  /** A tap on a pad: the `n` lit there (0 for a dark pad), and the ms it had been lit. */
  | { t: 'tap'; half: number; n: number; ms: number }
  | { t: 'settings'; settings: Partial<Settings> }
  | { t: 'start' }
  | { t: 'lobby' }
  | { t: 'kick'; pid: string };
