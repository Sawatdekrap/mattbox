import { WebSocket, WebSocketServer } from 'ws';
import { newPartyCode, Party } from './party';
import type { PartyGame } from './party';
import { createPartyGame as createGameForParty } from './partyGames';
import type { PartyGameHooks } from './partyGames';
import {
  CLOSE_SERVER_FULL,
  MAX_CONNECTIONS,
  MAX_GAME_NAME_LENGTH,
  MAX_GAMES,
  PARTY_HOST_GRACE_SECONDS,
  PARTY_KINDS,
  parseClientMessage,
  WS_PATH,
} from './protocol';
import type {
  ClientMessage,
  ErrorCode,
  PartyKind,
  PartyKindInfo,
  PartyRole,
  ServerMessage,
} from './protocol';
import log from '../logger';
import type { Server } from 'node:http';

const HEARTBEAT_INTERVAL_MS = 15_000;
const MAX_MESSAGE_BYTES = 1024;

export interface GameServerOptions {
  heartbeatMs?: number;
  maxConnections?: number;
  maxGames?: number;
  createPartyGame?: (kind: PartyKind, hooks: PartyGameHooks) => PartyGame;
  /**
   * How long a party game waits with no big screen connected before it ends, unless its kind sets
   * its own hostGraceSeconds.
   */
  partyHostGraceMs?: number;
}

export interface GameServer {
  /** Active games by code. Empty until a big screen starts one. */
  readonly parties: ReadonlyMap<string, Party>;
  close(): Promise<void>;
}

/**
 * Attaches a WebSocket game server to an existing HTTP server at WS_PATH.
 *
 * Sockets connect to a lobby, where they receive the list of active games. A big screen hosts a
 * party game and players join it by its code, each from their own page. All state lives in memory,
 * so run exactly one instance.
 *
 * Only sockets with the party's host token can enter it as a big screen, and the screen that starts
 * a party is the only one given it. A party ends when its big screen ends it, or once no big screen
 * has been connected to it for its kind's `hostGraceSeconds` (default `partyHostGraceMs`), so the
 * big screen can reload without ending it. Phones still in a party when it ends are told so and
 * returned to the lobby.
 */
