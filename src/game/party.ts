import { PARTY_CODE_LENGTH, PARTY_CODE_LETTERS } from './protocol';
import type { PartyKind, PartyRole, PartySummary, ServerMessage } from './protocol';
import { randomToken, sameSecret } from './random';

/**
 * One page's link to the game: a WebSocket on the Node server, or, when a big screen hosts the game
 * itself, a WebRTC data channel to a phone or an in-page loopback to the big screen's own view.
 */
export interface Connection {
  /** False once the link has closed. Sending then does nothing. */
  readonly isOpen: boolean;
  /** Sends one protocol message, already serialised. */
  send(text: string): void;
}

/**
 * One connection to a party: its big screen or a player's phone. Party games see only these, never
 * sockets, and every message they send is wrapped in a `party` message for them.
 */
export interface PartyClient {
  readonly role: PartyRole;
  /**
   * Sends a message to this client. A message object sent to many clients is serialised once, so
   * don't change it after sending it.
   */
  send(data: object): void;
}

/**
 * The rules of a party game. It reacts to messages and
 * runs its own timers, and sends each client what it needs to draw. Clients reconnect often (phones
 * sleep), so a game should let a returning player pick up where they left off.
 */
export interface PartyGame {
  /** Players who have joined, including any whose phone is asleep. Shown in the lobby. */
  readonly playerCount: number;
  connect(client: PartyClient): void;
  disconnect(client: PartyClient): void;
  /** A message from a client. It came over the network, so check every field. */
  handle(client: PartyClient, data: Record<string, unknown>): void;
  /** Clears the game's timers. Called once, when the party ends. */
  stop(): void;
}

export interface PartyOptions {
  code: string;
  kind: PartyKind;
  name: string;
  maxPlayers: number;
  /** Sockets that can be in the party as players at once. Default: maxPlayers. */
  maxConnections?: number;
  game: PartyGame;
  /**
   * With no big screen connected for this long, the party calls onHostGone. The wait lets a big
   * screen that reloads or drops off the Wi-Fi come back to its party.
   */
  hostGraceMs: number;
  onHostGone: () => void;
  /** The build of the site running the game, which clients are told on entering. */
  build?: string;
}

/**
 * A running party game: its code, its game, and the big screens and controllers connected to it.
 * Phones come and go as they like. The big screen is the game, so the server ends the party once no
 * big screen has been connected for `hostGraceMs`, which is long enough for one to reload.
 *
 * Anyone can see a party's code, so being a big screen takes a secret too: the host token, which
 * only big screens are sent. The server checks it before letting a socket enter as a big screen.
 */
export class Party {
  readonly code: string;
  readonly kind: PartyKind;
  readonly name: string;
  readonly maxPlayers: number;
  readonly maxConnections: number;
  readonly game: PartyGame;
  private readonly clients = new Map<Connection, PartyClient>();
  private readonly hostToken = randomToken(18);
  private readonly hostGraceMs: number;
  private readonly onHostGone: () => void;
  private readonly build?: string;
  private hostGoneTimer?: ReturnType<typeof setTimeout>;

  constructor({
    code,
    kind,
    name,
    maxPlayers,
    maxConnections = maxPlayers,
    game,
    hostGraceMs,
    onHostGone,
    build,
  }: PartyOptions) {
    this.code = code;
    this.kind = kind;
    this.name = name;
    this.maxPlayers = maxPlayers;
    this.maxConnections = maxConnections;
    this.game = game;
    this.hostGraceMs = hostGraceMs;
    this.onHostGone = onHostGone;
    this.build = build;
    this.startHostGoneTimer();
  }

  get connectionCount(): number {
    return this.clients.size;
  }

  /** The connections to the party, big screens and controllers. */
  get sockets(): Connection[] {
    return [...this.clients.keys()];
  }

  roleOf(socket: Connection): PartyRole | undefined {
    return this.clients.get(socket)?.role;
  }

  /** True when `token` is this party's host token, so its sender may enter as a big screen. */
  isHostToken(token: string | undefined): boolean {
    return sameSecret(token ?? '', this.hostToken);
  }

  /** True when every controller slot is taken. Big screens can always connect. */
  get isFull(): boolean {
    let controllers = 0;
    for (const client of this.clients.values()) if (client.role === 'player') controllers += 1;
    return controllers >= this.maxConnections;
  }

  summary(): PartySummary {
    return {
      code: this.code,
      kind: this.kind,
      name: this.name,
      players: this.game.playerCount,
      maxPlayers: this.maxPlayers,
    };
  }

  /** Adds a client. Check a big screen's host token first; this sends it the token. */
  enter(socket: Connection, role: PartyRole): void {
    if (role === 'host') clearTimeout(this.hostGoneTimer);
    const client: PartyClient = {
      role,
      send: data => sendParty(socket, data),
    };
    this.clients.set(socket, client);
    send(socket, {
      type: 'party-entered',
      party: this.summary(),
      role,
      ...(role === 'host' && { hostToken: this.hostToken }),
      ...(this.build && { build: this.build }),
    });
    this.game.connect(client);
  }

  leave(socket: Connection): void {
    const client = this.clients.get(socket);
    if (!client) return;
    this.clients.delete(socket);
    this.game.disconnect(client);
    if (client.role === 'host' && !this.hasHost()) this.startHostGoneTimer();
  }

  handle(socket: Connection, data: Record<string, unknown>): void {
    const client = this.clients.get(socket);
    if (client) this.game.handle(client, data);
  }

  /** Stops the game and forgets its connections. The server tells the sockets the party ended. */
  stop(): void {
    clearTimeout(this.hostGoneTimer);
    this.game.stop();
    this.clients.clear();
  }

  private hasHost(): boolean {
    for (const client of this.clients.values()) if (client.role === 'host') return true;
    return false;
  }

  private startHostGoneTimer(): void {
    clearTimeout(this.hostGoneTimer);
    this.hostGoneTimer = setTimeout(() => this.onHostGone(), this.hostGraceMs);
  }
}

/** A random party code that isn't in `taken`. */
export function newPartyCode(
  taken: { has(code: string): boolean },
  random: () => number = Math.random
): string {
  for (;;) {
    let code = '';
    for (let index = 0; index < PARTY_CODE_LENGTH; index += 1) {
      code += PARTY_CODE_LETTERS[Math.floor(random() * PARTY_CODE_LETTERS.length)];
    }
    if (!taken.has(code)) return code;
  }
}

function send(socket: Connection, message: ServerMessage): void {
  if (socket.isOpen) socket.send(JSON.stringify(message));
}

/** Each party message's JSON, kept while the message object lives. */
const encoded = new WeakMap<object, string>();

/** Wraps a game's message for its client, serialising each message object only once. */
function sendParty(socket: Connection, data: object): void {
  if (!socket.isOpen) return;
  let json = encoded.get(data);
  if (json === undefined) {
    json = JSON.stringify({ type: 'party', data } satisfies ServerMessage);
    encoded.set(data, json);
  }
  socket.send(json);
}
