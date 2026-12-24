import { newPartyCode, Party } from './party';
import type { Connection } from './party';
import type { CreatePartyGame } from './partyGames';
import {
  MAX_CONNECTIONS,
  MAX_GAME_NAME_LENGTH,
  MAX_GAMES,
  MAX_MESSAGE_LENGTH,
  PARTY_HOST_GRACE_SECONDS,
  PARTY_KINDS,
  parseClientMessage,
} from './protocol';
import type {
  ClientMessage,
  ErrorCode,
  PartyKind,
  PartyKindInfo,
  PartyRole,
  ServerMessage,
} from './protocol';

/** Where the hub reports what it does. Bunyan's logger fits; a browser can pass a console shim. */
export interface HubLog {
  info(fields: object, message: string): void;
  warn(fields: object, message: string): void;
}

const quiet: HubLog = { info: () => {}, warn: () => {} };

export interface GameHubOptions {
  createPartyGame: CreatePartyGame;
  maxConnections?: number;
  maxGames?: number;
  /**
   * How long a party game waits with no big screen connected before it ends, unless its kind sets
   * its own hostGraceSeconds.
   */
  partyHostGraceMs?: number;
  /** Picks a new party's code. Default: a random code not in use. */
  newCode?: (taken: { has(code: string): boolean }) => string;
  log?: HubLog;
  /** The build of the site running the games, passed on to each page that enters one. */
  build?: string;
}

export interface ConnectOptions {
  /**
   * Whether this connection may start parties. The Node server lets any page do it; a big screen
   * hosting its own game lets only itself, never a phone.
   */
  canHost: boolean;
}

/** What a transport tells the hub about one connection, once the hub has accepted it. */
export interface HubLink {
  /** A text message arrived on the connection. */
  message(text: string): void;
  /** The connection closed. Calling it again does nothing. */
  closed(): void;
}

/**
 * The lobby and the running party games, independent of how pages connect. The Node server feeds it
 * WebSockets (server.ts); a big screen that hosts a game itself feeds it WebRTC data channels and an
 * in-page loopback (client/party/localHost.ts).
 *
 * Connections start in the lobby, where they receive the list of active games. A big screen hosts a
 * party game and players join it by its code. Only connections with the party's host token can enter
 * it as a big screen, and the one that starts a party is the only one given it. A party ends when its
 * big screen ends it, or once no big screen has been connected to it for its kind's
 * `hostGraceSeconds` (default `partyHostGraceMs`), so the big screen can reload without ending it.
 * Phones still in a party when it ends are told so and returned to the lobby.
 */
export class GameHub {
  /** Active games by code. Empty until a big screen starts one. */
  readonly parties = new Map<string, Party>();
  private readonly connections = new Map<Connection, ConnectOptions>();
  /** The party each connection is in. Connections not in the map are in the lobby. */
  private readonly partyOf = new Map<Connection, Party>();
  private readonly createPartyGame: CreatePartyGame;
  private readonly maxConnections: number;
  private readonly maxGames: number;
  private readonly partyHostGraceMs: number;
  private readonly newCode: (taken: { has(code: string): boolean }) => string;
  private readonly log: HubLog;
  private readonly build?: string;
  /** Called when a party ends, with its code. */
  onPartyEnded?: (code: string) => void;

  constructor(options: GameHubOptions) {
    this.createPartyGame = options.createPartyGame;
    this.maxConnections = options.maxConnections ?? MAX_CONNECTIONS;
    this.maxGames = options.maxGames ?? MAX_GAMES;
    this.partyHostGraceMs = options.partyHostGraceMs ?? PARTY_HOST_GRACE_SECONDS * 1000;
    this.newCode = options.newCode ?? (taken => newPartyCode(taken));
    this.log = options.log ?? quiet;
    this.build = options.build;
  }

  get connectionCount(): number {
    return this.connections.size;
  }

  /**
   * Accepts a new connection into the lobby and sends it the game list. Returns undefined when the
   * hub is full: the transport should then close the connection with CLOSE_SERVER_FULL.
   */
  connect(connection: Connection, options: ConnectOptions): HubLink | undefined {
    if (this.connections.size >= this.maxConnections) return undefined;
    this.connections.set(connection, options);
    send(connection, this.gamesMessage());
    let closed = false;
    return {
      message: text => {
        if (closed || text.length > MAX_MESSAGE_LENGTH) return;
        const message = parseClientMessage(text);
        if (message) this.handle(connection, message);
      },
      closed: () => {
        if (closed) return;
        closed = true;
        this.leaveGame(connection);
        this.connections.delete(connection);
      },
    };
  }

  /** Ends every party and forgets every connection. The transport closes its connections. */
  close(): void {
    for (const party of this.parties.values()) party.stop();
    this.parties.clear();
    this.partyOf.clear();
    this.connections.clear();
  }

