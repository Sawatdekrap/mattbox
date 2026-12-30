import {
  cleanDetail,
  cleanScore,
  compareScores,
  durationMs,
  isEventKind,
  isMinigameId,
  levelForRound,
  LIVES,
  MINIGAME_IDS,
  MINIGAMES,
  passes,
  threshold,
} from './minigames';
import type { Detail, MinigameId } from './minigames';
import { tutorialMs, tutorialSteps } from './tutorials';
import type { PartyClient, PartyGame } from '../party';
import { STATE_GAP_MS, StateBatch } from '../stateBatch';
import { randomHex, randomInt } from '../random';
import { unref } from '../timers';

export const COLORS = [
  '#FF5DA2',
  '#FFC93C',
  '#34E0A1',
  '#4DD8FF',
  '#FF8A3D',
  '#C9A7FF',
  '#B5F23D',
  '#FF5A4E',
  '#00C2A8',
  '#FFB3D9',
  '#8FA8FF',
  '#E8B04B',
];

export type Phase = 'lobby' | 'announce' | 'tutorial' | 'intro' | 'play' | 'results' | 'winner';

/** The title and instruction, before a minigame's tutorial. */
export const ANNOUNCE_MS = 3500;
/** The title and instruction, before the minigame starts on every phone. */
export const INTRO_MS = 4000;
/** The results between minigames: scores, the threshold, and who lost a life. */
export const RESULTS_MS = 6500;
/** Scores sent just before the buzzer still count. */
export const SCORE_GRACE_MS = 600;
/**
 * Once everyone still in has finished, the round ends this soon after: long enough for each phone's
 * finish (such as Head Count's count-up) to play out before the results.
 */
export const EARLY_END_MS = 2000;
/** Players who vanish from the lobby are dropped after this long. */
const LOBBY_GHOST_MS = 90_000;
const PRUNE_EVERY_MS = 10_000;
/** Milestones a phone can send each second. More are dropped, so a phone can't flood the big screen. */
const EVENTS_PER_SECOND = 8;
/** In liveRank minigames, phones hear their running place at most this often. */
export const RANK_EVERY_MS = 300;

interface Player {
  /** Public: every client sees it. */
  id: string;
  /** Private to the player's own phone, which sends it back to rejoin after a reconnect. */
  key: string;
  name: string;
  color: string;
  order: number;
  connected: boolean;
  leftAt: number;
  /** In the current match. Players who join during one wait for the next. */
  inMatch: boolean;
  lives: number;
}

interface Score {
  value: number;
  final: boolean;
  detail?: Detail;
}

interface Round {
  /** Counts from 1 within the match. */
  n: number;
  game: MinigameId;
  /** Difficulty: the round's number from 0. */
  level: number;
  seed: number;
  threshold: number;
  /** When the round's tutorial begins, or null if it has none. */
  tutorialAt: number | null;
  /** Players who have voted to skip the tutorial. */
  skips: Set<string>;
  /** When play starts and ends. Only a guess until the tutorial is over. */
  startsAt: number;
  endsAt: number;
  scores: Map<string, Score>;
}

export interface ResultRow {
  id: string;
  score: number | null;
  detail?: Detail;
  pass: boolean;
  lostLife: boolean;
  /** Failed, but everyone else still in failed too, and this was the best of them. */
  saved: boolean;
  /** Already out when the round began: played for a way back in, with no life to lose. */
  ghost: boolean;
  /** Out, but came first, so got a life back. */
  revived: boolean;
  eliminated: boolean;
  lives: number;
}

interface Results {
  n: number;
  game: MinigameId;
  level: number;
  /** The round's seed, so screens can rebuild what was played, such as Slice's shape. */
  seed: number;
  threshold: number;
  /** Best first. */
  rows: ResultRow[];
}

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
  /** The big screen, or the VIP: the longest-standing player, who can start matches from their phone. */
  isBoss: boolean;
}

type Message = Record<string, unknown>;

export interface GauntletOptions {
  /** Called when players join or are removed, so the lobby's player count stays current. */
  onPlayersChanged?: () => void;
  /** Picks the next minigames. Tests pass a fixed order. */
  shuffle?: (games: MinigameId[]) => MinigameId[];
}

