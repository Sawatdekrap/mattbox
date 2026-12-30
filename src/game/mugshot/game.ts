import { dealLineup, LEVELS, photoFace, shuffle } from './faces';
import type { Lineup } from './faces';
import type {
  AwardView,
  CaseView,
  ClosedCase,
  FeelingView,
  MatchView,
  MugshotClientMessage,
  MugshotServerMessage,
  Phase,
  PlayerView,
  ResultsView,
  RevealStep,
  Settings,
  StateMessage,
  Unchecked,
  YouView,
} from './messages';
import { pickPhotos } from './photos';
import type { Photo } from './photos';
import {
  AVATARS,
  FEELINGS,
  MEMORY_MS,
  REACTIONS,
  RISING,
  ROUND_OPTIONS,
  SKETCH_MS,
  VOTE_MS,
} from './shared';
import type { PartyClient, PartyGame } from '../party';
import { PARTY_KINDS } from '../protocol';
import { STATE_GAP_MS, StateBatch } from '../stateBatch';
import { randomHex } from '../random';
import type { SketchMessage } from '../sketch/shared';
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

export const DEFAULT_SETTINGS: Settings = { rounds: 3, level: RISING };

/** With any fewer, nobody would be left to vote. */
const { minPlayers: MIN_PLAYERS } = PARTY_KINDS.mugshot;

/** Longer the first time, to read how it works. */
const FIRST_BRIEF_MS = 9000;
const BRIEF_MS = 5000;
/** Sketches and votes sent right on the bell still count. */
const GRACE_MS = 700;
/** A beat after everyone's finished, rather than cutting straight away. */
const ALL_DONE_MS = 900;
const GALLERY_MS = 6000;
const GALLERY_PER_SKETCH_MS = 1500;

/** Players who vanish from the lobby are dropped after this long. */
const LOBBY_GHOST_MS = 90_000;
const PRUNE_EVERY_MS = 10_000;
/** Reactions from one player come at most this often. */
const REACT_EVERY_MS = 300;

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
}

/** One artist's part in a case: what they remember, and what they drew. */
interface Artist {
  pid: string;
  sketchId: string;
  photo: Photo;
  sketch: Sketch;
  done: boolean;
  /** How many of each reaction, in REACTIONS order. */
  reactions: number[];
}

/** One suspect in a round, and the group who saw them. */
interface Case {
  id: string;
  lineup: Lineup;
  artists: Artist[];
  votes: Map<string, number>;
  locked: Set<string>;
  /** By artist, then sketch: an index into FEELINGS. */
  feelings: Map<string, Record<string, number>>;
}

interface Match {
  id: string;
  round: number;
  cases: Case[];
  /** The index of the case being voted on or revealed. */
  current: number;
  step: RevealStep;
  endsAt: number;
  closed: ClosedCase[];
  /** Every sketch with a reaction, for the awards. */
  reacted: Artist[];
}

type ClientMessageType = MugshotClientMessage['t'];
type Incoming<T extends ClientMessageType> = Unchecked<Extract<MugshotClientMessage, { t: T }>>;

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

export interface MugshotOptions {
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

/**
 * How many suspects a round has: two to four artists each where there are enough players, and few
 * enough that the votes don't drag.
 */
export function groupCount(players: number): number {
  if (players <= 3) return players;
  if (players <= 5) return 2;
  if (players <= 8) return 3;
  if (players <= 12) return 4;
  if (players <= 18) return 5;
  return 6;
}

/** More than half of the votes catches the suspect. A tie, or no votes, and they get away. */
export const isCaught = (hit: number, cast: number): boolean => hit * 2 > cast;

/**
 * Mugshot: a police sketch game. The players split into groups, one for each suspect. Each player
 * gets a glimpse of their group's suspect, half hidden, then has a minute to draw them from memory.
 * Then, one suspect at a time, everyone else looks through the sketches on their phones and picks
 * the culprit from a lineup of six on the big screen.
 *
 * The game deals the lineups and memories, collects the sketches as they're drawn, and counts the
 * votes. Who did it is secret until the reveal: a page is only told once the votes are in.
 */
export class MugshotGame implements PartyGame {
  phase: Phase = 'lobby';
  settings: Settings = { ...DEFAULT_SETTINGS };
  match: Match | null = null;
  results: ResultsView | null = null;
  readonly players = new Map<string, Player>();
  /** Rejoin keys of players the big screen kicked. They can only come back by joining again. */
  private readonly kicked = new Set<string>();
  private readonly clients = new Map<PartyClient, ClientState>();
  private readonly onPlayersChanged: () => void;
  private timer?: ReturnType<typeof setTimeout>;
  private readonly pruner: ReturnType<typeof setTimeout>;
  private order = 0;
  /** What happens when the current phase ends, for skipping to it. */
  private next: (() => void) | null = null;

