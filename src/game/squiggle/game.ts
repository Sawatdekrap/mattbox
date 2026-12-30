import { Deck } from './deck';
import { isRight } from './guess';
import type {
  DrawingView,
  LogEntry,
  MatchView,
  Phase,
  PlayerView,
  RankView,
  ResultsView,
  Settings,
  SquiggleClientMessage,
  SquiggleServerMessage,
  StateMessage,
  TurnView,
  Unchecked,
  YouView,
} from './messages';
import {
  AVATARS,
  BLANK,
  LEVEL_NAMES,
  MAX_GUESS,
  PICK_MS,
  REACTIONS,
  REVEAL_MS,
  RISING,
  ROUND_OPTIONS,
  SECONDS_OPTIONS,
} from './shared';
import type { PartyClient, PartyGame } from '../party';
import { PARTY_KINDS } from '../protocol';
import { STATE_GAP_MS, StateBatch } from '../stateBatch';
import { randomHex, randomInt } from '../random';
import { piecesOf, Sketch } from '../sketch/sketch';
import { unref } from '../timers';

export type { Phase, Settings } from './messages';

export const COLORS = [
  '#FF5DA2',
  '#FFC93C',
  '#34E0A1',
  '#FF8A3D',
  '#4DD8FF',
  '#B5F23D',
  '#C9A7FF',
  '#FF5A4E',
  '#00C2A8',
  '#FFB3D9',
  '#F4F4F4',
  '#E8B04B',
];

export const DEFAULT_SETTINGS: Settings = { rounds: 2, seconds: 60, level: 1 };
/** With more players than this, a match is one round unless the host says otherwise. */
const BIG_GROUP = 8;

/** With any fewer, nobody would be left to guess. */
const { minPlayers: MIN_PLAYERS } = PARTY_KINDS.squiggle;

/** Words the drawer picks from. */
const OPTIONS = 3;
/** Guesses sent right on the bell still count. */
const GRACE_MS = 700;
/** A beat after everyone's got it, rather than cutting straight away. */
const ALL_GOT_MS = 900;
/** How long a drawer who drops out has to come back. */
export const DRAWER_GRACE_MS = 10_000;
/** When a letter fills in, as a share of the drawing time. */
const HINTS_AT: readonly number[] = [0.5, 0.75];

/** The most recent guesses kept for a big screen that reloads. */
const LOG_LENGTH = 30;

/** Players who vanish from the lobby are dropped after this long. */
const LOBBY_GHOST_MS = 90_000;
const PRUNE_EVERY_MS = 10_000;
/** Reactions, and guesses, from one player come at most this often. */
const REACT_EVERY_MS = 300;
const GUESS_EVERY_MS = 250;

interface Player {
  /** Public: every client sees it. */
  id: string;
  /** Private to the player's own phone, which sends it back to rejoin after a reconnect. */
  key: string;
  name: string;
  avatar: string;
  color: string;
  order: number;
  connected: boolean;
  leftAt: number;
  lastReact: number;
  lastGuess: number;
}

/** One player's go at drawing. */
interface Turn {
  id: string;
  drawer: string;
  options: string[];
  /** An entry from the word list, once it's picked. */
  entry: string;
  sketch: Sketch;
  /** The word, letter by letter, with BLANK for each still hidden. */
  blanks: string[];
  /** When letters fill in. */
  hints: number[];
  /** Who's got it, in order, and what they earned. */
  got: Map<string, number>;
  log: LogEntry[];
  likes: number;
  /** When the drawer dropped out, if they're away. */
  awayAt: number | null;
  /** When everyone had got it. */
  doneAt: number | null;
  drawerGain: number;
  /** How many could have got it. Set at the end. */
  of: number;
  dropped: boolean;
}

/** A finished drawing, for the results. */
interface Drawing extends DrawingView {
  sketch: Sketch;
}

interface Match {
  id: string;
  round: number;
  /** Everyone in the match, in drawing order. */
  order: string[];
  /** Who's still to draw this round. */
  queue: string[];
  /** Who's had their turn put back this round after dropping out. */
  retried: Set<string>;
  scores: Map<string, number>;
  turn: Turn;
  endsAt: number;
  drawings: Drawing[];
}

