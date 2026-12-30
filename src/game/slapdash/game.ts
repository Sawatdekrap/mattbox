import { Board } from './board';
import type { Slot } from './board';
import { Echo } from './echo';
import { Elimination } from './elimination';
import { introMs } from './intros';
import type {
  MatchView,
  ModeId,
  Phase,
  PlayerView,
  ResultsView,
  Settings,
  SlapdashClientMessage,
  SlapdashServerMessage,
  Standing,
  StateMessage,
} from './messages';
import type { Contender, Mode, Table } from './mode';
import { Rush } from './rush';
import { LOOKS, modeInfo, MODES, RUSH_SECONDS } from './shared';
import type { PartyClient, PartyGame } from '../party';
import { STATE_GAP_MS, StateBatch } from '../stateBatch';
import { randomHex, randomInt } from '../random';
import { unref } from '../timers';

export const DEFAULT_SETTINGS: Settings = { mode: 'rush', rushSeconds: 60 };

/** Everyone has to hold their button together for this long, so a brush of a thumb won't start it. */
const HOLD_MS = 700;
const COUNTDOWN_MS = 3000;
/** Players who vanish from the lobby are dropped after this long. */
const LOBBY_GHOST_MS = 90_000;
const PRUNE_EVERY_MS = 10_000;

interface Player extends Contender {
  /** Public: every client sees it. */
  readonly id: string;
  /** Private to the player's own phone, which sends it back to rejoin after a reconnect. */
  key: string;
  name: string;
  order: number;
  connected: boolean;
  /** Their page is on screen. A phone that locks says so before its link drops. */
  awake: boolean;
  holding: boolean;
  leftAt: number;
  wins: number;
  inMatch: boolean;
}

type ClientMessageType = SlapdashClientMessage['t'];

/** A connected client: the big screen, or a phone that may or may not have joined as a player. */
interface ClientState {
  /** Has said hello, so it gets state updates. */
  ready: boolean;
  playerId: string | null;
}

export interface SlapdashOptions {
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

const isHalf = (value: unknown): value is 0 | 1 => value === 0 || value === 1;

/**
 * Slapdash: everyone's phone goes face up on the table, and together they're the board. Each player
 * is an icon in a colour, and any player's icon can light up on any phone.
 *
 * The game is the referee. It runs the lobby, gives the big screen time to show how to play, waits for a held start button on every phone, counts
 * down, and hands over to a mode (rush.ts, echo.ts, elimination.ts), which lights pads on the Board and is
 * told about taps. It can't know whose finger tapped a phone, so a tap counts for the icon's owner,
 * never for the phone's.
 */
export class SlapdashGame implements PartyGame {
  phase: Phase = 'lobby';
  settings: Settings = { ...DEFAULT_SETTINGS };
  results: ResultsView | null = null;
  readonly players = new Map<string, Player>();
  /** Rejoin keys of players the big screen kicked. They can only come back by joining again. */
  private readonly kicked = new Set<string>();
  readonly board = new Board((phone, message) => this.sendToPlayer(phone, message));
  private mode: Mode | null = null;
  private modeId: ModeId = 'rush';
  private startsAt = 0;
  private introAt = 0;
  private readonly clients = new Map<PartyClient, ClientState>();
  private readonly onPlayersChanged: () => void;
  private readonly timers = new Map<string, ReturnType<typeof setTimeout>>();
  private readonly pruner: ReturnType<typeof setTimeout>;
  private order = 0;

  private readonly states = new StateBatch(
    () => this.sendStates(),
    () => this.stateGapMs
  );
  /** Tests turn batching off by overriding this. */
  protected readonly stateGapMs: number = STATE_GAP_MS;

  constructor({ onPlayersChanged = () => {} }: SlapdashOptions = {}) {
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
    if (!player || this.isOnline(player.id)) return;
    player.connected = false;
    player.holding = false;
    player.leftAt = this.now();
    this.tableChanged();
    this.broadcastState();
  }

  stop(): void {
    this.states.stop();
    this.cancelAll();
    clearInterval(this.pruner);
  }