  private readonly states = new StateBatch(
    () => this.sendStates(),
    () => this.stateGapMs
  );
  /** Tests turn batching off by overriding this. */
  protected readonly stateGapMs: number = STATE_GAP_MS;

  constructor({ onPlayersChanged = () => {} }: MugshotOptions = {}) {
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
      this.broadcastState();
      // They may have been the last one everyone was waiting for.
      this.checkAllDone();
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
    line: (from, m) => this.drawing(from, m.id)?.sketch.line(m.n, m.c, m.w, m.p),
    more: (from, m) => this.drawing(from, m.id)?.sketch.more(m.n, m.p),
    fill: (from, m) => this.drawing(from, m.id)?.sketch.fill(m.n, m.c, m.x, m.y),
    undo: (from, m) => this.drawing(from, m.id)?.sketch.undoTo(m.n),
    done: (from, message) => this.onDone(from, message),
    vote: (from, message) => from.player && this.onVote(from.player, message),
    lock: (from, message) => from.player && this.onLock(from.player, message),
    react: (from, message) => from.player && this.onReact(from.player, message),
    feel: (from, message) => from.player && this.onFeel(from.player, message),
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

  private send(client: PartyClient, message: MugshotServerMessage): void {
    client.send(message);
  }

  private toHosts(message: MugshotServerMessage): void {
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
    this.send(client, { t: 'you', pid: player.key, name: player.name, avatar: player.avatar });
    // They're waiting to see this, and it has to come before their sketch, if they have one.
    if (!this.broadcastState()) this.sendState(client);
    this.sendSketches(client, player.id);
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
    if (this.match) this.dropFromMatch(this.match, playerId);
    this.broadcastState();
    this.checkAllDone();
  }

  /** Takes a removed player's sketch and vote out of the round. */
  private dropFromMatch(match: Match, playerId: string): void {
    for (const item of match.cases) {
      item.votes.delete(playerId);
      item.locked.delete(playerId);
      item.feelings.delete(playerId);
      item.artists = item.artists.filter(artist => artist.pid !== playerId);
    }
    match.reacted = match.reacted.filter(artist => artist.pid !== playerId);
    const inCase = this.phase === 'vote' || this.phase === 'reveal';
    // The case on screen has nothing left to go on.
    if (inCase && !match.cases[match.current].artists.length) this.nextCase();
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
    const { rounds, level } = input as Record<string, unknown>;
    const next = { ...this.settings };
    if (typeof rounds === 'number' && ROUND_OPTIONS.includes(rounds)) next.rounds = rounds;
    if (isIndex(level, LEVELS.length + 1)) next.level = level;
    this.settings = next;
    this.broadcastState();
  }

  // ---------------------------------------------------------------- the match

  /** Moves to a phase that ends by itself after ms, unless something ends it sooner. */
  private enter(phase: Phase, ms: number, grace: number, next: () => void): void {
    this.phase = phase;
    this.match!.endsAt = this.now() + ms;
    this.next = next;
    this.schedule(ms + grace, next);
  }

  private skip(): void {
    const next = this.next;
    if (!next || !this.match) return;
    this.cancelScheduled();
    next();
  }

  private startMatch(): void {
    if (this.phase !== 'lobby' && this.phase !== 'results') return;
    if (this.connected().length < MIN_PLAYERS) return;
    this.results = null;
    this.match = {
      id: newId(),
      round: 0,
      cases: [],
      current: 0,
      step: 'votes',
      endsAt: 0,
      closed: [],
      reacted: [],
    };
    this.startRound();
  }

  private levelOf(round: number): number {
    return this.settings.level === RISING ? round : this.settings.level;
  }

  private startRound(): void {
    const match = this.match!;
    const players = shuffle(this.connected());
    if (players.length < MIN_PLAYERS) {
      this.finishMatch();
      return;
    }
    match.round += 1;
    match.current = 0;
    const level = this.levelOf(match.round);
    const groups: Player[][] = Array.from({ length: groupCount(players.length) }, () => []);
    players.forEach((player, i) => groups[i % groups.length].push(player));
    match.cases = groups.map((group, index) => {
      const lineup = this.deal(level);
      const photos = pickPhotos(lineup.varied, group.length, level);
      return {
        id: `${match.id}-${match.round}-${index}`,
        lineup,
        artists: group.map((player, i) => ({
          pid: player.id,
          sketchId: `${match.id}-${match.round}-${player.id}`,
          photo: photos[i],
          sketch: new Sketch(),
          done: false,
          reactions: REACTIONS.map(() => 0),
        })),
        votes: new Map(),
        locked: new Set(),
        feelings: new Map(),
      };
    });
    this.enter('brief', match.round === 1 ? FIRST_BRIEF_MS : BRIEF_MS, 0, () => {
      this.enter('memory', MEMORY_MS, 0, () => this.startSketching());
      this.broadcastState();
    });
    this.broadcastState();
  }

  /** Deals a lineup. Tests pin it by overriding this. */
  protected deal(level: number): Lineup {
    return dealLineup(level);
  }

  private startSketching(): void {
    this.enter('sketch', SKETCH_MS, GRACE_MS, () => {
      this.match!.current = -1;
      this.nextCase();
      this.broadcastState();
    });
    this.broadcastState();
  }

  private artistOf(playerId: string): { item: Case; group: number; artist: Artist } | undefined {
    for (const [group, item] of (this.match?.cases ?? []).entries()) {
      const artist = item.artists.find(a => a.pid === playerId);
      if (artist) return { item, group, artist };
    }
    return undefined;
  }

  /** The sketch a drawing message is for: the sender's own, while there's time to draw. */
  private drawing(from: Sender, id: unknown): Artist | undefined {
    if (this.phase !== 'sketch' || !from.player) return undefined;
    const artist = this.artistOf(from.player.id)?.artist;
    return artist?.sketchId === id ? artist : undefined;
  }

  private onDone(from: Sender, message: Incoming<'done'>): void {
    const artist = this.drawing(from, message.id);
    if (!artist || artist.done === (message.done === true)) return;
    artist.done = message.done === true;
    this.broadcastState();
    this.checkAllDone();
  }

  /** Ends the drawing or the vote early once nobody who's still here is holding it up. */
  private checkAllDone(): void {
    const match = this.match;
    if (!match || (this.phase !== 'sketch' && this.phase !== 'vote')) return;
    const waiting =
      this.phase === 'sketch'
        ? match.cases.some(item =>
            item.artists.some(a => !a.done && this.players.get(a.pid)?.connected)
          )
        : this.voters().some(player => !this.currentCase().locked.has(player.id));
    const anyone = this.phase === 'sketch' ? this.connected().length > 0 : this.voters().length > 0;
    const left = match.endsAt - this.now();
    if (!waiting && anyone) this.schedule(ALL_DONE_MS, this.next!);
    // Someone changed their mind, or came back, in that last beat: give them the rest of the time.
    else this.schedule(left + GRACE_MS, this.next!);
  }

  // ---------------------------------------------------------------- the lineup

  private currentCase(): Case {
    const match = this.match!;
    return match.cases[match.current];
  }

  /** Everyone here who didn't see this suspect. */
  private voters(): Player[] {
    const artists = new Set(this.currentCase().artists.map(artist => artist.pid));
    return this.connected().filter(player => !artists.has(player.id));
  }

  /** On to the next case with any artists left, the next round, or the results. */
  private nextCase(): void {
    const match = this.match!;
    do match.current += 1;
    while (match.current < match.cases.length && !this.currentCase().artists.length);
    if (match.current >= match.cases.length) {
      if (match.round < this.settings.rounds) this.startRound();
      else this.finishMatch();
      return;
    }
    this.enter('vote', VOTE_MS, GRACE_MS, () => this.reveal('votes'));
    for (const [client, state] of this.clients) if (state.ready) this.sendSketches(client);
  }

  private onVote(player: Player, message: Incoming<'vote'>): void {
    if (this.phase !== 'vote') return;
    const item = this.currentCase();
    if (message.case !== item.id || !isIndex(message.suspect, item.lineup.faces.length)) return;
    if (item.locked.has(player.id) || !this.voters().includes(player)) return;
    item.votes.set(player.id, message.suspect);
    this.broadcastState();
  }

  private onLock(player: Player, message: Incoming<'lock'>): void {
    if (this.phase !== 'vote') return;
    const item = this.currentCase();
    if (message.case !== item.id || !item.votes.has(player.id)) return;
    item.locked.add(player.id);
    this.broadcastState();
    this.checkAllDone();
  }

  private onReact(player: Player, message: Incoming<'react'>): void {
    if (this.phase !== 'vote' && this.phase !== 'reveal') return;
    const artist = this.currentCase().artists.find(a => a.sketchId === message.sketch);
    if (!artist || !isIndex(message.e, REACTIONS.length)) return;
    const now = this.now();
    if (now - player.lastReact < REACT_EVERY_MS) return;
    player.lastReact = now;
    artist.reactions[message.e] += 1;
    if (!this.match!.reacted.includes(artist)) this.match!.reacted.push(artist);
    this.toHosts({ t: 'react', pid: player.id, sketch: artist.sketchId, e: message.e });
  }

  private onFeel(player: Player, message: Incoming<'feel'>): void {
    if (this.phase !== 'vote') return;
    const { artists, feelings } = this.currentCase();
    if (!artists.some(artist => artist.pid === player.id)) return;
    const about = artists.find(artist => artist.sketchId === message.sketch);
    if (!about || !isIndex(message.word, FEELINGS.length)) return;
    feelings.set(player.id, { ...feelings.get(player.id), [about.sketchId]: message.word });
    this.broadcastState();
  }

  private tally(item: Case): { hit: number; cast: number; caught: boolean } {
    const hit = [...item.votes.values()].filter(vote => vote === item.lineup.answer).length;
    return { hit, cast: item.votes.size, caught: isCaught(hit, item.votes.size) };
  }

  /** The reveal, one step at a time, so every screen stays together. */
  private reveal(step: RevealStep): void {
    const match = this.match!;
    const item = this.currentCase();
    match.step = step;
    if (step === 'votes') {
      this.enter('reveal', 3500, 0, () => this.reveal('suspect'));
    } else if (step === 'suspect') {
      match.closed.push({
        round: match.round,
        face: item.lineup.faces[item.lineup.answer],
        artists: item.artists.map(artist => artist.pid),
        ...this.tally(item),
      });
      this.enter('reveal', 4500, 0, () => this.reveal('gallery'));
    } else {
      const ms = GALLERY_MS + GALLERY_PER_SKETCH_MS * item.artists.length;
      this.enter('reveal', ms, 0, () => {
        this.nextCase();
        this.broadcastState();
      });
    }
    this.broadcastState();
  }

  private finishMatch(): void {
    const match = this.match!;
    this.cancelScheduled();
    this.next = null;
    this.phase = 'results';
    this.results = { cases: match.closed, awards: this.awards(match) };
    this.broadcastState();
    for (const [client, state] of this.clients) if (state.ready) this.sendSketches(client);
  }

  /** For each reaction, the sketch that got the most of it. A sketch wins one award at most. */
  private awards(match: Match): AwardView[] {
    const awards: AwardView[] = [];
    REACTIONS.forEach((_, reaction) => {
      const best = match.reacted
        .filter(a => a.reactions[reaction] > 0 && !awards.some(won => won.sketch === a.sketchId))
        .sort((a, b) => b.reactions[reaction] - a.reactions[reaction])[0];
      if (!best) return;
      awards.push({
        reaction,
        count: best.reactions[reaction],
        sketch: best.sketchId,
        pid: best.pid,
      });
    });
    return awards;
  }

  private toLobby(): void {
    this.cancelScheduled();
    this.next = null;
    this.phase = 'lobby';
    this.match = null;
    this.results = null;
    this.pruneLobby();
    this.broadcastState();
  }

  // ---------------------------------------------------------------- views

  /**
   * Sends the sketches this client should have now: the case's while it's up, the winners' in the
   * results, and a player's own while they draw (their phone may have reloaded).
   */
  private sendSketches(client: PartyClient, playerId?: string): void {
    const match = this.match;
    if (!match) return;
    let sketches: Artist[] = [];
    if (this.phase === 'vote' || this.phase === 'reveal') {
      sketches = this.currentCase().artists;
    } else if (this.phase === 'results') {
      const won = new Set(this.results?.awards.map(award => award.sketch));
      sketches = match.reacted.filter(artist => won.has(artist.sketchId));
    } else if (this.phase === 'sketch' && playerId) {
      const own = this.artistOf(playerId)?.artist;
      if (own) sketches = [own];
    }
    for (const { sketchId, sketch } of sketches) {
      const pieces = piecesOf(sketch.steps);
      pieces.forEach((steps, piece) => {
        const message: SketchMessage = {
          t: 'sketch',
          id: sketchId,
          piece,
          of: pieces.length,
          steps,
        };
        this.send(client, message);
      });
    }
  }

  private playerViews(): PlayerView[] {
    return [...this.players.values()]
      .sort((a, b) => a.order - b.order)
      .map(({ id, name, avatar, color, connected }) => ({
        id,
        name,
        avatar,
        color,
        connected,
        done: this.phase === 'sketch' && this.artistOf(id)?.artist.done === true,
      }));
  }

  private caseView(match: Match): CaseView {
    const item = this.currentCase();
    const { lineup, artists } = item;
    const view: CaseView = {
      id: item.id,
      number: match.current + 1,
      of: match.cases.length,
      faces: lineup.faces,
      traits: lineup.traits,
      sketches: artists.map(a => ({
        id: a.sketchId,
        pid: a.pid,
        reactions: [...a.reactions],
      })),
      picked: [...item.votes.keys()],
      locked: [...item.locked],
    };
    if (this.phase !== 'reveal') return view;
    view.reveal = {
      step: match.step,
      votes: [...item.votes].map(([pid, suspect]) => ({ pid, suspect })),
    };
    if (match.step === 'votes') return view;
    view.reveal.answer = lineup.answer;
    view.reveal.caught = this.tally(item).caught;
    if (match.step === 'gallery') {
      view.reveal.photos = artists.map(artist => artist.photo);
      view.reveal.feelings = [...item.feelings].flatMap(([pid, words]) =>
        Object.entries(words).map(([sketch, word]): FeelingView => ({ pid, sketch, word }))
      );
    }
    return view;
  }

  private matchView(match: Match): MatchView {
    const inCase = this.phase === 'vote' || this.phase === 'reveal';
    return {
      id: match.id,
      round: match.round,
      rounds: this.settings.rounds,
      level: this.levelOf(match.round),
      endsAt: match.endsAt,
      groups: match.cases.map(item => item.artists.map(artist => artist.pid)),
      caught: match.closed.filter(closed => closed.caught).length,
      closed: match.closed.length,
      ...(inCase && { case: this.caseView(match) }),
    };
  }

  private youView(playerId: string): YouView {
    const view: YouView = { id: playerId };
    const own = this.artistOf(playerId);
    if (own) {
      view.group = own.group;
      view.sketch = own.artist.sketchId;
      if (this.phase === 'memory') {
        const { faces, answer } = own.item.lineup;
        view.memory = { face: photoFace(faces[answer]), photo: own.artist.photo };
      }
    }
    if (this.phase === 'vote' || this.phase === 'reveal') {
      const { votes, feelings } = this.currentCase();
      view.vote = votes.get(playerId);
      view.feelings = feelings.get(playerId);
    }
    return view;
  }

  private stateBase(): StateMessage {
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
    return this.states.update(
      `${this.phase} ${this.match?.round} ${this.match?.current} ${this.match?.step}`
    );
  }

  private sendStates(): void {
    const base = this.stateBase();
    for (const [client, state] of this.clients) if (state.ready) this.sendState(client, base);
  }
}