function cleanName(name: unknown): string {
  const clean = (typeof name === 'string' ? name : '')
    .replaceAll(/[\p{Cc}<>]/gu, '')
    .trim()
    .slice(0, 16);
  return clean || 'Mystery guest';
}

const newId = () => randomHex(8);

function shuffled<T>(items: T[]): T[] {
  const out = [...items];
  for (let index = out.length - 1; index > 0; index -= 1) {
    const other = randomInt(index + 1);
    [out[index], out[other]] = [out[other], out[index]];
  }
  return out;
}

/**
 * Gauntlet: a battle royale of ten-second minigames. Everyone starts with LIVES lives. Each round
 * the big screen shows a minigame's title and instruction, everyone plays it on their phone, and
 * anyone who doesn't reach the round's threshold loses a life. The threshold starts easy and rises
 * every round, and from HARD_FROM_LEVEL the minigames get harder too, so lives go faster and faster.
 * The last player standing wins.
 *
 * Phases run lobby → (intro → play → results)… → winner, then back to the lobby or a new match.
 * With tutorials on, a minigame gets announce and tutorial phases before its intro, the first time it
 * comes up in the party. The tutorial ends early if every connected player votes to skip it.
 * Phones play the minigame themselves, so taps aren't held up by the network, and report their
 * score. The server picks the minigame, its seed (so every phone builds the same one), keeps time,
 * and decides who loses a life.
 *
 * Messages are `{ t: '<type>', ... }` objects, as in Wobble.
 */
export class GauntletGame implements PartyGame {
  phase: Phase = 'lobby';
  round: Round | null = null;
  results: Results | null = null;
  winner: string | null = null;
  readonly players = new Map<string, Player>();
  /** Rejoin keys of players the big screen kicked. They can only come back by joining again. */
  private readonly kicked = new Set<string>();
  private readonly clients = new Map<PartyClient, ClientState>();
  private readonly onPlayersChanged: () => void;
  private readonly shuffle: (games: MinigameId[]) => MinigameId[];
  private timer?: ReturnType<typeof setTimeout>;
  private readonly pruner: ReturnType<typeof setTimeout>;
  private order = 0;
  /** How many players the match started with. One alone plays until they're out. */
  private matchSize = 0;
  private deck: MinigameId[] = [];
  /** The minigames the big screen has picked to play, in MINIGAME_IDS order. All of them at first. */
  games: MinigameId[] = [...MINIGAME_IDS];
  /** Whether minigames show their tutorial the first time they come up. */
  tutorials = true;
  /** Minigames whose tutorial has been shown. Kept from match to match, for as long as the party. */
  private readonly taught = new Set<MinigameId>();
  /** When each player's recent milestones arrived, to rate-limit them. */
  private readonly eventTimes = new Map<string, number[]>();
  /** Pending send of running places, in liveRank minigames. */
  private rankTimer?: ReturnType<typeof setTimeout>;

  private readonly states = new StateBatch(
    () => this.sendStates(),
    () => this.stateGapMs
  );
  /** Tests turn batching off by overriding this. */
  protected readonly stateGapMs: number = STATE_GAP_MS;

