import { generateBoard, isValidPath, MAX_SIZE, MIN_SIZE, wordFromPath } from './board';
import type { Dictionary } from './dictionary';
import type {
  Phase,
  PlayerView,
  ResultsView,
  RevealStep,
  RevealView,
  Scoring,
  Settings,
  Standing,
  StateMessage,
  Unchecked,
  WobbleClientMessage,
  WobbleServerMessage,
  WordResult,
  WordStep,
} from './messages';
import { AVATARS, points, SCORING_MODES } from './shared';
import type { PartyClient, PartyGame } from '../party';
import { STATE_GAP_MS, StateBatch } from '../stateBatch';
import { randomHex } from '../random';
import { unref } from '../timers';

export type { Phase, Scoring, Settings } from './messages';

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

const SCORING: ReadonlySet<string> = new Set<Scoring>(SCORING_MODES.map(mode => mode.id));

export const DEFAULT_SETTINGS: Settings = {
  size: 5,
  duration: 120,
  minLen: 3,
  scoring: 'friendly',
};

const COUNTDOWN_MS = 3000;
const TIMESUP_MS = 3000;
/** Words in flight when the buzzer goes still count. */
const LATE_GRACE_MS = 800;
/** Players who vanish from the lobby are dropped after this long. */
const LOBBY_GHOST_MS = 90_000;
const PRUNE_EVERY_MS = 10_000;
const REVEAL_START_MS = 1400;
const REVEAL_RESUME_MS = 400;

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
  /** Took part in the current round, so they're in its results. */
  played: boolean;
  wins: number;
  words: Map<string, { path: number[]; at: number }>;
}

interface Round {
  size: number;
  minLen: number;
  scoring: Scoring;
  duration: number;
  tiles: string[];
  possible: Map<string, number[]>;
  startsAt: number;
  endsAt: number;
}

interface Reveal {
  steps: RevealStep[];
  items: WordStep[];
  index: number;
  wordIndex: number;
  words: number;
  speed: number;
  paused: boolean;
  scores: Record<string, number>;
}

type ClientMessageType = WobbleClientMessage['t'];

/** A page's message of one type, before the game has checked its fields. */
type Incoming<T extends ClientMessageType> = Unchecked<Extract<WobbleClientMessage, { t: T }>>;

/** A connected client: the big screen, or a phone that may or may not have joined as a player. */
interface ClientState {
  /** Has said hello, so it gets state updates. */
  ready: boolean;
  playerId: string | null;
}

/** Who sent a message, and what they're allowed to do. */
interface Sender {
  client: PartyClient;
  state: ClientState;
  player: Player | undefined;
  isHost: boolean;
  /** The big screen, or the VIP: the player who can start rounds from their phone. */
  isBoss: boolean;
}

export interface WobbleOptions {
  dictionary: Dictionary;
  /** Called when players join or are removed, so the lobby's player count stays current. */
  onPlayersChanged?: () => void;
  /** Called once the game stops, after its timers are cleared. */
  onStop?: () => void;
}

const clampInt = (value: unknown, lo: number, hi: number) =>
  Math.max(lo, Math.min(hi, Math.round(Number(value)) || lo));

function cleanName(name: unknown): string {
  const clean = (typeof name === 'string' ? name : '')
    .replaceAll(/[\p{Cc}<>]/gu, '')
    .trim()
    .slice(0, 16);
  return clean || 'Mystery guest';
}

const isAvatar = (value: unknown): value is string =>
  typeof value === 'string' && AVATARS.includes(value);

const newId = () => randomHex(8);

function longestWord(words: Iterable<string>): string | null {
  let best: string | null = null;
  for (const word of words) if (!best || word.length > best.length) best = word;
  return best;
}

/** The longest few words on the board that nobody found. */
function missedWords(possible: Map<string, number[]>, found: Set<string>) {
  return [...possible.entries()]
    .filter(([word]) => !found.has(word))
    .sort((a, b) => b[0].length - a[0].length || (a[0] < b[0] ? -1 : 1))
    .slice(0, 6)
    .map(([word, path]) => ({ word, path }));
}