export function attachGameServer(httpServer: Server, options: GameServerOptions = {}): GameServer {
  const {
    heartbeatMs = HEARTBEAT_INTERVAL_MS,
    maxConnections = MAX_CONNECTIONS,
    maxGames = MAX_GAMES,
    createPartyGame = createGameForParty,
    partyHostGraceMs = PARTY_HOST_GRACE_SECONDS * 1000,
  } = options;
  const wss = new WebSocketServer({
    server: httpServer,
    path: WS_PATH,
    maxPayload: MAX_MESSAGE_BYTES,
  });
  const alive = new WeakMap<WebSocket, boolean>();
  const parties = new Map<string, Party>();
  /** The party each socket is in. Sockets not in the map are in the lobby. */
  const partyOf = new Map<WebSocket, Party>();

  wss.on('connection', socket => {
    // wss.clients already includes this socket.
    if (wss.clients.size > maxConnections) {
      socket.close(CLOSE_SERVER_FULL, 'Server full');
      return;
    }

    alive.set(socket, true);
    send(socket, gamesMessage());

    socket.on('message', (data, isBinary) => {
      if (isBinary) return;
      const message = parseClientMessage(data.toString());
      if (message) handle(socket, message);
    });

    socket.on('pong', () => alive.set(socket, true));
    socket.on('error', error => log.warn({ err: error }, 'socket error'));
    socket.on('close', () => leaveGame(socket));
  });

  function handle(socket: WebSocket, message: ClientMessage): void {
    switch (message.type) {
      case 'leave': {
        // Leaving broadcasts the list to every lobby socket, which now includes this one.
        if (partyOf.has(socket)) {
          leaveGame(socket);
        } else {
          send(socket, gamesMessage());
        }
        break;
      }
      case 'host-party': {
        hostParty(socket, message);
        break;
      }
      case 'enter-party': {
        enterPartyByCode(socket, message);
        break;
      }
      case 'party': {
        partyOf.get(socket)?.handle(socket, message.data);
        break;
      }
      case 'end-party': {
        const party = partyOf.get(socket);
        if (party?.roleOf(socket) === 'host') endParty(party, 'ended by host');
        break;
      }
    }
  }

  function hostParty(socket: WebSocket, message: Extract<ClientMessage, { type: 'host-party' }>) {
    if (parties.size >= maxGames) {
      sendError(socket, 'too_many_games', 'The server has too many games. Join one instead.');
      return;
    }
    leaveGame(socket);
    const party = startParty(message.kind, message.gameName);
    enterParty(socket, party, 'host');
    broadcastGames();
  }

  function enterPartyByCode(
    socket: WebSocket,
    message: Extract<ClientMessage, { type: 'enter-party' }>
  ) {
    const party = parties.get(message.code);
    if (!party) {
      sendError(socket, 'party_not_found', 'There is no game with that code.');
      return;
    }
    if (partyOf.get(socket) === party) return;
    if (message.role === 'host' && !party.isHostToken(message.hostToken)) {
      sendError(
        socket,
        'party_not_host',
        'Only the screen that started this game can show it. Start a new game instead.'
      );
      return;
    }
    if (message.role === 'player' && party.isFull) {
      sendError(socket, 'party_full', 'That game is full.');
      return;
    }
    leaveGame(socket);
    enterParty(socket, party, message.role);
  }

  function startParty(kind: PartyKind, gameName: string): Party {
    const code = newPartyCode(parties);
    const info: PartyKindInfo = PARTY_KINDS[kind];
    const party = new Party({
      code,
      kind,
      name: cleanGameName(gameName) || `${info.label} ${code}`,
      maxPlayers: info.maxPlayers,
      maxConnections: info.maxConnections,
      game: createPartyGame(kind, { code, onPlayersChanged: () => broadcastGames() }),
      hostGraceMs:
        info.hostGraceSeconds === undefined ? partyHostGraceMs : info.hostGraceSeconds * 1000,
      onHostGone: () => endParty(party, 'no big screen'),
    });
    parties.set(code, party);
    log.info({ code, kind, gameName: party.name, games: parties.size }, 'party started');
    return party;
  }

  function enterParty(socket: WebSocket, party: Party, role: PartyRole): void {
    partyOf.set(socket, party);
    party.enter(socket, role);
    log.info({ code: party.code, role, connections: party.connectionCount }, 'party entered');
  }

  /** Stops the party and sends everyone still in it back to the lobby, telling them it ended. */
  function endParty(party: Party, reason: string): void {
    if (parties.get(party.code) !== party) return;
    const sockets = party.sockets;
    party.stop();
    parties.delete(party.code);
    for (const socket of sockets) {
      partyOf.delete(socket);
      sendError(socket, 'party_not_found', 'This game has ended.');
    }
    log.info(
      { code: party.code, reason, connections: sockets.length, games: parties.size },
      'party ended'
    );
    broadcastGames();
  }

  /** Leaves the socket's party, if it is in one, and returns it to the lobby. */
  function leaveGame(socket: WebSocket): void {
    const party = partyOf.get(socket);
    if (!party) return;
    partyOf.delete(socket);
    party.leave(socket);
    // A party is left running for others to come back to; see Party for when it ends.
    broadcastGames();
  }

  function gamesMessage(): ServerMessage {
    return {
      type: 'games',
      parties: [...parties.values()].map(party => party.summary()),
    };
  }

  /** Keeps every lobby socket's game list current. Sockets in a game don't need it. */
  function broadcastGames(): void {
    const payload = JSON.stringify(gamesMessage());
    for (const client of wss.clients) {
      if (!partyOf.has(client) && client.readyState === WebSocket.OPEN) {
        client.send(payload);
      }
    }
  }

  // Drops dead connections and keeps idle sockets from being cut by load balancer timeouts.
  const heartbeat = setInterval(() => {
    for (const client of wss.clients) {
      if (!alive.get(client)) {
        client.terminate();
        continue;
      }
      alive.set(client, false);
      client.ping();
    }
  }, heartbeatMs);

  return {
    parties,
    close: () =>
      new Promise<void>(resolve => {
        clearInterval(heartbeat);
        for (const party of parties.values()) party.stop();
        parties.clear();
        partyOf.clear();
        for (const client of wss.clients) {
          client.close(1001, 'Server shutting down');
        }
        wss.close(() => resolve());
      }),
  };
}

function send(socket: WebSocket, message: ServerMessage): void {
  if (socket.readyState === WebSocket.OPEN) {
    socket.send(JSON.stringify(message));
  }
}

function sendError(socket: WebSocket, code: ErrorCode, message: string): void {
  send(socket, { type: 'error', code, message });
}

/** Strips control characters and keeps the name short enough for the lobby list. */
function cleanGameName(name: string): string {
  return name
    .replaceAll(/\p{Cc}/gu, '')
    .trim()
    .slice(0, MAX_GAME_NAME_LENGTH);
}