  private handle(connection: Connection, message: ClientMessage): void {
    switch (message.type) {
      case 'leave': {
        // Leaving broadcasts the list to every lobby connection, which now includes this one.
        if (this.partyOf.has(connection)) {
          this.leaveGame(connection);
        } else {
          send(connection, this.gamesMessage());
        }
        break;
      }
      case 'host-party': {
        this.hostParty(connection, message);
        break;
      }
      case 'enter-party': {
        this.enterPartyByCode(connection, message);
        break;
      }
      case 'party': {
        this.partyOf.get(connection)?.handle(connection, message.data);
        break;
      }
      case 'end-party': {
        const party = this.partyOf.get(connection);
        if (party?.roleOf(connection) === 'host') this.endParty(party, 'ended by host');
        break;
      }
    }
  }

  private hostParty(
    connection: Connection,
    message: Extract<ClientMessage, { type: 'host-party' }>
  ): void {
    if (!this.connections.get(connection)?.canHost) return;
    if (this.parties.size >= this.maxGames) {
      sendError(connection, 'too_many_games', 'The server has too many games. Join one instead.');
      return;
    }
    this.leaveGame(connection);
    const party = this.startParty(message.kind, message.gameName);
    this.enterParty(connection, party, 'host');
    this.broadcastGames();
  }

  private enterPartyByCode(
    connection: Connection,
    message: Extract<ClientMessage, { type: 'enter-party' }>
  ): void {
    const party = this.parties.get(message.code);
    if (!party) {
      sendError(connection, 'party_not_found', 'There is no game with that code.');
      return;
    }
    if (this.partyOf.get(connection) === party) return;
    if (message.role === 'host' && !party.isHostToken(message.hostToken)) {
      sendError(
        connection,
        'party_not_host',
        'Only the screen that started this game can show it. Start a new game instead.'
      );
      return;
    }
    if (message.role === 'player' && party.isFull) {
      sendError(connection, 'party_full', 'That game is full.');
      return;
    }
    this.leaveGame(connection);
    this.enterParty(connection, party, message.role);
  }

  private startParty(kind: PartyKind, gameName: string): Party {
    const code = this.newCode(this.parties);
    const info: PartyKindInfo = PARTY_KINDS[kind];
    const party: Party = new Party({
      code,
      kind,
      name: cleanGameName(gameName) || `${info.label} ${code}`,
      maxPlayers: info.maxPlayers,
      maxConnections: info.maxConnections,
      game: this.createPartyGame(kind, { code, onPlayersChanged: () => this.broadcastGames() }),
      hostGraceMs:
        info.hostGraceSeconds === undefined ? this.partyHostGraceMs : info.hostGraceSeconds * 1000,
      onHostGone: () => this.endParty(party, 'no big screen'),
      build: this.build,
    });
    this.parties.set(code, party);
    this.log.info({ code, kind, gameName: party.name, games: this.parties.size }, 'party started');
    return party;
  }

  private enterParty(connection: Connection, party: Party, role: PartyRole): void {
    this.partyOf.set(connection, party);
    party.enter(connection, role);
    this.log.info({ code: party.code, role, connections: party.connectionCount }, 'party entered');
  }

  /** Stops the party and sends everyone still in it back to the lobby, telling them it ended. */
  private endParty(party: Party, reason: string): void {
    if (this.parties.get(party.code) !== party) return;
    const connections = party.sockets;
    party.stop();
    this.parties.delete(party.code);
    for (const connection of connections) {
      this.partyOf.delete(connection);
      sendError(connection, 'party_not_found', 'This game has ended.');
    }
    this.log.info(
      { code: party.code, reason, connections: connections.length, games: this.parties.size },
      'party ended'
    );
    this.broadcastGames();
    this.onPartyEnded?.(party.code);
  }

  /** Leaves the connection's party, if it is in one, and returns it to the lobby. */
  private leaveGame(connection: Connection): void {
    const party = this.partyOf.get(connection);
    if (!party) return;
    this.partyOf.delete(connection);
    party.leave(connection);
    // A party is left running for others to come back to; see Party for when it ends.
    this.broadcastGames();
  }

  private gamesMessage(): ServerMessage {
    return {
      type: 'games',
      parties: [...this.parties.values()].map(party => party.summary()),
    };
  }

  /** Keeps every lobby connection's game list current. Connections in a game don't need it. */
  private broadcastGames(): void {
    const payload = JSON.stringify(this.gamesMessage());
    for (const connection of this.connections.keys()) {
      if (!this.partyOf.has(connection) && connection.isOpen) connection.send(payload);
    }
  }
}

function send(connection: Connection, message: ServerMessage): void {
  if (connection.isOpen) connection.send(JSON.stringify(message));
}

function sendError(connection: Connection, code: ErrorCode, message: string): void {
  send(connection, { type: 'error', code, message });
}

/** Strips control characters and keeps the name short enough for the lobby list. */
function cleanGameName(name: string): string {
  return name
    .replaceAll(/\p{Cc}/gu, '')
    .trim()
    .slice(0, MAX_GAME_NAME_LENGTH);
}