/**
 * Wobble: a word hunt. The big screen deals a board of letter dice, everyone drags across the dice
 * on their phone to spell words, and when time's up the big screen reveals every word found,
 * shortest to longest, with who found it.
 *
 * Phases run lobby → countdown → playing → timesup → reveal → results, then back to countdown or
 * the lobby. The server is the referee: it deals the board, checks every word (real, connected and
 * long enough), keeps time and runs the reveal. Clients just draw what it says.
 *
 * Messages are `{ t: '<type>', ... }` objects, the same as the original standalone game's.
 */
export class WobbleGame implements PartyGame {
  phase: Phase = 'lobby';
  settings: Settings = { ...DEFAULT_SETTINGS };
  round: Round | null = null;
  reveal: Reveal | null = null;
  results: ResultsView | null = null;
  readonly players = new Map<string, Player>();
  /** Rejoin keys of players the big screen kicked. They can only come back by joining again. */
  private readonly kicked = new Set<string>();
  private readonly clients = new Map<PartyClient, ClientState>();
  private readonly dictionary: Dictionary;
  private readonly onPlayersChanged: () => void;
  private readonly onStop: () => void;
  private timer?: ReturnType<typeof setTimeout>;
  private readonly pruner: ReturnType<typeof setTimeout>;
  private order = 0;

  private readonly states = new StateBatch(
    () => this.sendStates(),
    () => this.stateGapMs
  );
  /** Tests turn batching off by overriding this. */
  protected readonly stateGapMs: number = STATE_GAP_MS;