  handle(client: PartyClient, message: Record<string, unknown>): void {
    const state = this.clients.get(client);
    if (!state) return;
    const player = state.playerId ? this.players.get(state.playerId) : undefined;
    const isHost = client.role === 'host';
    // The big screen, or the VIP: the player who can pick a mode and start from their phone.
    const isBoss = isHost || (player !== undefined && player.id === this.vipId());

    switch (message.t as ClientMessageType) {
      case 'hello': {
        this.onHello(client, state, message);
        break;
      }
      case 'join': {
        if (!isHost) this.onJoin(client, state, message);
        break;
      }
      case 'hold': {
        if (player) this.onHold(player, message.on === true);
        break;
      }
      case 'awake': {
        if (player) this.onAwake(player, message.on === true);
        break;
      }
      case 'tap': {
        if (player) this.onTap(player, message);
        break;
      }
      case 'settings': {
        if (isBoss && (this.phase === 'lobby' || this.phase === 'results')) {
          this.updateSettings(message.settings);
        }
        break;
      }
      case 'start': {
        if (isBoss) this.toIntro();
        break;
      }
      case 'skip': {
        if (isBoss && this.phase === 'intro') this.toReady();
        break;
      }
      case 'lobby': {
        // The VIP can go back too, but only the big screen can stop a match that's being played.
        if (isHost || (isBoss && this.phase !== 'countdown' && this.phase !== 'play')) {
          this.toLobby();
        }
        break;
      }
      case 'kick': {
        if (isHost && typeof message.pid === 'string') this.kick(message.pid);
        break;
      }
      default: {
        break;
      }
    }
  }

  /** Runs fn after ms, replacing what was scheduled under this key. Tests override this. */
  protected schedule(key: string, ms: number, fn: () => void): void {
    clearTimeout(this.timers.get(key));
    this.timers.set(key, setTimeout(fn, Math.max(0, ms)));
  }

  protected cancel(key: string): void {
    clearTimeout(this.timers.get(key));
    this.timers.delete(key);
  }

  protected cancelAll(): void {
    for (const timer of this.timers.values()) clearTimeout(timer);
    this.timers.clear();
  }

  /** The time now. Tests move it by overriding this. */
  protected now(): number {
    return Date.now();
  }

  /** A random integer in [0, max). Tests pin it by overriding this. */
  protected random(max: number): number {
    return randomInt(max);
  }

  private send(client: PartyClient, message: SlapdashServerMessage): void {
    client.send(message);
  }

  private sendToPlayer(playerId: string, message: SlapdashServerMessage): void {
    for (const [client, state] of this.clients) {
      if (state.playerId === playerId) this.send(client, message);
    }
  }

  private sendToHost(message: SlapdashServerMessage): void {
    for (const [client, state] of this.clients) {
      if (client.role === 'host' && state.ready) this.send(client, message);
    }
  }

  private isOnline(playerId: string): boolean {
    for (const state of this.clients.values()) if (state.playerId === playerId) return true;
    return false;
  }

  // ---------------------------------------------------------------- players

  private onHello(client: PartyClient, state: ClientState, message: Record<string, unknown>): void {
    state.ready = true;
    if (client.role === 'host') {
      this.send(client, this.stateFor(state));
      return;
    }
    const key = typeof message.pid === 'string' ? message.pid : undefined;
    if (key && this.kicked.has(key)) {
      this.send(client, { t: 'kicked' });
      this.send(client, this.stateFor(state));
      return;
    }
    let player = key ? this.playerByKey(key) : undefined;
    // A phone from an earlier game, or one that was pruned: quietly re-create it from its memory.
    if (!player && typeof message.name === 'string' && message.name.trim()) {
      player = this.addPlayer(key, message.name, message.look);
    }
    if (player) this.attach(client, state, player);
    else this.send(client, this.stateFor(state));
  }

  private onJoin(client: PartyClient, state: ClientState, message: Record<string, unknown>): void {
    state.ready = true;
    let player = state.playerId ? this.players.get(state.playerId) : undefined;
    if (player) player.name = cleanName(message.name);
    else player = this.addPlayer(undefined, message.name, message.look);
    this.attach(client, state, player);
  }

  private attach(client: PartyClient, state: ClientState, player: Player): void {
    state.playerId = player.id;
    player.connected = true;
    player.awake = true;
    // A page that has just loaded isn't being held.
    player.holding = false;
    this.send(client, { t: 'you', pid: player.key, name: player.name, look: player.look });
    this.tableChanged();
    // They're waiting to see this.
    if (!this.broadcastState()) this.send(client, this.stateFor(state));
    if (this.phase === 'play') this.board.resend(player.id);
  }

