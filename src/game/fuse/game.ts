import type {
  Award,
  AwardKind,
  BoomStep,
  BoomView,
  FuseClientMessage,
  FuseLength,
  FuseServerMessage,
  MatchView,
  Phase,
  PlayerView,
  PromptLevel,
  ResultsView,
  Settings,
  Standing,
  StateMessage,
  Tier,
  TriedMessage,
  Unchecked,
  WordResult,
} from './messages';
import { PromptBank } from './prompts';
import { fixTypo } from './typos';
import {
  AVATARS,
  BONUS_LETTERS,
  FUSE_OPTIONS,
  LIVES_OPTIONS,
  MAX_LIVES,
  MAX_WORD_LENGTH,
  PROMPT_OPTIONS,
  REACTIONS,
} from './shared';
import type { PartyClient, PartyGame } from '../party';
import { STATE_GAP_MS, StateBatch } from '../stateBatch';
import { randomHex, randomInt } from '../random';
import { unref } from '../timers';
import type { Dictionary } from '../wobble/dictionary';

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

export const DEFAULT_SETTINGS: Settings = { lives: 2, fuse: 'classic', prompts: 'rising' };

const FUSES: ReadonlySet<string> = new Set<FuseLength>(FUSE_OPTIONS.map(option => option.id));
const LEVELS: ReadonlySet<string> = new Set<PromptLevel>(PROMPT_OPTIONS.map(option => option.id));

const COUNTDOWN_MS = 3000;
/**
 * How long each step of the scene after a boom lasts (see `BoomStep`), before the next step, the
 * next turn, or the results.
 */
const BOOM_STEP_MS: Record<BoomStep, number> = {
  boom: 1800,
  life: 2200,
  examples: 3000,
  played: 2200,
};
/** Players who vanish from the lobby are dropped after this long. */
const LOBBY_GHOST_MS = 90_000;
const PRUNE_EVERY_MS = 10_000;
/** Reactions from one player come at most this often. */
const REACT_EVERY_MS = 350;
/** How many highlights the results show, beside the longest word. */
const AWARDS_SHOWN = 3;
/** The order highlights are shown in. */
const AWARD_ORDER: readonly AwardKind[] = ['closest', 'quickest', 'hardest', 'heckled'];
/** It takes this many reactions in a match to be the most heckled. */
const MIN_HECKLES = 3;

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
  wins: number;
  inMatch: boolean;
  lives: number;
  letters: Set<string>;
  words: number;
  longest: string | null;
  earned: number;
  lastReact: number;
  /** Reactions sent while this player held the bomb, this match. */
  heckled: number;
}

interface Match {
  /** Player ids in seating order, the order the bomb goes round. Only players in the match. */
  seats: string[];
  /** Knocked out, first out first. */
  out: string[];
  startsAt: number;
  holder: string | null;
  prompt: string;
  used: Set<string>;
  /** When the bomb goes off. Secret: never sent to a page. */
  explodesAt: number;
  turn: number;
  turnStartedAt: number;
  typing: string;
  played: number;
  solo: boolean;
  maxLives: number;
  lastWord: { pid: string; word: string } | null;
  longest: { pid: string; word: string } | null;
  /** The best of each highlight so far, for the results. */
  best: Partial<Record<Exclude<AwardKind, 'heckled'>, Award>>;
  boom: BoomView | null;
}

type ClientMessageType = FuseClientMessage['t'];

/** A page's message of one type, before the game has checked its fields. */
type Incoming<T extends ClientMessageType> = Unchecked<Extract<FuseClientMessage, { t: T }>>;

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
  /** The big screen, or the VIP: the player who can start matches from their phone. */
  isBoss: boolean;
}

export interface FuseOptions {
  dictionary: Dictionary;
  /** Called when players join or are removed, so the lobby's player count stays current. */
  onPlayersChanged?: () => void;
  /** Called once the game stops, after its timers are cleared. */
  onStop?: () => void;
}

function cleanName(name: unknown): string {
  const clean = (typeof name === 'string' ? name : '')
    .replaceAll(/[\p{Cc}<>]/gu, '')
    .trim()
    .slice(0, 16);
  return clean || 'Mystery guest';
}