type ClientMessageType = SquiggleClientMessage['t'];
type Incoming<T extends ClientMessageType> = Unchecked<Extract<SquiggleClientMessage, { t: T }>>;

interface ClientState {
  /** Has said hello, so it gets state updates. */
  ready: boolean;
  playerId: string | null;
}

interface Sender {
  client: PartyClient;
  state: ClientState;
  player: Player | undefined;
  isHost: boolean;
  /** The big screen, or the VIP: the player who can start matches from their phone. */
  isBoss: boolean;
}

export interface SquiggleOptions {
  /** Called when players join or are removed, so the lobby's player count stays current. */
  onPlayersChanged?: () => void;
}

function cleanName(name: unknown): string {
  const clean = (typeof name === 'string' ? name : '')
    .replaceAll(/[\p{Cc}<>]/gu, '')
    .trim()
    .slice(0, 16);
  return clean || 'Mystery guest';
}

const isAvatar = (value: unknown): value is string =>
  typeof value === 'string' && AVATARS.includes(value);

/** Whether a value from a page is an index into a list this long. */
const isIndex = (value: unknown, length: number): value is number =>
  typeof value === 'number' && Number.isInteger(value) && value >= 0 && value < length;

const newId = () => randomHex(8);

const isOption = (value: unknown, options: readonly number[]): value is number =>
  typeof value === 'number' && options.includes(value);

/** The word itself, without anything else the entry takes. */
const wordOf = (entry: string): string => entry.split('|')[0];

/** What the next player to get it earns, after `before` others: 100, 90, 80… and never under 50. */
export const guessPoints = (before: number): number => Math.max(50, 100 - before * 10);

/** What the drawer earns: the share of the room that got it, out of 100. */
export const drawerPoints = (got: number, of: number): number =>
  of > 0 ? Math.round((got / of) * 100) : 0;

/** How many letters are given away: up to two, and never more than a third of the word. */
export const hintCount = (word: string): number =>
  Math.min(HINTS_AT.length, Math.floor([...word].filter(isLetter).length / 3));

function isLetter(char: string): boolean {
  return /[\p{L}\p{N}]/u.test(char);
}

function shuffle<T>(items: readonly T[]): T[] {
  const out = [...items];
  for (let i = out.length - 1; i > 0; i -= 1) {
    const j = randomInt(i + 1);
    [out[i], out[j]] = [out[j], out[i]];
  }
  return out;
}

/**
 * Squiggle: draw and guess. Players take turns to draw a word on their phone, which the big screen
 * shows as they draw it, while everyone else types guesses on theirs. The sooner you get it the more
 * you earn, and the drawer earns by how many get it.
 *
 * The word is secret until the reveal: only the drawer, and players who've already got it, are sent
 * it. Every wrong guess goes up for the room to see, however close.
 */
export class SquiggleGame implements PartyGame {
  phase: Phase = 'lobby';
  settings: Settings = { ...DEFAULT_SETTINGS };
  match: Match | null = null;
  results: ResultsView | null = null;
  readonly players = new Map<string, Player>();
  protected readonly deck: Deck = new Deck();
  /** Whether the host has picked how many rounds. Until then it depends on the players. */
  private roundsPicked = false;
  /** Rejoin keys of players the big screen kicked. They can only come back by joining again. */
  private readonly kicked = new Set<string>();
  private readonly clients = new Map<PartyClient, ClientState>();
  private readonly onPlayersChanged: () => void;
  private timer?: ReturnType<typeof setTimeout>;
  private readonly pruner: ReturnType<typeof setTimeout>;
  private order = 0;

  private readonly states = new StateBatch(
    () => this.sendStates(),
    () => this.stateGapMs
  );
  /** Tests turn batching off by overriding this. */
  protected readonly stateGapMs: number = STATE_GAP_MS;

