import { WebSocket, WebSocketServer } from 'ws';
import { GameHub } from './hub';
import type { Party, Connection } from './party';
import { partyGameFactory } from './partyGames';
import type { CreatePartyGame } from './partyGames';
import { CLOSE_SERVER_FULL, MAX_MESSAGE_LENGTH, WS_PATH } from './protocol';
import { leaseWobbleDictionary } from './wobble/dictionaryFile';
import log from '../logger';
import type { Server } from 'node:http';

const HEARTBEAT_INTERVAL_MS = 15_000;

export interface GameServerOptions {
  heartbeatMs?: number;
  maxConnections?: number;
  maxGames?: number;
  createPartyGame?: CreatePartyGame;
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
 * Attaches a WebSocket game server to an existing HTTP server at WS_PATH: the "server" network
 * mode, for playing without internet access. By default the big screen hosts the game itself over
 * WebRTC and needs no server at all (see client/party/).
 *
 * The lobby and the games live in a GameHub (hub.ts); this only connects WebSockets to it and drops
 * dead ones. All state lives in memory, so run exactly one instance.
 */
export function attachGameServer(httpServer: Server, options: GameServerOptions = {}): GameServer {
  const {
    heartbeatMs = HEARTBEAT_INTERVAL_MS,
    createPartyGame = partyGameFactory({ leaseWobbleDictionary }),
  } = options;
  const hub = new GameHub({
    createPartyGame,
    maxConnections: options.maxConnections,
    maxGames: options.maxGames,
    partyHostGraceMs: options.partyHostGraceMs,
    log,
  });
  const wss = new WebSocketServer({
    server: httpServer,
    path: WS_PATH,
    maxPayload: MAX_MESSAGE_LENGTH,
  });
  const alive = new WeakMap<WebSocket, boolean>();

  wss.on('connection', socket => {
    const connection: Connection = {
      get isOpen() {
        return socket.readyState === WebSocket.OPEN;
      },
      send: text => socket.send(text),
    };
    const link = hub.connect(connection, { canHost: true });
    if (!link) {
      socket.close(CLOSE_SERVER_FULL, 'Server full');
      return;
    }

    alive.set(socket, true);
    socket.on('message', (data, isBinary) => {
      if (!isBinary) link.message(data.toString());
    });
    socket.on('pong', () => alive.set(socket, true));
    socket.on('error', error => log.warn({ err: error }, 'socket error'));
    socket.on('close', () => link.closed());
  });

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
    parties: hub.parties,
    close: () =>
      new Promise<void>(resolve => {
        clearInterval(heartbeat);
        hub.close();
        for (const client of wss.clients) {
          client.close(1001, 'Server shutting down');
        }
        wss.close(() => resolve());
      }),
  };
}