/** Letters only, lowercase, at most MAX_WORD_LENGTH of them. */
function cleanWord(text: unknown): string {
  return (typeof text === 'string' ? text : '')
    .toLowerCase()
    .replaceAll(/[^a-z]/g, '')
    .slice(0, MAX_WORD_LENGTH);
}

const isAvatar = (value: unknown): value is string =>
  typeof value === 'string' && AVATARS.includes(value);

const newId = () => randomHex(8);

/**
 * Fuse: a word bomb. The bomb goes round the room with a few letters on it, and whoever holds it
 * types a word containing them on their phone to pass it on. Its fuse is hidden and carries on
 * burning from player to player. If it goes off in your hands you lose a life, and the last player
 * with lives left wins.
 *
 * The game is the referee: it seats the players, deals the letters, keeps the fuse secret, checks
 * every word and takes lives. Pages only draw what it says, and phones send keys and words.
 */
export class FuseGame implements PartyGame {
  phase: Phase = 'lobby';
  settings: Settings = { ...DEFAULT_SETTINGS };
  match: Match | null = null;
  results: ResultsView | null = null;
  readonly players = new Map<string, Player>();
  /** Rejoin keys of players the big screen kicked. They can only come back by joining again. */
  private readonly kicked = new Set<string>();
  private readonly clients = new Map<PartyClient, ClientState>();
  private readonly dictionary: Dictionary;
  private readonly bank: PromptBank;
  private readonly onPlayersChanged: () => void;
  private readonly onStop: () => void;
  private timer?: ReturnType<typeof setTimeout>;
  private readonly pruner: ReturnType<typeof setTimeout>;
  private order = 0;
  /** Letters dealt lately, most recent last, so a new match doesn't start with the same ones. */
  private readonly recent: string[] = [];

  private readonly states = new StateBatch(
    () => this.sendStates(),
    () => this.stateGapMs
  );
  /** Tests turn batching off by overriding this. */
  protected readonly stateGapMs: number = STATE_GAP_MS;