  constructor({ onPlayersChanged = () => {} }: SquiggleOptions = {}) {
    this.onPlayersChanged = onPlayersChanged;
    this.pruner = setInterval(() => this.pruneLobby(), PRUNE_EVERY_MS);
    unref(this.pruner);
  }

  get playerCount(): number {
    return this.players.size;
  }

  // ---------------------------------------------------------------- plumbing

  connect(client: PartyClient): void {
    this.clients.set(client, { ready: false, playerId: null });
  }

  disconnect(client: PartyClient): void {
    const state = this.clients.get(client);
    this.clients.delete(client);
    const player = state?.playerId ? this.players.get(state.playerId) : undefined;
    if (player && !this.isOnline(player.id)) {
      player.connected = false;
      player.leftAt = this.now();
      const turn = this.match?.turn;
      if (turn?.drawer === player.id) turn.awayAt = this.now();
      this.broadcastState();
      // They may have been the last one everyone was waiting for.
      this.runTurn();
    }
  }

  stop(): void {
    this.states.stop();
    this.cancelScheduled();
    clearInterval(this.pruner);
  }

  handle(client: PartyClient, message: Record<string, unknown>): void {
    const state = this.clients.get(client);
    if (!state || typeof message.t !== 'string') return;
    const player = state.playerId ? this.players.get(state.playerId) : undefined;
    const isHost = client.role === 'host';
    const sender: Sender = {
      client,
      state,
      player,
      isHost,
      isBoss: isHost || (player !== undefined && player.id === this.vipId()),
    };
    if (!Object.hasOwn(this.handlers, message.t)) return;
    const type = message.t as ClientMessageType;
    (this.handlers[type] as (from: Sender, message: Incoming<typeof type>) => void)(
      sender,
      message
    );
  }

  /** What each message does, and who may send it. */
  private readonly handlers: {
    [T in ClientMessageType]: (from: Sender, message: Incoming<T>) => void;
  } = {
    hello: (from, message) => this.onHello(from.client, from.state, message),
    join: (from, message) => !from.isHost && this.onJoin(from.client, from.state, message),
    seen: (from, message) => from.isHost && this.onSeen(message),
    pick: (from, message) => from.player && this.onPick(from.player, message),
    line: (from, m) => {
      const turn = this.drawing(from, m.id);
      if (turn?.sketch.line(m.n, m.c, m.w, m.p)) this.sendStep(turn);
    },
    fill: (from, m) => {
      const turn = this.drawing(from, m.id);
      if (turn?.sketch.fill(m.n, m.c, m.x, m.y)) this.sendStep(turn);
    },
    more: (from, m) => {
      const turn = this.drawing(from, m.id);
      if (!turn?.sketch.more(m.n, m.p)) return;
      const line = turn.sketch.steps.at(-1);
      if (line?.k !== 'line') return;
      const more = line.p.slice(-(m.p as number[]).length);
      this.toHosts({ t: 'draw', id: turn.id, n: turn.sketch.steps.length - 1, more });
    },
    undo: (from, m) => {
      const turn = this.drawing(from, m.id);
      if (!turn?.sketch.undoTo(m.n)) return;
      this.toHosts({ t: 'draw', id: turn.id, undo: turn.sketch.steps.length });
    },
    guess: (from, message) => from.player && this.onGuess(from.client, from.player, message),
    react: (from, message) => from.player && this.onReact(from.player, message),
    settings: (from, message) =>
      from.isHost && this.phase === 'lobby' && this.updateSettings(message.settings),
    start: from => from.isBoss && this.startMatch(),
    skip: from => from.isHost && this.skip(),
    lobby: from => (from.isHost || (from.isBoss && this.phase === 'results')) && this.toLobby(),
    kick: (from, message) =>
      from.isHost && typeof message.pid === 'string' && this.kick(message.pid),
  };

