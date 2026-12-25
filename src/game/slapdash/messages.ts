/*
 * Every message between Slapdash's game (game.ts) and its pages, in both directions.
 * Types only: nothing here ends up in a bundle.
 */

export type ModeId = 'rush' | 'echo' | 'elimination';

export interface Settings {
  mode: ModeId;
  /** How long a match of Rush lasts. */
  rushSeconds: number;
}

/**
 * lobby → intro → ready → countdown → play → results. In `intro` the big screen acts out how to play
 * while the phones say to look at it, until it ends or is skipped. In `ready` the phones go on the
 * table, and the game moves on only while every one of them has its start button held down.
 */
export type Phase = 'lobby' | 'intro' | 'ready' | 'countdown' | 'play' | 'results';

/**
 * Where a mode is within `play`.
 *
 * - Rush: always `go`.
 * - Echo: `intro` (get ready), `show` (the hops), `repeat`, then `pass` or `miss`.
 * - Elimination: `wait`, `flash`, then `out` (or `nobody`, if nobody tapped).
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
   * Rush: icons tapped. Echo: the longest run the team repeated. Elimination: fastest tap in ms.
   * 0 when there's none yet.
   */
  score: number;
  /** Elimination: the tap in the round just played, in ms. */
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
  /**
   * Echo: whose hop was just missed. It never says who's next: that's for the room to
   * work out.
   */
  turn: string | null;
  /** Echo: hops in this round's runs, and how many have been repeated so far. */
  length: number;
  done: number;
  /** Echo: the team's lives left. */
  lives: number;
  /** Elimination: who just went out. */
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
  /** Nobody to beat: one player on their own, or a team (Echo). */
  together: boolean;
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
  /** When the intro started, on the game's clock. The mode is the one in `settings`. */
  introAt?: number;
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
   * - `miss`: a red cross, on every pad at once when Echo's team gets one wrong.
   * - `fake`: a trick. It may have an icon (`look`), a colour (`tint`), both, or neither (white).
   */
  kind: 'icon' | 'out' | 'miss' | 'fake';
  /** Whose icon, as an index into LOOKS. */
  look: number | null;
  /** Fakes: whose colours, as an index into LOOKS. */
  tint: number | null;
}

/** What one phone shows. Sent to that phone only, whenever it changes. */
export interface PadMessage {
  t: 'pad';
  /** The whole phone is one pad, drawn from cells[0]. */
  whole: boolean;
  cells: [Cell | null, Cell | null];
  /** Echo: a tap flashes the pad, done by the phone at once. */
  press: boolean;
}

/** Rush: a player's new score, for the big screen. */
export interface ScoreMessage {
  t: 'score';
  id: string;
  score: number;
}

/** Echo: a pad's note, for the big screen to play as an icon hops or is tapped back. */
export interface NoteMessage {
  t: 'note';
  note: number;
}

export type SlapdashServerMessage =
  | StateMessage
  | PadMessage
  | ScoreMessage
  | NoteMessage
  /** This phone's private rejoin key, and what it's remembered by. */
  | { t: 'you'; pid: string; name: string; look: number }
  /** Echo: the tap on this pad was right, and this is whose icon was there. */
  | { t: 'right'; half: 0 | 1; look: number }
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
  /** Ends the intro early. */
  | { t: 'skip' }
  | { t: 'lobby' }
  | { t: 'kick'; pid: string };