  constructor({ dictionary, onPlayersChanged = () => {}, onStop = () => {} }: FuseOptions) {
    this.dictionary = dictionary;
    this.bank = PromptBank.for(dictionary);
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
      player.leftAt = this.now();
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
    type: (from, message) => from.player && this.onType(from.player, message),
    word: (from, message) => from.player && this.onWord(from.player, message),
    react: (from, message) => from.player && this.onReact(from.player, message),
    settings: (from, message) =>
      from.isHost && this.phase === 'lobby' && this.updateSettings(message.settings),
    start: from => from.isBoss && this.startMatch(),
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

  /** A fresh fuse's length in ms, at random. Tests pin it by overriding this. */
  protected fuseMs(min: number, max: number): number {
    return min * 1000 + randomInt((max - min) * 1000 + 1);
  }

  private send(client: PartyClient, message: FuseServerMessage): void {
    client.send(message);
  }

  private broadcast(message: FuseServerMessage): void {
    for (const [client, state] of this.clients) if (state.ready) client.send(message);
  }

  private toHosts(message: FuseServerMessage): void {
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
      wins: 0,
      inMatch: false,
      lives: 0,
      letters: new Set(),
      words: 0,
      longest: null,
      earned: 0,
      lastReact: 0,
      heckled: 0,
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
    const match = this.match;
    if (match && match.seats.includes(playerId) && this.phase !== 'results') {
      // If they had the bomb, it goes on round the table, with the same letters and fuse.
      const successor =
        match.holder === playerId && this.phase === 'turn' ? this.nextHolder(playerId) : null;
      match.seats.splice(match.seats.indexOf(playerId), 1);
      match.out = match.out.filter(id => id !== playerId);
      if (this.isOver()) {
        // Too few left to play: a match that hadn't got going yet is called off.
        if (this.phase === 'countdown') this.toLobby();
        else this.finishMatch();
        return;
      }
      if (successor) {
        this.startTurn(successor, true);
        return;
      }
    }
    this.broadcastState();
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
    for (const player of this.players.values()) {
      if (player.connected && (!vip || player.order < vip.order)) vip = player;
    }
    return vip?.id ?? null;
  }

  private updateSettings(input: unknown): void {
    if (typeof input !== 'object' || input === null) return;
    const { lives, fuse, prompts } = input as Record<string, unknown>;
    const next = { ...this.settings };
    if (typeof lives === 'number' && LIVES_OPTIONS.includes(lives)) next.lives = lives;
    if (typeof fuse === 'string' && FUSES.has(fuse)) next.fuse = fuse as FuseLength;
    if (typeof prompts === 'string' && LEVELS.has(prompts)) next.prompts = prompts as PromptLevel;
    this.settings = next;
    this.broadcastState();
  }

  // ---------------------------------------------------------------- the match

  private fuseOption() {
    return FUSE_OPTIONS.find(option => option.id === this.settings.fuse) ?? FUSE_OPTIONS[1];
  }

  private startMatch(): void {
    if (this.phase !== 'lobby' && this.phase !== 'results') return;
    const playing = [...this.players.values()]
      .filter(p => p.connected)
      .sort((a, b) => a.order - b.order);
    if (playing.length === 0) return;
    const lives = this.settings.lives;
    for (const player of this.players.values()) {
      player.inMatch = player.connected;
      player.lives = player.inMatch ? lives : 0;
      player.letters = new Set();
      player.words = 0;
      player.longest = null;
      player.earned = 0;
      player.heckled = 0;
    }
    const now = this.now();
    this.match = {
      seats: playing.map(p => p.id),
      out: [],
      startsAt: now + COUNTDOWN_MS,
      holder: null,
      prompt: '',
      used: new Set(),
      explodesAt: 0,
      turn: 0,
      turnStartedAt: now,
      typing: '',
      played: 0,
      solo: playing.length === 1,
      maxLives: Math.max(MAX_LIVES, lives),
      lastWord: null,
      longest: null,
      best: {},
      boom: null,
    };
    this.results = null;
    this.phase = 'countdown';
    this.broadcastState();
    this.schedule(COUNTDOWN_MS, () => {
      const match = this.match!;
      // The bomb starts with someone at random.
      const first = match.seats[randomInt(match.seats.length)];
      this.lightFuse();
      this.startTurn(first, false);
    });
  }

  private tier(): Tier {
    const level = this.settings.prompts;
    if (level === 'easy') return 0;
    if (level === 'medium') return 1;
    if (level === 'hard') return 2;
    const match = this.match!;
    const seats = match.seats.length;
    if (match.played >= Math.max(20, seats * 5)) return 2;
    if (match.played >= Math.max(8, seats * 2)) return 1;
    return 0;
  }

  /** A fresh, secret fuse. */
  private lightFuse(): void {
    const { min, max } = this.fuseOption();
    this.match!.explodesAt = this.now() + this.fuseMs(min, max);
  }

  /** Hands the bomb to a player, with new letters unless `keepPrompt`, and sets it ticking. */
  private startTurn(holder: string, keepPrompt: boolean): void {
    const match = this.match!;
    match.holder = holder;
    if (!keepPrompt || !match.prompt) {
      match.prompt = this.bank.pick(this.tier(), this.recent);
    }
    match.turn += 1;
    match.turnStartedAt = this.now();
    match.typing = '';
    match.boom = null;
    this.phase = 'turn';
    this.broadcastState();
    this.schedule(match.explodesAt - this.now(), () => this.explode());
  }

  /** Who gets the bomb after `from`: the next player round the table with lives and a phone. */
  private nextHolder(from: string): string {
    const match = this.match!;
    const seats = match.seats;
    const start = Math.max(0, seats.indexOf(from));
    const alive = (id: string) => (this.players.get(id)?.lives ?? 0) > 0;
    for (const needPhone of [true, false]) {
      for (let step = 1; step <= seats.length; step += 1) {
        const id = seats[(start + step) % seats.length];
        if (alive(id) && (!needPhone || this.players.get(id)!.connected)) return id;
      }
    }
    return from;
  }

  private alive(): Player[] {
    return this.match!.seats.map(id => this.players.get(id)!).filter(p => p.lives > 0);
  }

  private isOver(): boolean {
    const alive = this.alive().length;
    return this.match!.solo ? alive === 0 : alive <= 1;
  }

  private holderOf(player: Player): boolean {
    return this.phase === 'turn' && this.match?.holder === player.id;
  }

  private onType(player: Player, message: Incoming<'type'>): void {
    const match = this.match;
    if (!match || !this.holderOf(player) || message.turn !== match.turn) return;
    const text = cleanWord(message.text);
    if (text === match.typing) return;
    match.typing = text;
    this.broadcast({ t: 'typing', turn: match.turn, text });
  }

  private onWord(player: Player, message: Incoming<'word'>): void {
    const match = this.match;
    if (!match || !this.holderOf(player) || message.turn !== match.turn) return;
    const typed = cleanWord(message.text);
    if (!typed) return;
    match.typing = typed;
    const verdict = (word: string): WordResult => {
      if (!word.includes(match.prompt)) return 'noprompt';
      if (word.length <= match.prompt.length) return 'short';
      if (!this.dictionary.has(word)) return 'invalid';
      if (match.used.has(word)) return 'used';
      return 'ok';
    };
    let word = typed;
    let result = verdict(typed);
    // Not a word, or missing the letters: maybe a finger slipped onto the next key. A real word that
    // misses the letters was meant as typed, so it isn't changed into a different one.
    if (result === 'invalid' || (result === 'noprompt' && !this.dictionary.has(typed))) {
      const fixed = fixTypo(typed, candidate => verdict(candidate) === 'ok');
      if (fixed) {
        word = fixed;
        result = 'ok';
      }
    }
    const tried = (result: WordResult, extra: Partial<TriedMessage> = {}) =>
      this.broadcast({ t: 'tried', pid: player.id, word, result, ...extra });
    if (result !== 'ok') return tried(result);

    match.used.add(word);
    match.played += 1;
    player.words += 1;
    if (!player.longest || word.length > player.longest.length) player.longest = word;
    if (!match.longest || word.length > match.longest.word.length) {
      match.longest = { pid: player.id, word };
    }
    match.lastWord = { pid: player.id, word };
    this.noteHighlights(player, word);

    let fresh = '';
    for (const letter of BONUS_LETTERS) {
      if (word.includes(letter) && !player.letters.has(letter)) {
        player.letters.add(letter);
        fresh += letter;
      }
    }
    let life = false;
    if (player.letters.size === BONUS_LETTERS.length) {
      player.letters = new Set();
      if (player.lives < match.maxLives) {
        player.lives += 1;
        player.earned += 1;
        life = true;
      }
    }
    tried('ok', { fresh, ...(life && { life }), ...(word !== typed && { typed }) });
    this.addTime();
    this.startTurn(this.nextHolder(player.id), false);
  }

  /** Keeps the best word so far for each highlight: the closest shave, quickest, and hardest. */
  private noteHighlights(player: Player, word: string): void {
    const match = this.match!;
    const now = this.now();
    const award = (kind: AwardKind, value: number): Award => ({
      kind,
      pid: player.id,
      word,
      prompt: match.prompt,
      value,
    });
    const keep = (candidate: Award, lowerWins = true): void => {
      const kind = candidate.kind as keyof Match['best'];
      const held = match.best[kind];
      if (!held || (lowerWins ? candidate.value < held.value : candidate.value > held.value)) {
        match.best[kind] = candidate;
      }
    };
    keep(award('closest', Math.max(0, match.explodesAt - now)));
    keep(award('quickest', Math.max(0, now - match.turnStartedAt)));
    keep(award('hardest', this.bank.count(match.prompt)));
  }

  /**
   * Up to AWARDS_SHOWN highlights, picked at random from those the match had, each to a different
   * player (and not whoever has the longest word) where that's possible, so the glory goes round.
   */
  private pickAwards(): Award[] {
    const match = this.match!;
    const candidates: Award[] = Object.values(match.best);
    let heckled: Player | undefined;
    for (const id of match.seats) {
      const player = this.players.get(id);
      if (player && player.heckled >= MIN_HECKLES && player.heckled > (heckled?.heckled ?? 0)) {
        heckled = player;
      }
    }
    if (heckled) {
      candidates.push({
        kind: 'heckled',
        pid: heckled.id,
        word: '',
        prompt: '',
        value: heckled.heckled,
      });
    }
    // Shuffled, so a match with every highlight shows a different few each time.
    for (let i = candidates.length - 1; i > 0; i -= 1) {
      const j = randomInt(i + 1);
      [candidates[i], candidates[j]] = [candidates[j], candidates[i]];
    }
    const picked: Award[] = [];
    const taken = new Set(match.longest ? [match.longest.pid] : []);
    for (const award of candidates) {
      if (picked.length < AWARDS_SHOWN && !taken.has(award.pid)) {
        picked.push(award);
        taken.add(award.pid);
      }
    }
    for (const award of candidates) {
      if (picked.length < AWARDS_SHOWN && !picked.includes(award)) picked.push(award);
    }
    return picked.sort((a, b) => AWARD_ORDER.indexOf(a.kind) - AWARD_ORDER.indexOf(b.kind));
  }

  /**
   * A word buys the bomb a little time: the fuse's whole bonus when it's nearly out, less the more is
   * left, and never past the fuse's longest. Then everyone gets at least a turn's minimum with it.
   */
  private addTime(): void {
    const match = this.match!;
    const { max, turn, bonus } = this.fuseOption();
    const now = this.now();
    const left = Math.max(0, match.explodesAt - now);
    const added = bonus * 1000 * Math.max(0, 1 - left / (max * 1000));
    match.explodesAt = Math.max(now + left + added, now + turn * 1000);
  }

  private onReact(player: Player, message: Incoming<'react'>): void {
    if (this.phase === 'lobby' || this.holderOf(player)) return;
    const e = message.e;
    if (typeof e !== 'number' || !Number.isInteger(e) || e < 0 || e >= REACTIONS.length) return;
    const now = this.now();
    if (now - player.lastReact < REACT_EVERY_MS) return;
    player.lastReact = now;
    const holder = this.phase === 'turn' && this.match?.holder;
    if (holder) {
      const target = this.players.get(holder);
      if (target) target.heckled += 1;
    }
    this.toHosts({ t: 'react', pid: player.id, e });
  }

  private explode(): void {
    const match = this.match;
    if (!match || this.phase !== 'turn' || !match.holder) return;
    const victim = this.players.get(match.holder);
    if (!victim) return;
    const examples = this.bank.examples(match.prompt, match.used);
    match.boom = {
      step: 'boom',
      victim: victim.id,
      prompt: match.prompt,
      examples,
      played: null,
      out: false,
    };
    this.phase = 'boom';
    this.broadcastState();
    this.schedule(BOOM_STEP_MS.boom, () => this.loseLife());
  }

  /** The second step after a boom: the victim loses a life, which may knock them out. */
  private loseLife(): void {
    const match = this.match!;
    const boom = match.boom!;
    const victim = this.players.get(boom.victim);
    // A victim removed during the bang has nothing left to lose.
    if (victim && match.seats.includes(victim.id)) {
      victim.lives = Math.max(0, victim.lives - 1);
      boom.out = victim.lives === 0;
      if (boom.out) match.out.push(victim.id);
    }
    this.boomStep('life', () => this.boomStep('examples', () => this.playConsolation()));
  }

  /**
   * The last step: the first example is played for the victim, as a consolation, and the bomb moves
   * on with it. It's used up like any other word. The last boom of a match sends it nowhere.
   */
  private playConsolation(): void {
    const match = this.match!;
    const boom = match.boom!;
    const next = (): void => {
      if (this.isOver()) {
        this.finishMatch();
        return;
      }
      this.lightFuse();
      // New letters, since everyone has just seen words for the old ones.
      this.startTurn(this.nextHolder(boom.victim), false);
    };
    boom.played = this.isOver() ? null : (boom.examples[0] ?? null);
    if (!boom.played) {
      next();
      return;
    }
    match.used.add(boom.played);
    this.boomStep('played', next);
  }

  /** Moves the scene after a boom on to `step`, and then to `then` once it's had its time. */
  private boomStep(step: BoomStep, then: () => void): void {
    this.match!.boom!.step = step;
    this.broadcastState();
    this.schedule(BOOM_STEP_MS[step], then);
  }

  private finishMatch(): void {
    this.cancelScheduled();
    const match = this.match!;
    const alive = this.alive();
    const byId = (id: string) => this.players.get(id)!;
    // The survivor first, then everyone else, last out first.
    const order = [...alive, ...match.out.toReversed().map(byId)];
    const standings: Standing[] = order.map((player, index) => ({
      id: player.id,
      place: index + 1,
      words: player.words,
      longest: player.longest,
      earned: player.earned,
    }));
    if (!match.solo && alive.length === 1) alive[0].wins += 1;
    this.results = {
      standings,
      solo: match.solo,
      longest: match.longest,
      awards: this.pickAwards(),
      played: match.played,
    };
    match.holder = null;
    match.boom = null;
    this.phase = 'results';
    this.broadcastState();
  }

  private toLobby(): void {
    this.cancelScheduled();
    this.phase = 'lobby';
    this.match = null;
    this.results = null;
    for (const player of this.players.values()) player.inMatch = false;
    this.broadcastState();
  }

  // ---------------------------------------------------------------- state

  /** Seating order: the match's seats, then everyone else by join order. */
  private seated(): Player[] {
    const seats = this.match?.seats ?? [];
    const rest = [...this.players.values()]
      .filter(p => !seats.includes(p.id))
      .sort((a, b) => a.order - b.order);
    return [...seats.map(id => this.players.get(id)!), ...rest];
  }

  private publicPlayers(): PlayerView[] {
    return this.seated().map(player => ({
      id: player.id,
      name: player.name,
      avatar: player.avatar,
      color: player.color,
      connected: player.connected,
      wins: player.wins,
      inMatch: player.inMatch,
      lives: player.lives,
      letters: [...BONUS_LETTERS].filter(letter => player.letters.has(letter)).join(''),
      words: player.words,
    }));
  }

  private matchView(match: Match): MatchView {
    const turn = this.phase === 'turn';
    return {
      startsAt: match.startsAt,
      holder: match.holder,
      next: turn && match.holder ? this.nextHolder(match.holder) : null,
      prompt: this.phase === 'countdown' ? '' : match.prompt,
      turn: match.turn,
      turnStartedAt: match.turnStartedAt,
      typing: match.typing,
      tier: this.tier(),
      played: match.played,
      maxLives: match.maxLives,
      solo: match.solo,
      lastWord: match.lastWord,
      boom: match.boom,
    };
  }

  private sendState(client: PartyClient): void {
    const state = this.clients.get(client);
    if (!state) return;
    const message: StateMessage = {
      t: 'state',
      now: this.now(),
      phase: this.phase,
      settings: this.settings,
      players: this.publicPlayers(),
      vip: this.vipId(),
    };
    if (this.match) message.match = this.matchView(this.match);
    if (this.results) message.results = this.results;
    const player = state.playerId ? this.players.get(state.playerId) : undefined;
    if (player) {
      message.you = {
        id: player.id,
        name: player.name,
        avatar: player.avatar,
        color: player.color,
      };
    }
    this.send(client, message);
  }

  /** Tells everyone the state, at once or very soon (see StateBatch). Returns whether it was at once. */
  private broadcastState(): boolean {
    return this.states.update(`${this.phase} ${this.match?.turn} ${this.match?.boom?.step}`);
  }

  private sendStates(): void {
    // Built once per player, so this is the slow part with 24 phones; that's still well under a
    // millisecond per message.
    for (const [client, state] of this.clients) if (state.ready) this.sendState(client);
  }
}