  constructor({ onPlayersChanged = () => {}, shuffle = shuffled }: GauntletOptions = {}) {
    this.onPlayersChanged = onPlayersChanged;
    this.shuffle = shuffle;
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
      // They may have been the only one who hadn't voted to skip.
      this.skipIfAgreed();
    }
  }

  stop(): void {
    this.states.stop();
    this.cancelScheduled();
    clearInterval(this.pruner);
    clearTimeout(this.rankTimer);
  }

  handle(client: PartyClient, message: Message): void {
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
    this.handlers.get(message.t)?.(sender, message);
  }

  /** What each message does, and who may send it. */
  private readonly handlers = new Map<string, (from: Sender, message: Message) => void>([
    ['hello', (from, message) => this.onHello(from.client, from.state, message)],
    ['join', (from, message) => !from.isHost && this.onJoin(from.client, from.state, message)],
    ['start', from => from.isBoss && this.startMatch()],
    ['lobby', from => (from.isHost || (from.isBoss && this.phase === 'winner')) && this.toLobby()],
    ['games', (from, message) => from.isHost && this.onGames(message)],
    ['tutorials', (from, message) => from.isHost && this.onTutorials(message)],
    ['kick', (from, message) => from.isHost && this.kick(message.pid)],
    ['skip', (from, message) => from.player && this.onSkip(from.player, message)],
    ['score', (from, message) => from.player && this.onScore(from.player, message)],
    ['event', (from, message) => from.player && this.onEvent(from.player, message)],
  ]);

  /** Runs fn after ms, replacing whatever was scheduled. Tests drive time by overriding this. */
  protected schedule(ms: number, fn: () => void): void {
    clearTimeout(this.timer);
    this.timer = setTimeout(fn, Math.max(0, ms));
  }

  protected cancelScheduled(): void {
    clearTimeout(this.timer);
    this.timer = undefined;
  }

  private broadcast(message: object, role?: 'host'): void {
    for (const [client, state] of this.clients) {
      if (state.ready && (!role || client.role === role)) client.send(message);
    }
  }

  private isOnline(playerId: string): boolean {
    for (const state of this.clients.values()) if (state.playerId === playerId) return true;
    return false;
  }

  // ---------------------------------------------------------------- players

  private onHello(client: PartyClient, state: ClientState, message: Message): void {
    state.ready = true;
    if (client.role === 'host') {
      this.sendState(client);
      return;
    }
    const key = typeof message.pid === 'string' ? message.pid : undefined;
    if (key && this.kicked.has(key)) {
      client.send({ t: 'kicked' });
      this.sendState(client);
      return;
    }
    let player = key ? this.playerByKey(key) : undefined;
    // A phone from an earlier game, or one that was pruned: quietly re-create it from its memory.
    if (!player && typeof message.name === 'string' && message.name.trim()) {
      player = this.addPlayer(key, message.name);
    }
    if (player) {
      this.attach(client, state, player);
    } else {
      this.sendState(client);
    }
  }

  private onJoin(client: PartyClient, state: ClientState, message: Message): void {
    state.ready = true;
    let player = state.playerId ? this.players.get(state.playerId) : undefined;
    if (player) {
      player.name = cleanName(message.name);
    } else {
      player = this.addPlayer(undefined, message.name);
    }
    this.attach(client, state, player);
  }

  private attach(client: PartyClient, state: ClientState, player: Player): void {
    state.playerId = player.id;
    player.connected = true;
    client.send({ t: 'you', pid: player.key, name: player.name });
    // They're waiting to see this.
    if (!this.broadcastState()) this.sendState(client);
  }

  private playerByKey(key: string): Player | undefined {
    for (const player of this.players.values()) if (player.key === key) return player;
    return undefined;
  }

  private addPlayer(key: string | undefined, name: unknown): Player {
    const used = new Set([...this.players.values()].map(p => p.color));
    const player: Player = {
      id: newId(),
      key: key && /^[a-z0-9]{6,32}$/i.test(key) && !this.playerByKey(key) ? key : newId(),
      name: cleanName(name),
      color: COLORS.find(color => !used.has(color)) ?? COLORS[this.order % COLORS.length],
      order: ++this.order,
      connected: true,
      leftAt: 0,
      inMatch: false,
      lives: 0,
    };
    this.players.set(player.id, player);
    this.onPlayersChanged();
    return player;
  }

  /** The big screen kicks a player, in the lobby only. Takes their public id. */
  private kick(playerId: unknown): void {
    if (this.phase !== 'lobby' || typeof playerId !== 'string') return;
    const player = this.players.get(playerId);
    if (!player) return;
    this.players.delete(playerId);
    this.kicked.add(player.key);
    for (const [client, state] of this.clients) {
      if (state.playerId !== playerId) continue;
      state.playerId = null;
      client.send({ t: 'kicked' });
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

  /** The longest-standing connected player, who can start matches from their phone. */
  private vipId(): string | null {
    let vip: Player | undefined;
    for (const player of this.players.values()) {
      if (player.connected && (!vip || player.order < vip.order)) vip = player;
    }
    return vip?.id ?? null;
  }

  private alive(): Player[] {
    return [...this.players.values()].filter(p => p.inMatch && p.lives > 0);
  }

  // ---------------------------------------------------------------- match

  /**
   * The big screen picks which minigames to play, between matches only. It can pick none, but
   * a match won't start until there's one. A list of only unknown ones is ignored.
   */
  private onGames(message: Message): void {
    if (this.phase !== 'lobby' && this.phase !== 'winner') return;
    if (!Array.isArray(message.games)) return;
    const picked = new Set(message.games.filter(isMinigameId));
    const games = MINIGAME_IDS.filter(id => picked.has(id));
    if (games.length === 0 && message.games.length > 0) return;
    this.games = games;
    this.deck = [];
    this.broadcastState();
  }

  /** The big screen turns every minigame's tutorial on or off, between matches only. */
  private onTutorials(message: Message): void {
    if (this.phase !== 'lobby' && this.phase !== 'winner') return;
    if (typeof message.on !== 'boolean') return;
    this.tutorials = message.on;
    this.broadcastState();
  }

  private startMatch(): void {
    if (this.phase !== 'lobby' && this.phase !== 'winner') return;
    const starters = [...this.players.values()].filter(p => p.connected);
    if (starters.length === 0 || this.games.length === 0) return;
    for (const player of this.players.values()) {
      player.inMatch = player.connected;
      player.lives = player.connected ? LIVES : 0;
    }
    this.matchSize = starters.length;
    this.deck = [];
    this.round = null;
    this.results = null;
    this.winner = null;
    this.nextRound();
  }

  private toLobby(): void {
    this.cancelScheduled();
    this.phase = 'lobby';
    this.round = null;
    this.results = null;
    this.winner = null;
    for (const player of this.players.values()) {
      player.inMatch = false;
      player.lives = 0;
    }
    this.broadcastState();
  }

  /**
   * The next minigame: a fresh shuffle of the picked ones each pass, never the same one twice in a
   * row (unless only one is picked).
   */
  private nextGame(): MinigameId {
    if (this.deck.length === 0) {
      const previous = this.round?.game;
      this.deck = this.shuffle([...this.games]);
      if (this.deck[0] === previous && this.deck.length > 1) this.deck.push(this.deck.shift()!);
    }
    return this.deck.shift()!;
  }

  private nextRound(): void {
    const n = (this.round?.n ?? 0) + 1;
    const level = levelForRound(n);
    const game = this.nextGame();
    const seed = randomInt(2 ** 31);
    const bar = threshold(game, level);
    const teach = this.tutorials && !this.taught.has(game);
    const tutorialAt = teach ? Date.now() + ANNOUNCE_MS : null;
    const introAt = tutorialAt === null ? Date.now() : tutorialAt + tutorialMs(tutorialSteps(game));
    const startsAt = introAt + INTRO_MS;
    this.round = {
      n,
      game,
      level,
      seed,
      threshold: bar,
      tutorialAt,
      skips: new Set(),
      startsAt,
      endsAt: startsAt + durationMs(game, level, seed),
      scores: new Map(),
    };
    this.results = null;
    if (!teach) {
      this.startIntro(this.round);
      return;
    }
    this.phase = 'announce';
    this.broadcastState();
    this.schedule(ANNOUNCE_MS, () => this.startTutorial(this.round!));
  }

  private startTutorial(round: Round): void {
    round.tutorialAt = Date.now();
    this.phase = 'tutorial';
    this.broadcastState();
    this.schedule(tutorialMs(tutorialSteps(round.game)), () => this.endTutorial(round));
  }

  /** Only counts as taught once it's been seen to the end or skipped, not if the match was stopped. */
  private endTutorial(round: Round): void {
    this.taught.add(round.game);
    this.startIntro(round);
  }

  /** A player votes to skip the tutorial, or takes their vote back. */
  private onSkip(player: Player, message: Message): void {
    const round = this.round;
    if (this.phase !== 'tutorial' || !round || message.round !== round.n) return;
    if (!player.inMatch || typeof message.on !== 'boolean') return;
    if (message.on === round.skips.has(player.id)) return;
    if (message.on) round.skips.add(player.id);
    else round.skips.delete(player.id);
    this.broadcastState();
    this.skipIfAgreed();
  }

  /** Ends the tutorial once every connected player in the match has voted to skip it. */
  private skipIfAgreed(): void {
    const round = this.round;
    if (this.phase !== 'tutorial' || !round) return;
    const voters = this.entrants().filter(p => p.connected);
    if (voters.length > 0 && voters.every(p => round.skips.has(p.id))) this.endTutorial(round);
  }

  private startIntro(round: Round): void {
    round.startsAt = Date.now() + INTRO_MS;
    round.endsAt = round.startsAt + durationMs(round.game, round.level, round.seed);
    this.phase = 'intro';
    this.broadcastState();
    this.schedule(INTRO_MS, () => {
      this.phase = 'play';
      this.broadcastState();
      this.schedule(round.endsAt + SCORE_GRACE_MS - Date.now(), () => this.finishRound());
    });
  }

  private onScore(player: Player, message: Message): void {
    const round = this.round;
    if (this.phase !== 'play' || !round || message.round !== round.n) return;
    if (!player.inMatch) return;
    const previous = round.scores.get(player.id);
    if (previous?.final) return;
    const value = cleanScore(round.game, message.value);
    if (value === undefined) return;
    const final = message.final === true;
    const detail = cleanDetail(round.game, message.detail) ?? previous?.detail;
    round.scores.set(player.id, { value, final, detail });
    const live =
      typeof message.live === 'number' && Number.isFinite(message.live) ? message.live : null;
    this.broadcast({ t: 'progress', id: player.id, live, final, detail }, 'host');
    if (MINIGAMES[round.game].liveRank) this.queueRanks();
    if (final && this.everyoneFinished()) this.schedule(EARLY_END_MS, () => this.finishRound());
  }

  /** A milestone in a player's minigame, passed on to the big screen to cheer. */
  private onEvent(player: Player, message: Message): void {
    const round = this.round;
    if (this.phase !== 'play' || !round || message.round !== round.n) return;
    if (!player.inMatch || !isEventKind(message.kind)) return;
    const now = Date.now();
    const recent = (this.eventTimes.get(player.id) ?? []).filter(at => at > now - 1000);
    if (recent.length >= EVENTS_PER_SECOND) return;
    recent.push(now);
    this.eventTimes.set(player.id, recent);
    const value =
      typeof message.value === 'number' && Number.isFinite(message.value)
        ? Math.round(message.value)
        : null;
    this.broadcast({ t: 'event', id: player.id, kind: message.kind, value }, 'host');
  }

  /** Sends running places soon, unless a send is already waiting. */
  private queueRanks(): void {
    if (this.rankTimer) return;
    this.rankTimer = setTimeout(() => {
      this.rankTimer = undefined;
      this.sendRanks();
    }, RANK_EVERY_MS);
    unref(this.rankTimer);
  }

  /** Tells each phone in the round its place so far among everyone in it, ties shared. */
  private sendRanks(): void {
    const round = this.round;
    // A send queued late in one round can come due in the next, which may not be live-ranked.
    if (this.phase !== 'play' || !round || !MINIGAMES[round.game].liveRank) return;
    const entrants = this.entrants();
    const scores = entrants.map(p => round.scores.get(p.id)?.value ?? null);
    for (const [client, state] of this.clients) {
      const index = entrants.findIndex(p => p.id === state.playerId);
      if (!state.ready || index === -1) continue;
      const mine = scores[index];
      const ahead = scores.filter(score => compareScores(round.game, score, mine) < 0).length;
      client.send({ t: 'rank', round: round.n, place: ahead + 1, of: entrants.length });
    }
  }

  /** Everyone in the match: the ones out keep playing for a way back in. */
  private entrants(): Player[] {
    return [...this.players.values()].filter(p => p.inMatch);
  }

  /** True when every connected player in the match has sent a final score. */
  private everyoneFinished(): boolean {
    const scores = this.round!.scores;
    return this.entrants().every(p => !p.connected || scores.get(p.id)?.final);
  }

  private finishRound(): void {
    const round = this.round;
    if (this.phase !== 'play' || !round) return;
    const rows: ResultRow[] = this.entrants().map(player => {
      const sent = round.scores.get(player.id);
      const score = sent?.value ?? null;
      const pass = score !== null && passes(round.game, score, round.threshold);
      const ghost = player.lives <= 0;
      return {
        id: player.id,
        score,
        ...(sent?.detail && { detail: sent.detail }),
        pass,
        lostLife: !ghost && !pass,
        saved: false,
        ghost,
        revived: false,
        eliminated: false,
        lives: 0,
      };
    });
    rows.sort((a, b) => compareScores(round.game, a.score, b.score));
    this.saveTheBest(round.game, rows);
    this.reviveWinners(round.game, rows);
    for (const row of rows) {
      const player = this.players.get(row.id)!;
      if (row.lostLife) player.lives -= 1;
      if (row.revived) player.lives = 1;
      row.lives = player.lives;
      row.eliminated = !row.ghost && player.lives <= 0;
    }

    this.results = {
      n: round.n,
      game: round.game,
      level: round.level,
      seed: round.seed,
      threshold: round.threshold,
      rows,
    };
    this.phase = 'results';
    this.broadcastState();
    this.schedule(RESULTS_MS, () => this.afterResults());
  }

  /**
   * A last life can't go from everyone still in at once in a match of two or more: the best of
   * them keep it. Rows are sorted best first.
   */
  private saveTheBest(game: MinigameId, rows: ResultRow[]): void {
    const standing = rows.filter(row => !row.ghost);
    const livesAfter = (row: ResultRow) => this.players.get(row.id)!.lives - (row.lostLife ? 1 : 0);
    if (this.matchSize <= 1 || standing.length === 0) return;
    if (!standing.every(row => livesAfter(row) <= 0)) return;
    const best = standing[0].score;
    for (const row of standing) {
      if (compareScores(game, row.score, best) === 0) {
        row.lostLife = false;
        row.saved = true;
      }
    }
  }

  /** Players already out who came first, ties included, get a life back. Rows are sorted best first. */
  private reviveWinners(game: MinigameId, rows: ResultRow[]): void {
    const best = rows[0]?.score ?? null;
    if (this.matchSize <= 1 || best === null) return;
    for (const row of rows) {
      if (row.ghost && compareScores(game, row.score, best) === 0) row.revived = true;
    }
  }

  private afterResults(): void {
    const alive = this.alive();
    const over = this.matchSize > 1 ? alive.length <= 1 : alive.length === 0;
    if (!over) {
      this.nextRound();
      return;
    }
    this.phase = 'winner';
    this.winner = alive[0]?.id ?? null;
    this.broadcastState();
  }

  // ---------------------------------------------------------------- state

  /** Tells everyone the state, at once or very soon (see StateBatch). Returns whether it was at once. */
  private broadcastState(): boolean {
    return this.states.update(`${this.phase} ${this.round?.n}`);
  }

  private sendStates(): void {
    for (const [client, state] of this.clients) if (state.ready) this.sendState(client);
  }

  private sendState(client: PartyClient): void {
    const state = this.clients.get(client);
    const you = state?.playerId ? this.players.get(state.playerId) : undefined;
    const round = this.round;
    client.send({
      t: 'state',
      now: Date.now(),
      phase: this.phase,
      vip: this.vipId(),
      matchSize: this.matchSize,
      games: this.games,
      tutorials: this.tutorials,
      players: [...this.players.values()]
        .toSorted((a, b) => a.order - b.order)
        .map(p => ({
          id: p.id,
          name: p.name,
          color: p.color,
          connected: p.connected,
          inMatch: p.inMatch,
          lives: p.lives,
        })),
      round: round && {
        n: round.n,
        game: round.game,
        level: round.level,
        seed: round.seed,
        threshold: round.threshold,
        tutorialAt: round.tutorialAt,
        skips: [...round.skips],
        startsAt: round.startsAt,
        endsAt: round.endsAt,
        // Only the big screen sees who has finished, and only the phone sees its own final.
        finished:
          client.role === 'host'
            ? [...round.scores].filter(([, score]) => score.final).map(([id]) => id)
            : undefined,
        mine: you ? round.scores.get(you.id) : undefined,
      },
      results: this.results,
      winner: this.winner,
      you: you ? { id: you.id, name: you.name, color: you.color } : null,
    });
  }
}