  private playerByKey(key: string): Player | undefined {
    for (const player of this.players.values()) if (player.key === key) return player;
    return undefined;
  }

  private addPlayer(key: string | undefined, name: unknown, wanted: unknown): Player {
    const used = new Set([...this.players.values()].map(player => player.look));
    const free = LOOKS.map((_, look) => look).filter(look => !used.has(look));
    const newKey = () => randomHex(8);
    const player: Player = {
      id: randomHex(8),
      key: key && /^[a-z0-9]{6,32}$/i.test(key) && !this.playerByKey(key) ? key : newKey(),
      name: cleanName(name),
      // The one they had before, if it's free: the big screen may have reloaded.
      look: free.find(look => look === wanted) ?? free[0] ?? this.order % LOOKS.length,
      order: ++this.order,
      connected: true,
      awake: true,
      holding: false,
      leftAt: 0,
      wins: 0,
      inMatch: false,
      out: false,
      score: 0,
      tapMs: null,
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
    if (this.mode && player.inMatch) {
      if (this.contenders().length === 0) return this.toLobby();
      this.tableChanged();
      this.mode?.left(playerId);
    } else {
      this.tableChanged();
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

  /** The longest-standing connected player. */
  private vipId(): string | null {
    let vip: Player | undefined;
    for (const player of this.players.values()) {
      if (player.connected && (!vip || player.order < vip.order)) vip = player;
    }
    return vip?.id ?? null;
  }

  private updateSettings(input: unknown): void {
    if (typeof input !== 'object' || input === null) return;
    const { mode, rushSeconds } = input as Record<string, unknown>;
    const known = MODES.find(info => info.id === mode);
    if (known) this.settings.mode = known.id;
    if (typeof rushSeconds === 'number' && RUSH_SECONDS.includes(rushSeconds)) {
      this.settings.rushSeconds = rushSeconds;
    }
    this.broadcastState();
  }

  // ---------------------------------------------------------------- getting going

  private here(): Player[] {
    return [...this.players.values()].filter(player => player.connected);
  }

  private enoughPlayers(): boolean {
    return this.here().length >= modeInfo(this.settings.mode).minPlayers;
  }

  private toLobby(): void {
    this.cancelAll();
    this.mode = null;
    this.results = null;
    this.phase = 'lobby';
    for (const player of this.players.values()) {
      player.inMatch = false;
      player.holding = false;
    }
    this.broadcastState();
  }

  /** The big screen acts out how to play, and the phones say to look at it. */
  private toIntro(): void {
    if ((this.phase !== 'lobby' && this.phase !== 'results') || !this.enoughPlayers()) return;
    this.toLobby();
    this.phase = 'intro';
    this.introAt = this.now();
    this.broadcastState();
    this.schedule('step', introMs(this.settings.mode), () => this.toReady());
  }

  /** Phones on the table, please. */
  private toReady(): void {
    this.cancelAll();
    this.phase = 'ready';
    this.broadcastState();
  }

  private onHold(player: Player, on: boolean): void {
    if (this.phase !== 'ready' || player.holding === on) return;
    player.holding = on;
    this.checkHolds();
    this.broadcastState();
  }

  /** Starts the countdown once every phone is held, and calls it off if one lets go too soon. */
  private checkHolds(): void {
    if (this.phase !== 'ready') return;
    if (this.enoughPlayers() && this.here().every(player => player.holding)) {
      this.schedule('hold', HOLD_MS, () => this.countDown());
    } else {
      this.cancel('hold');
    }
  }

  private countDown(): void {
    this.modeId = this.settings.mode;
    for (const player of this.players.values()) {
      player.inMatch = player.connected;
      player.holding = false;
      player.out = false;
      player.score = 0;
      player.tapMs = null;
    }
    this.phase = 'countdown';
    this.startsAt = this.now() + COUNTDOWN_MS;
    this.broadcastState();
    this.schedule('step', COUNTDOWN_MS, () => this.play());
  }

  // ---------------------------------------------------------------- playing

  private contenders(): Player[] {
    return [...this.players.values()].filter(player => player.inMatch);
  }

  private readonly table: Table = {
    board: this.board,
    contenders: () => this.contenders(),
    now: () => this.now(),
    schedule: (key, ms, fn) => this.schedule(key, ms, fn),
    cancel: key => this.cancel(key),
    random: max => this.random(max),
    update: () => this.broadcastState(),
    scored: player => this.sendToHost({ t: 'score', id: player.id, score: player.score }),
    note: note => this.sendToHost({ t: 'note', note }),
    right: (slot, look) => this.sendToPlayer(slot.phone, { t: 'right', half: slot.half, look }),
    finish: (ranking, winners) => this.finish(ranking, winners),
  };

  private play(): void {
    if (this.contenders().length === 0) return this.toLobby();
    this.phase = 'play';
    this.board.setPhones(this.phonesOnTable());
    this.mode = this.createMode();
    this.mode.start();
  }

  private createMode(): Mode {
    switch (this.modeId) {
      case 'rush': {
        return new Rush(this.table, this.settings.rushSeconds * 1000);
      }
      case 'echo': {
        return new Echo(this.table);
      }
      case 'elimination': {
        return new Elimination(this.table);
      }
    }
  }

  private phonesOnTable(): string[] {
    return this.contenders()
      .filter(player => player.connected && player.awake)
      .map(player => player.id);
  }

  /** A phone came, went, locked or woke. */
  private tableChanged(): void {
    this.checkHolds();
    if (this.phase !== 'play' || !this.mode) return;
    const { changed, lost } = this.board.setPhones(this.phonesOnTable());
    if (changed) this.mode.phonesChanged(lost);
  }

  private onAwake(player: Player, on: boolean): void {
    if (player.awake === on) return;
    player.awake = on;
    if (!on) player.holding = false;
    this.tableChanged();
    this.broadcastState();
  }

  private onTap(player: Player, message: Record<string, unknown>): void {
    if (this.phase !== 'play' || !this.mode || !isHalf(message.half)) return;
    const slot: Slot = { phone: player.id, half: message.half };
    if (!this.board.slots().some(at => at.phone === slot.phone && at.half === slot.half)) return;
    const cell = this.board.at(slot);
    // What they tapped has already gone, or changed under their finger.
    if ((cell?.n ?? 0) !== message.n) return;
    const ms = typeof message.ms === 'number' && message.ms >= 0 ? message.ms : 0;
    this.mode.tap(slot, cell, ms);
  }

  private finish(ranking: string[][], winners: string[]): void {
    this.cancelAll();
    this.mode = null;
    const together = this.modeId === 'echo' || this.contenders().length === 1;
    const standings: Standing[] = [];
    for (const group of ranking) {
      const place = standings.length + 1;
      for (const id of group) {
        const player = this.players.get(id);
        if (player) standings.push({ id, place, score: player.score });
      }
    }
    if (!together) {
      for (const id of winners) {
        const player = this.players.get(id);
        if (player) player.wins += 1;
      }
    }
    this.results = { mode: this.modeId, together, winners: [...winners], standings };
    this.phase = 'results';
    this.broadcastState();
  }

  // ---------------------------------------------------------------- views

  /** Tells everyone the state, at once or very soon (see StateBatch). Returns whether it was at once. */
  private broadcastState(): boolean {
    return this.states.update(`${this.phase} ${this.mode?.view().stage}`);
  }

  private sendStates(): void {
    const shared = this.stateFor();
    for (const [client, state] of this.clients) {
      if (!state.ready) continue;
      this.send(client, state.playerId ? { ...shared, you: state.playerId } : shared);
    }
  }

  private stateFor(state?: ClientState): StateMessage {
    return {
      t: 'state',
      now: this.now(),
      phase: this.phase,
      players: [...this.players.values()].map(player => this.playerView(player)),
      settings: { ...this.settings },
      vip: this.vipId(),
      you: state?.playerId ?? null,
      ...(this.phase === 'intro' && { introAt: this.introAt }),
      ...((this.phase === 'countdown' || this.phase === 'play') && { match: this.matchView() }),
      ...(this.phase === 'results' && this.results && { results: this.results }),
    };
  }

  private playerView(player: Player): PlayerView {
    const { id, name, look, connected, wins, holding, inMatch, out, score, tapMs } = player;
    return { id, name, look, connected, wins, holding, inMatch, out, score, tapMs };
  }

  private matchView(): MatchView {
    return {
      mode: this.modeId,
      stage: 'go',
      startsAt: this.startsAt,
      endsAt: null,
      round: 0,
      turn: null,
      length: 0,
      done: 0,
      lives: 0,
      justOut: [],
      ...this.mode?.view(),
    };
  }
}