  /** Runs fn after ms, replacing whatever was scheduled. Tests drive time by overriding this. */
  protected schedule(ms: number, fn: () => void): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(fn, Math.max(0, ms));
  }

  protected cancelScheduled(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  /** The time now. Tests move it by overriding this. */
  protected now(): number {
    return Date.now();
  }

  private send(client: PartyClient, message: SquiggleServerMessage): void {
    client.send(message);
  }

  private toHosts(message: SquiggleServerMessage): void {
    for (const [client, state] of this.clients) {
      if (state.ready && client.role === 'host') client.send(message);
    }
  }

  private isOnline(playerId: string): boolean {
    for (const state of this.clients.values()) if (state.playerId === playerId) return true;
    return false;
  }

  private connected(): Player[] {
    return [...this.players.values()].filter(player => player.connected);
  }

  // ---------------------------------------------------------------- players

  private onHello(client: PartyClient, state: ClientState, message: Incoming<'hello'>): void {
    state.ready = true;
    if (client.role === 'host') {
      this.sendState(client);
      this.sendSketches(client);
      const turn = this.match?.turn;
      if (turn) this.send(client, { t: 'log', turn: turn.id, entries: [...turn.log], all: true });
      return;
    }
    const key = typeof message.pid === 'string' ? message.pid : undefined;
    if (key && this.kicked.has(key)) {
      this.send(client, { t: 'kicked' });
      this.sendState(client);
      return;
    }
    let player = key ? this.playerByKey(key) : undefined;
    // A phone from an earlier game, or one that was pruned: quietly re-create it from its memory.
    if (!player && typeof message.name === 'string' && message.name.trim()) {
      player = this.addPlayer(key, message.name, message.avatar);
    }
    if (player) this.attach(client, state, player);
    else this.sendState(client);
  }

  private onJoin(client: PartyClient, state: ClientState, message: Incoming<'join'>): void {
    state.ready = true;
    let player = state.playerId ? this.players.get(state.playerId) : undefined;
    if (player) {
      player.name = cleanName(message.name);
      if (isAvatar(message.avatar)) player.avatar = message.avatar;
    } else {
      player = this.addPlayer(undefined, message.name, message.avatar);
    }
    this.attach(client, state, player);
  }

  private attach(client: PartyClient, state: ClientState, player: Player): void {
    state.playerId = player.id;
    player.connected = true;
    const { match } = this;
    // New to the match, or away when it started: they draw later in the round.
    if (match && this.phase !== 'results' && !match.order.includes(player.id)) {
      match.order.push(player.id);
      match.queue.push(player.id);
    }
    if (match?.turn.drawer === player.id) match.turn.awayAt = null;
    this.send(client, { t: 'you', pid: player.key, name: player.name, avatar: player.avatar });
    // They're waiting to see this, and it has to come before their sketch, if they have one.
    if (!this.broadcastState()) this.sendState(client);
    this.sendSketches(client, player.id);
    this.runTurn();
  }

  private playerByKey(key: string): Player | undefined {
    for (const player of this.players.values()) if (player.key === key) return player;
    return undefined;
  }

  private addPlayer(key: string | undefined, name: unknown, avatar: unknown): Player {
    const used = new Set([...this.players.values()].map(p => p.color));
    const player: Player = {
      id: newId(),
      key: key && /^[a-z0-9]{6,32}$/i.test(key) && !this.playerByKey(key) ? key : newId(),
      name: cleanName(name),
      avatar: isAvatar(avatar) ? avatar : AVATARS[this.order % AVATARS.length],
      color: COLORS.find(color => !used.has(color)) ?? COLORS[this.order % COLORS.length],
      order: ++this.order,
      connected: true,
      leftAt: 0,
      lastReact: 0,
      lastGuess: 0,
    };
    this.players.set(player.id, player);
    this.onPlayersChanged();
    return player;
  }

  private kick(playerId: string): void {
    const player = this.players.get(playerId);
    if (!player) return;
    this.players.delete(playerId);
    this.kicked.add(player.key);
    for (const [client, state] of this.clients) {
      if (state.playerId === playerId) {
        state.playerId = null;
        this.send(client, { t: 'kicked' });
      }
    }
    this.onPlayersChanged();
    const { match } = this;
    if (match) {
      match.order = match.order.filter(id => id !== playerId);
      match.queue = match.queue.filter(id => id !== playerId);
      match.drawings = match.drawings.filter(drawing => drawing.pid !== playerId);
      match.scores.delete(playerId);
      match.turn.got.delete(playerId);
      const theirTurn = match.turn.drawer === playerId;
      if (theirTurn && (this.phase === 'pick' || this.phase === 'draw')) return this.nextTurn();
    }
    this.broadcastState();
    this.runTurn();
  }

  private pruneLobby(): void {
    if (this.phase !== 'lobby') return;
    const cutoff = this.now() - LOBBY_GHOST_MS;
    let changed = false;
    for (const player of this.players.values()) {
      if (!player.connected && player.leftAt < cutoff) {
        this.players.delete(player.id);
        changed = true;
      }
    }
    if (changed) {
      this.onPlayersChanged();
      this.broadcastState();
    }
  }

  /** The longest-standing connected player, who can start matches from their phone. */
  private vipId(): string | null {
    let vip: Player | undefined;
    for (const player of this.connected()) if (!vip || player.order < vip.order) vip = player;
    return vip?.id ?? null;
  }

  private updateSettings(input: unknown): void {
    if (typeof input !== 'object' || input === null) return;
    const { rounds, seconds, level } = input as Record<string, unknown>;
    const next = { ...this.settings };
    if (isOption(rounds, ROUND_OPTIONS)) {
      next.rounds = rounds;
      this.roundsPicked = true;
    }
    if (isOption(seconds, SECONDS_OPTIONS)) next.seconds = seconds;
    if (isIndex(level, LEVEL_NAMES.length + 1)) next.level = level;
    this.settings = next;
    this.broadcastState();
  }

  /** Fewer rounds for a big group, until the host picks. */
  private suitRounds(): void {
    if (this.phase !== 'lobby' || this.roundsPicked) return;
    const rounds = this.players.size > BIG_GROUP ? 1 : DEFAULT_SETTINGS.rounds;
    if (rounds !== this.settings.rounds) this.settings = { ...this.settings, rounds };
  }

  private onSeen(message: Incoming<'seen'>): void {
    if (!isIndex(message.level, LEVEL_NAMES.length) || !Array.isArray(message.words)) return;
    this.deck.remember(
      message.level,
      message.words.filter((word: unknown) => typeof word === 'string')
    );
  }

  // ---------------------------------------------------------------- the match

  private skip(): void {
    if (this.phase === 'pick') this.endPick();
    else if (this.phase === 'draw') this.endTurn(false);
    else if (this.phase === 'reveal') this.nextTurn();
  }

  private startMatch(): void {
    if (this.phase !== 'lobby' && this.phase !== 'results') return;
    const players = this.connected();
    if (players.length < MIN_PLAYERS) return;
    this.suitRounds();
    this.results = null;
    const order = shuffle(players.map(player => player.id));
    this.match = {
      id: newId(),
      round: 1,
      order,
      queue: [...order],
      retried: new Set(),
      scores: new Map(),
      turn: this.newTurn('', []),
      endsAt: 0,
      drawings: [],
    };
    this.nextTurn();
  }

  private levelOf(round: number): number {
    return this.settings.level === RISING ? round : this.settings.level;
  }

  private newTurn(drawer: string, options: string[]): Turn {
    return {
      id: newId(),
      drawer,
      options,
      entry: '',
      sketch: new Sketch(),
      blanks: [],
      hints: [],
      got: new Map(),
      log: [],
      likes: 0,
      awayAt: null,
      doneAt: null,
      drawerGain: 0,
      of: 0,
      dropped: false,
    };
  }

  /** On to the next player who's here and hasn't drawn this round, the next round, or the results. */
  private nextTurn(): void {
    const match = this.match!;
    this.cancelScheduled();
    if (this.connected().length < MIN_PLAYERS) return this.finishMatch();
    const here = (id: string) => this.players.get(id)?.connected === true;
    // Anyone away keeps their place until they're all that's left of the round.
    let next = match.queue.find(here);
    if (next === undefined) {
      if (match.round >= this.settings.rounds) return this.finishMatch();
      match.round += 1;
      match.queue = [...match.order];
      match.retried.clear();
      next = match.queue.find(here)!;
    }
    match.queue.splice(match.queue.indexOf(next), 1);
    const level = this.levelOf(match.round) - 1;
    const options = this.deck.deal(level, OPTIONS);
    this.toHosts({ t: 'dealt', level, words: options });
    match.turn = this.newTurn(next, options);
    this.phase = 'pick';
    match.endsAt = this.now() + PICK_MS;
    this.schedule(PICK_MS, () => this.endPick());
    this.broadcastState();
  }

  private onPick(player: Player, message: Incoming<'pick'>): void {
    const turn = this.match?.turn;
    if (this.phase !== 'pick' || turn?.drawer !== player.id || message.turn !== turn.id) return;
    if (isIndex(message.i, turn.options.length)) this.startDrawing(turn.options[message.i]);
  }

  /** They didn't pick, so pick for them, unless they've gone. */
  private endPick(): void {
    const { turn } = this.match!;
    if (this.players.get(turn.drawer)?.connected) {
      return this.startDrawing(turn.options[randomInt(turn.options.length)]);
    }
    this.putBack(turn.drawer);
    this.nextTurn();
  }

  /** Gives a drawer who dropped out another go at the end of the round, once. */
  private putBack(playerId: string): void {
    const match = this.match!;
    if (match.retried.has(playerId)) return;
    match.retried.add(playerId);
    match.queue.push(playerId);
  }

  private startDrawing(entry: string): void {
    const match = this.match!;
    const { turn } = match;
    const word = wordOf(entry);
    const ms = this.settings.seconds * 1000;
    turn.entry = entry;
    turn.blanks = [...word].map(char => (isLetter(char) ? BLANK : char));
    turn.hints = HINTS_AT.slice(0, hintCount(word)).map(share => this.now() + ms * share);
    this.phase = 'draw';
    match.endsAt = this.now() + ms;
    this.broadcastState();
    this.runTurn();
  }

  /** Everyone here who's guessing. */
  private guessers(): Player[] {
    return this.connected().filter(player => player.id !== this.match?.turn.drawer);
  }

  /**
   * Does whatever's due in the drawing (a hint, or the end of it), then sets a timer for what's
   * next. Call it whenever something happens that could end the drawing sooner or later.
   */
  private runTurn(): void {
    if (this.phase !== 'draw') return;
    const match = this.match!;
    const { turn } = match;
    const now = this.now();
    const all = turn.got.size > 0 && this.guessers().every(player => turn.got.has(player.id));
    // Someone joining or coming back in that last beat gets the rest of the time.
    turn.doneAt = all ? (turn.doneAt ?? now) : null;
    const goneAt = turn.awayAt === null ? Infinity : turn.awayAt + DRAWER_GRACE_MS;
    const doneAt = turn.doneAt === null ? Infinity : turn.doneAt + ALL_GOT_MS;
    const end = Math.min(match.endsAt + GRACE_MS, goneAt, doneAt);
    if (now >= end) return this.endTurn(end === goneAt);
    let hinted = false;
    while (turn.hints.length && now >= turn.hints[0]) {
      turn.hints.shift();
      this.giveLetter(turn);
      hinted = true;
    }
    if (hinted) this.broadcastState();
    this.schedule(Math.min(end, turn.hints[0] ?? Infinity) - now, () => this.runTurn());
  }

  private giveLetter(turn: Turn): void {
    const hidden = [...turn.blanks.keys()].filter(i => turn.blanks[i] === BLANK);
    if (!hidden.length) return;
    const at = hidden[randomInt(hidden.length)];
    turn.blanks[at] = [...wordOf(turn.entry)][at];
  }

  /** The sketch a drawing message is for: the drawer's own, while there's time to draw. */
  private drawing(from: Sender, id: unknown): Turn | undefined {
    const turn = this.match?.turn;
    if (this.phase !== 'draw' || !from.player || turn?.drawer !== from.player.id) return undefined;
    return turn.id === id ? turn : undefined;
  }

  private sendStep(turn: Turn): void {
    const { steps } = turn.sketch;
    this.toHosts({ t: 'draw', id: turn.id, n: steps.length - 1, step: steps.at(-1)! });
  }

  private onGuess(client: PartyClient, player: Player, message: Incoming<'guess'>): void {
    const match = this.match;
    if (this.phase !== 'draw' || !match || message.turn !== match.turn.id) return;
    const { turn } = match;
    if (player.id === turn.drawer || turn.got.has(player.id)) return;
    if (typeof message.text !== 'string') return;
    const text = message.text
      .slice(0, MAX_GUESS)
      .replaceAll(/[\p{C}\s]+/gu, ' ')
      .trim();
    const now = this.now();
    if (!text || now - player.lastGuess < GUESS_EVERY_MS) return;
    player.lastGuess = now;
    if (!isRight(text, turn.entry)) {
      this.send(client, { t: 'said', turn: turn.id, text });
      return this.log(turn, { pid: player.id, text });
    }
    turn.got.set(player.id, guessPoints(turn.got.size));
    this.log(turn, { pid: player.id });
    this.broadcastState();
    this.runTurn();
  }

  private log(turn: Turn, entry: LogEntry): void {
    turn.log.push(entry);
    if (turn.log.length > LOG_LENGTH) turn.log.shift();
    this.toHosts({ t: 'log', turn: turn.id, entries: [entry], all: false });
  }

  private onReact(player: Player, message: Incoming<'react'>): void {
    const turn = this.match?.turn;
    if (!turn || player.id === turn.drawer || !isIndex(message.e, REACTIONS.length)) return;
    // Before then, a reaction could be a hint.
    if (this.phase !== 'reveal' && !(this.phase === 'draw' && turn.got.has(player.id))) return;
    const now = this.now();
    if (now - player.lastReact < REACT_EVERY_MS) return;
    player.lastReact = now;
    turn.likes += 1;
    const drawing = this.match!.drawings.find(({ id }) => id === turn.id);
    if (drawing) drawing.likes = turn.likes;
    this.toHosts({ t: 'react', pid: player.id, e: message.e });
  }

  /** The word's shown and the points land. A drawing nobody got before its drawer left is void. */
  private endTurn(gone: boolean): void {
    const match = this.match!;
    const { turn } = match;
    const got = turn.got.size;
    turn.of = new Set([...turn.got.keys(), ...this.guessers().map(player => player.id)]).size;
    if (gone && !got) {
      turn.dropped = true;
      this.putBack(turn.drawer);
    } else {
      turn.drawerGain = drawerPoints(got, turn.of);
      for (const [id, points] of [...turn.got, [turn.drawer, turn.drawerGain] as const]) {
        match.scores.set(id, (match.scores.get(id) ?? 0) + points);
      }
      if (turn.sketch.steps.length) {
        match.drawings.push({
          id: turn.id,
          pid: turn.drawer,
          word: wordOf(turn.entry),
          got,
          of: turn.of,
          likes: turn.likes,
          sketch: turn.sketch,
        });
      }
    }
    this.phase = 'reveal';
    match.endsAt = this.now() + REVEAL_MS;
    this.schedule(REVEAL_MS, () => this.nextTurn());
    this.broadcastState();
  }

  private finishMatch(): void {
    const match = this.match!;
    this.cancelScheduled();
    this.phase = 'results';
    const best = Math.max(0, ...match.drawings.map(drawing => drawing.likes));
    this.results = {
      ranking: this.ranking(match),
      drawings: match.drawings.map(({ id, pid, word, got, of, likes }) => ({
        id,
        pid,
        word,
        got,
        of,
        likes,
      })),
      ...(best > 0 && {
        favourite: match.drawings.find(drawing => drawing.likes === best)!.id,
      }),
    };
    this.broadcastState();
  }

  private ranking(match: Match): RankView[] {
    const scored = match.order
      .map(pid => ({ pid, score: match.scores.get(pid) ?? 0 }))
      .sort((a, b) => b.score - a.score);
    return scored.map(({ pid, score }) => ({
      pid,
      score,
      place: scored.findIndex(other => other.score === score) + 1,
    }));
  }

  private toLobby(): void {
    this.cancelScheduled();
    this.phase = 'lobby';
    this.match = null;
    this.results = null;
    this.pruneLobby();
    this.broadcastState();
  }

  // ---------------------------------------------------------------- views

  /**
   * Sends the drawings this client should have now: the turn's to a big screen, or to its drawer
   * (their phone may have reloaded), and all of them to a big screen that reloads on the results.
   */
  private sendSketches(client: PartyClient, playerId?: string): void {
    const match = this.match;
    if (!match) return;
    const { turn } = match;
    const isHost = client.role === 'host';
    let sketches: { id: string; sketch: Sketch }[] = [];
    if (this.phase === 'results') sketches = isHost ? match.drawings : [];
    else if (isHost || (this.phase === 'draw' && playerId === turn.drawer)) sketches = [turn];
    for (const { id, sketch } of sketches) {
      const pieces = piecesOf(sketch.steps);
      pieces.forEach((steps, piece) =>
        this.send(client, { t: 'sketch', id, piece, of: pieces.length, steps })
      );
    }
  }

  private playerViews(): PlayerView[] {
    const { match } = this;
    const live = this.phase === 'draw' || this.phase === 'reveal' ? match?.turn : undefined;
    return [...this.players.values()]
      .sort((a, b) => a.order - b.order)
      .map(({ id, name, avatar, color, connected }) => ({
        id,
        name,
        avatar,
        color,
        connected,
        score: match?.scores.get(id) ?? 0,
        got: live?.got.has(id) === true,
        gain: live ? (live.drawer === id ? live.drawerGain : (live.got.get(id) ?? 0)) : 0,
      }));
  }

  private turnView(turn: Turn): TurnView {
    const view: TurnView = { id: turn.id, drawer: turn.drawer };
    if (this.phase === 'draw') view.blanks = turn.blanks.join('');
    if (this.phase === 'reveal') {
      view.word = wordOf(turn.entry);
      view.got = turn.got.size;
      view.of = turn.of;
      if (turn.dropped) view.dropped = true;
    }
    return view;
  }

  private matchView(match: Match): MatchView {
    const next = match.queue.find(id => this.players.get(id)?.connected);
    return {
      id: match.id,
      round: match.round,
      rounds: this.settings.rounds,
      level: this.levelOf(match.round),
      endsAt: match.endsAt,
      turn: this.turnView(match.turn),
      ...(next !== undefined && { next }),
    };
  }

  private youView(playerId: string): YouView {
    const view: YouView = { id: playerId };
    const turn = this.match?.turn;
    if (!turn) return view;
    const isDrawer = turn.drawer === playerId;
    if (this.phase === 'pick' && isDrawer) view.options = turn.options.map(wordOf);
    if (this.phase === 'draw' && (isDrawer || turn.got.has(playerId))) {
      view.word = wordOf(turn.entry);
    }
    return view;
  }

  private stateBase(): StateMessage {
    this.suitRounds();
    return {
      t: 'state',
      now: this.now(),
      phase: this.phase,
      settings: this.settings,
      players: this.playerViews(),
      vip: this.vipId(),
      ...(this.match && this.phase !== 'results' && { match: this.matchView(this.match) }),
      ...(this.results && { results: this.results }),
    };
  }

  private sendState(client: PartyClient, base = this.stateBase()): void {
    const playerId = this.clients.get(client)?.playerId;
    if (playerId && this.players.has(playerId)) {
      this.send(client, { ...base, you: this.youView(playerId) });
    } else {
      this.send(client, base);
    }
  }

  /** Tells everyone the state, at once or very soon (see StateBatch). Returns whether it was at once. */
  private broadcastState(): boolean {
    return this.states.update(`${this.phase} ${this.match?.turn.id}`);
  }

  private sendStates(): void {
    const base = this.stateBase();
    for (const [client, state] of this.clients) if (state.ready) this.sendState(client, base);
  }
}
