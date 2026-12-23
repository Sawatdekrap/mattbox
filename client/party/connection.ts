import { CLOSE_SERVER_FULL, normalizePartyCode } from '../../src/game/protocol';
import type {
  ClientMessage,
  ErrorCode,
  PartyKind,
  PartyRole,
  PartySummary,
  ServerMessage,
} from '../../src/game/protocol';
import { gameSocketUrl } from '../net';

export interface PartyConnectionHandlers {
  /** A message from the party game. */
  onMessage(data: unknown): void;
  /** Connected to the party, after connecting and after every reconnect. Say hello to the game here. */
  onEntered(party: PartySummary): void;
  /** The socket went up or down. It reconnects by itself. */
  onStatus(connected: boolean): void;
  /** The server turned a host or enter request down, for example because the code is wrong. */
  onError(code: ErrorCode, message: string): void;
  /** Something reconnecting can't fix, such as a full server. */
  onFatal(message: string): void;
}

export interface PartyConnection {
  /** Starts a new party with this page as its big screen. */
  host(kind: PartyKind, gameName: string): void;
  /** Connects to the party with this code, and reconnects to it from now on. */
  enter(code: string): void;
  /** Sends a message to the party game. Returns false if the socket isn't connected. */
  send(data: Record<string, unknown>): boolean;
  /**
   * Ends the party for everyone, if this page is its big screen. The server answers with a
   * `party_not_found` error, as it does to every page still in the party. Returns false if the
   * socket isn't connected.
   */
  end(): boolean;
  /** The code of the party this page is in, once it has entered one. */
  readonly code: string | null;
}

/** Where a big screen keeps each party's host token, so a reload or a reopened tab can come back. */
const HOST_TOKEN_KEY = 'party.hostToken.';

function loadHostToken(code: string): string | undefined {
  try {
    return localStorage.getItem(HOST_TOKEN_KEY + code) ?? undefined;
  } catch {
    return undefined;
  }
}

function saveHostToken(code: string, token: string): void {
  try {
    localStorage.setItem(HOST_TOKEN_KEY + code, token);
  } catch {
    // Storage is blocked; the big screen can still reconnect while the page stays open.
  }
}

function forgetHostToken(code: string): void {
  try {
    localStorage.removeItem(HOST_TOKEN_KEY + code);
  } catch {
    // Storage is blocked, so there's nothing to forget.
  }
}

/** Errors that mean this page can't be in the party it asked for, so it stops trying to enter it. */
const CANT_ENTER: ReadonlySet<ErrorCode> = new Set([
  'party_not_found',
  'party_full',
  'party_not_host',
]);

const RETRY_MS = 400;
const RETRY_STEP_MS = 500;
const RETRY_MAX_MS = 4000;

/**
 * The socket for a party game's page: the big screen, or a player's phone. It speaks the
 * protocol in ClientMessage, and wraps the game's own messages in `party` messages.
 *
 * Phones lose their socket whenever the screen sleeps, so it reconnects with
 * backoff, and on waking, and enters the party again each time. The game sees that as a new client,
 * and the page says hello again from onEntered.
 *
 * A big screen also needs the party's host token to enter it, which the server sends only to the
 * screen that started the party. It's kept in localStorage by code, so reloading the big screen, or
 * reopening its address in the same browser, comes back as the big screen.
 */
export function connectParty(
  role: PartyRole,
  handlers: PartyConnectionHandlers,
  /** The app's root. Party pages are in a folder of their own, so the default is one level up. */
  appRoot: URL = new URL('../', globalThis.location.href)
): PartyConnection {
  let socket: WebSocket | undefined;
  let code: string | null = null;
  let hostToken: string | undefined;
  let pendingHost: { kind: PartyKind; gameName: string } | undefined;
  let retries = 0;
  let stopped = false;

  const sendRaw = (message: ClientMessage): boolean => {
    if (socket?.readyState !== WebSocket.OPEN) return false;
    socket.send(JSON.stringify(message));
    return true;
  };

  /** Hosts or enters as asked, once the socket is open. */
  const join = () => {
    if (code) {
      sendRaw(
        role === 'host'
          ? { type: 'enter-party', code, role, hostToken }
          : { type: 'enter-party', code, role }
      );
    } else if (pendingHost && sendRaw({ type: 'host-party', ...pendingHost })) {
      pendingHost = undefined;
    }
  };

  const handle = (message: ServerMessage) => {
    switch (message.type) {
      case 'party-entered': {
        code = message.party.code;
        if (message.hostToken) {
          hostToken = message.hostToken;
          saveHostToken(code, hostToken);
        }
        handlers.onEntered(message.party);
        break;
      }
      case 'party': {
        handlers.onMessage(message.data);
        break;
      }
      case 'error': {
        if (message.code === 'party_not_found' && code) forgetHostToken(code);
        if (CANT_ENTER.has(message.code)) {
          code = null;
          hostToken = undefined;
        }
        handlers.onError(message.code, message.message);
        break;
      }
      default: {
        // The lobby's game list, which a party page doesn't show.
        break;
      }
    }
  };

  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  const retry = () => {
    if (stopped) return;
    clearTimeout(retryTimer);
    const wait = Math.min(RETRY_MAX_MS, RETRY_MS + retries * RETRY_STEP_MS);
    retries += 1;
    retryTimer = setTimeout(open, wait);
  };

  function open(): void {
    const next = new WebSocket(gameSocketUrl(appRoot));
    socket = next;
    next.addEventListener('open', () => {
      // A newer attempt (from waking) replaced this one while it was connecting.
      if (socket !== next) {
        next.close();
        return;
      }
      retries = 0;
      handlers.onStatus(true);
      join();
    });
    next.addEventListener('message', event => {
      handle(JSON.parse(event.data as string) as ServerMessage);
    });
    next.addEventListener('close', event => {
      if (socket !== next) return;
      handlers.onStatus(false);
      if (event.code === CLOSE_SERVER_FULL) {
        stopped = true;
        handlers.onFatal('The server is full. Try again later.');
        return;
      }
      retry();
    });
  }

  // Phones freeze sockets while the screen sleeps; reconnect straight away on waking.
  document.addEventListener('visibilitychange', () => {
    if (
      document.visibilityState === 'visible' &&
      !stopped &&
      socket &&
      socket.readyState > WebSocket.OPEN
    ) {
      clearTimeout(retryTimer);
      open();
    }
  });

  open();

  return {
    host(kind, gameName) {
      code = null;
      hostToken = undefined;
      pendingHost = { kind, gameName };
      join();
    },
    enter(next) {
      code = normalizePartyCode(next);
      hostToken = role === 'host' ? loadHostToken(code) : undefined;
      pendingHost = undefined;
      join();
    },
    send: data => sendRaw({ type: 'party', data }),
    end: () => sendRaw({ type: 'end-party' }),
    get code() {
      return code;
    },
  };
}