  constructor({ dictionary, onPlayersChanged = () => {}, onStop = () => {} }: WobbleOptions) {
    this.dictionary = dictionary;
    this.onPlayersChanged = onPlayersChanged;
    this.onStop = onStop;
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
      player.leftAt = Date.now();
      this.broadcastState();
    }
  }

  stop(): void {
    this.states.stop();
    this.cancelScheduled();
    clearInterval(this.pruner);
    this.onStop();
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
    word: (from, message) => from.player && this.onWord(from.client, from.player, message),
    settings: (from, message) =>
      from.isHost && this.phase === 'lobby' && this.updateSettings(message.settings),
    start: from => from.isBoss && this.startRound(),
    end: from => from.isHost && this.endRound(),
    reveal: (from, message) => from.isHost && this.controlReveal(message),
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

  private send(client: PartyClient, message: WobbleServerMessage): void {
    client.send(message);
  }

  private broadcast(message: WobbleServerMessage): void {
    for (const [client, state] of this.clients) if (state.ready) client.send(message);
  }

  private toHosts(message: WobbleServerMessage): void {
    for (const [client, state] of this.clients) {
      if (state.ready && client.role === 'host') client.send(message);
    }
  }

  private isOnline(playerId: string): boolean {
    for (const state of this.clients.values()) if (state.playerId === playerId) return true;
    return false;
  }

  // ---------------------------------------------------------------- players

  private onHello(client: PartyClient, state: ClientState, message: Incoming<'hello'>): void {
    state.ready = true;
    if (client.role === 'host') {
      this.sendState(client);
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
    if (player) {
      this.attach(client, state, player);
    } else {
      this.sendState(client);
    }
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
    if (this.phase === 'countdown' || this.phase === 'playing') player.played = true;
    this.send(client, { t: 'you', pid: player.key, name: player.name, avatar: player.avatar });
    // They're waiting to see this.
    if (!this.broadcastState()) this.sendState(client);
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
      played: false,
      wins: 0,
      words: new Map(),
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
    this.broadcastState();
  }

  private pruneLobby(): void {
    if (this.phase !== 'lobby') return;
    const cutoff = Date.now() - LOBBY_GHOST_MS;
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

  /** The longest-standing connected player, who can start rounds from their phone. */
  private vipId(): string | null {
    let vip: Player | undefined;
    for (const player of this.players.values()) {
      if (player.connected && (!vip || player.order < vip.order)) vip = player;
    }
    return vip?.id ?? null;
  }

  private participants(): Player[] {
    return [...this.players.values()].filter(p => p.played || p.words.size > 0);
  }

  private updateSettings(input: unknown): void {
    if (typeof input !== 'object' || input === null) return;
    const { size, duration, minLen, scoring } = input as Record<string, unknown>;
    const next = { ...this.settings };
    if (size != null) next.size = clampInt(size, MIN_SIZE, MAX_SIZE);
    if (duration != null) next.duration = clampInt(duration, 10, 1800);
    if (minLen != null) next.minLen = clampInt(minLen, 2, 8);
    if (typeof scoring === 'string' && SCORING.has(scoring)) next.scoring = scoring as Scoring;
    this.settings = next;
    this.broadcastState();
  }

  // ---------------------------------------------------------------- round

  private startRound(): void {
    if (this.phase !== 'lobby' && this.phase !== 'results') return;
    if (![...this.players.values()].some(p => p.connected)) return;
    const { size, minLen, scoring, duration } = this.settings;
    const board = generateBoard(size, this.dictionary, minLen);
    const now = Date.now();
    this.round = {
      size: board.size,
      minLen,
      scoring,
      duration,
      tiles: board.tiles,
      possible: board.words,
      startsAt: now + COUNTDOWN_MS,
      endsAt: now + COUNTDOWN_MS + duration * 1000,
    };
    this.reveal = null;
    this.results = null;
    for (const player of this.players.values()) {
      player.words = new Map();
      player.played = player.connected;
    }
    this.phase = 'countdown';
    this.broadcastState();
    this.schedule(COUNTDOWN_MS, () => {
      this.phase = 'playing';
      this.broadcastState();
      this.schedule(this.round!.endsAt - Date.now(), () => this.endRound());
    });
  }

  private endRound(): void {
    if (this.phase !== 'playing' || !this.round) return;
    this.round.endsAt = Math.min(this.round.endsAt, Date.now());
    this.phase = 'timesup';
    this.broadcastState();
    this.schedule(TIMESUP_MS, () => this.startReveal());
  }

  private onWord(client: PartyClient, player: Player, message: Incoming<'word'>): void {
    const round = this.round;
    const seq = typeof message.seq === 'number' ? message.seq : null;
    const reply = (result: WordResult, extra: { word?: string; pts?: number } = {}) =>
      this.send(client, { t: 'word', seq, result, ...extra });
    const live =
      round &&
      (this.phase === 'playing' ||
        (this.phase === 'timesup' && Date.now() <= round.endsAt + LATE_GRACE_MS));
    if (!live) return reply('late');
    if (!isValidPath(message.path, round.size)) return reply('bad');
    const word = wordFromPath(round.tiles, message.path);
    if (word.length < round.minLen) return reply('short', { word });
    if (!this.dictionary.has(word)) return reply('invalid', { word });
    if (player.words.has(word)) return reply('dupe', { word });
    player.words.set(word, { path: message.path, at: Date.now() });
    player.played = true;
    reply('ok', { word, pts: points(word.length) });
    this.toHosts({ t: 'found', pid: player.id, count: player.words.size, len: word.length });
  }

  // ---------------------------------------------------------------- reveal

  private startReveal(): void {
    const round = this.round!;
    const byWord = new Map<
      string,
      { word: string; path: number[]; at: number; finders: { id: string; at: number }[] }
    >();
    for (const player of this.players.values()) {
      for (const [word, info] of player.words) {
        let entry = byWord.get(word);
        if (!entry) {
          entry = { word, path: info.path, at: info.at, finders: [] };
          byWord.set(word, entry);
        }
        if (info.at < entry.at) Object.assign(entry, { path: info.path, at: info.at });
        entry.finders.push({ id: player.id, at: info.at });
      }
    }
    const items: WordStep[] = [...byWord.values()].map(entry => {
      const base = points(entry.word.length);
      const shared = entry.finders.length > 1;
      let each = base;
      if (round.scoring === 'classic' && shared) each = 0;
      if (round.scoring === 'bonus' && !shared) each = base * 2;
      return {
        kind: 'word',
        word: entry.word,
        len: entry.word.length,
        path: entry.path,
        base,
        each,
        finders: entry.finders.toSorted((a, b) => a.at - b.at).map(f => f.id),
        shared,
        cancelled: round.scoring === 'classic' && shared,
        doubled: round.scoring === 'bonus' && !shared,
      };
    });
    // Shortest first, building to the longest. Within a length, crowd-pleasers first and lone
    // discoveries last.
    items.sort(
      (a, b) => a.len - b.len || b.finders.length - a.finders.length || (a.word < b.word ? -1 : 1)
    );

    const steps: RevealStep[] = [];
    let length = 0;
    for (const item of items) {
      if (item.len !== length) {
        length = item.len;
        steps.push({
          kind: 'group',
          len: length,
          count: items.filter(x => x.len === length).length,
        });
      }
      steps.push(item);
    }

    const scores: Record<string, number> = {};
    for (const player of this.participants()) scores[player.id] = 0;
    this.reveal = {
      steps,
      items,
      index: -1,
      wordIndex: 0,
      words: items.length,
      speed: 1,
      paused: false,
      scores,
    };
    this.phase = 'reveal';
    this.broadcastState();
    this.schedule(REVEAL_START_MS, () => this.advanceReveal());
  }

  private stepDuration(step: RevealStep): number {
    const reveal = this.reveal!;
    let ms: number;
    if (step.kind === 'group') {
      ms = 1500;
    } else {
      ms = Math.max(500, Math.min(2200, 60_000 / reveal.words));
      if (step.len >= 7) ms *= 1.35;
      if (reveal.words - reveal.wordIndex < 3) ms = Math.max(ms, 2800); // savour the finale
    }
    return Math.round(ms / reveal.speed);
  }

  private advanceReveal(): void {
    const reveal = this.reveal;
    if (!reveal || this.phase !== 'reveal') return;
    reveal.index += 1;
    if (reveal.index >= reveal.steps.length) {
      this.finishReveal();
      return;
    }
    const step = reveal.steps[reveal.index];
    if (step.kind === 'word') {
      reveal.wordIndex += 1;
      for (const id of step.finders) reveal.scores[id] = (reveal.scores[id] ?? 0) + step.each;
    }
    const duration = this.stepDuration(step);
    this.broadcast({ t: 'reveal', ...this.revealSnapshot(reveal), duration });
    if (!reveal.paused) this.schedule(duration, () => this.advanceReveal());
  }

  private revealSnapshot(reveal: Reveal): RevealView {
    return {
      index: reveal.index,
      total: reveal.steps.length,
      wordIndex: reveal.wordIndex,
      words: reveal.words,
      step: reveal.steps[reveal.index] ?? null,
      speed: reveal.speed,
      paused: reveal.paused,
      scores: reveal.scores,
    };
  }

  private controlReveal(message: Incoming<'reveal'>): void {
    const reveal = this.reveal;
    if (!reveal || this.phase !== 'reveal') return;
    if (message.action === 'skip') {
      this.finishReveal();
      return;
    }
    if (message.action === 'pause' && !reveal.paused) {
      reveal.paused = true;
      this.cancelScheduled();
    } else if (message.action === 'resume' && reveal.paused) {
      reveal.paused = false;
      this.schedule(REVEAL_RESUME_MS, () => this.advanceReveal());
    } else if (message.action === 'speed') {
      reveal.speed = [1, 2, 4].includes(message.speed as number) ? (message.speed as number) : 1;
    }
    this.broadcast({ t: 'revealCtl', speed: reveal.speed, paused: reveal.paused });
  }

  private finishReveal(): void {
    this.cancelScheduled();
    const reveal = this.reveal!;
    const round = this.round!;
    for (const step of reveal.steps.slice(reveal.index + 1)) {
      if (step.kind === 'word') {
        for (const id of step.finders) reveal.scores[id] = (reveal.scores[id] ?? 0) + step.each;
      }
    }

    const standings = this.standings(reveal.scores);
    if (standings.length > 0 && standings[0].score > 0) {
      for (const standing of standings) {
        const player = this.players.get(standing.id);
        if (standing.rank === 1 && player) player.wins += 1;
      }
    }

    const found = new Set(reveal.items.map(item => item.word));
    const longest = reveal.items.at(-1);
    this.results = {
      standings,
      possible: round.possible.size,
      found: found.size,
      longest: longest
        ? { word: longest.word, path: longest.path, finders: longest.finders }
        : null,
      missed: missedWords(round.possible, found),
      scoring: round.scoring,
    };
    this.reveal = null;
    this.phase = 'results';
    this.broadcastState();
  }

  /** Everyone who played, best first, with equal scores sharing a rank. */
  private standings(scores: Record<string, number>): Standing[] {
    const standings = this.participants()
      .map(player => ({
        id: player.id,
        score: scores[player.id] ?? 0,
        count: player.words.size,
        best: longestWord(player.words.keys()),
        rank: 0,
      }))
      .sort((a, b) => b.score - a.score || b.count - a.count);
    let rank = 0;
    for (const [index, standing] of standings.entries()) {
      if (index === 0 || standing.score !== standings[index - 1].score) rank = index + 1;
      standing.rank = rank;
    }
    return standings;
  }

  private toLobby(): void {
    this.cancelScheduled();
    this.phase = 'lobby';
    this.round = null;
    this.reveal = null;
    this.results = null;
    for (const player of this.players.values()) player.words = new Map();
    this.broadcastState();
  }

  // ---------------------------------------------------------------- state

  private scoreOf(playerId: string): number {
    if (this.reveal) return this.reveal.scores[playerId] ?? 0;
    return this.results?.standings.find(s => s.id === playerId)?.score ?? 0;
  }

  private publicPlayers(): PlayerView[] {
    return [...this.players.values()]
      .sort((a, b) => a.order - b.order)
      .map(player => ({
        id: player.id,
        name: player.name,
        avatar: player.avatar,
        color: player.color,
        connected: player.connected,
        played: player.played,
        wins: player.wins,
        count: player.words.size,
        score: this.scoreOf(player.id),
      }));
  }

  private sendState(client: PartyClient): void {
    const state = this.clients.get(client);
    if (!state) return;
    const round = this.round;
    const message: StateMessage = {
      t: 'state',
      now: Date.now(),
      phase: this.phase,
      settings: this.settings,
      players: this.publicPlayers(),
      vip: this.vipId(),
    };
    if (round) {
      message.round = {
        size: round.size,
        minLen: round.minLen,
        scoring: round.scoring,
        duration: round.duration,
        startsAt: round.startsAt,
        endsAt: round.endsAt,
        tiles: this.phase === 'countdown' ? null : round.tiles,
      };
    }
    const player = state.playerId ? this.players.get(state.playerId) : undefined;
    if (player) {
      message.you = {
        id: player.id,
        name: player.name,
        avatar: player.avatar,
        color: player.color,
      };
      message.myWords = [...player.words.keys()];
    }
    if (this.reveal) message.reveal = this.revealSnapshot(this.reveal);
    if (this.results) message.results = this.results;
    this.send(client, message);
  }

  /** Tells everyone the state, at once or very soon (see StateBatch). Returns whether it was at once. */
  private broadcastState(): boolean {
    return this.states.update(this.phase);
  }

  private sendStates(): void {
    for (const [client, state] of this.clients) if (state.ready) this.sendState(client);
  }
}
