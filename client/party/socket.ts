import { gameSocketUrl } from '../net';

/**
 * A page's link to wherever its game runs, as connection.ts sees it: a WebSocket to the Node server,
 * a WebRTC data channel to a big screen, or the big screen's loopback to the game in its own tab.
 * Messages are protocol JSON (see src/game/protocol.ts).
 */
export interface PartySocket {
  readonly isOpen: boolean;
  send(text: string): void;
  /** Closes the link. Its close event doesn't fire after this. */
  close(): void;
}

export interface SocketEvents {
  open(): void;
  message(text: string): void;
  /**
   * The link closed or never opened. `code` is a WebSocket close code, or one of CLOSE_*; `reason`
   * is for the page to show, with CLOSE_FATAL.
   */
  close(code: number, reason?: string): void;
}

/** Opens links for one page. */
export interface SocketOpener {
  /**
   * Where a page in party `code` (or in none) connects to. The link is reopened when this changes,
   * as it does when a phone switches to another big screen. null: there's nothing to connect to yet.
   */
  target(code: string | null): string | null;
  open(target: string, events: SocketEvents): PartySocket;
}

/** Nothing is listening for that party: its big screen has closed, or the code is wrong. */
export const CLOSE_NOT_FOUND = 4004;
/** The link didn't open or went quiet: a network problem worth retrying. */
export const CLOSE_LOST = 4008;
/** The signaling server is up but turned this page away, usually for too many connections. */
export const CLOSE_REFUSED = 4011;
/** The signaling server couldn't be reached at all. */
export const CLOSE_NO_SIGNALING = 4012;
/** Trying again won't help: a big screen that can't host here. The reason says why. */
export const CLOSE_FATAL = 4010;

const CLOSE_NAMES: Record<number, string> = {
  [CLOSE_NOT_FOUND]: 'no big screen has that code',
  [CLOSE_LOST]: 'link failed or dropped',
  [CLOSE_REFUSED]: 'signalling refused this device (rate limit?)',
  [CLOSE_NO_SIGNALING]: 'signalling unreachable',
  [CLOSE_FATAL]: "can't host here",
};

/** A close code in words, for the connection log. */
export const closeText = (code: number): string => `${CLOSE_NAMES[code] ?? 'closed'} (${code})`;

/** The Node game server's WebSocket ("server" network mode). One link serves every party. */
export function webSocketOpener(appRoot: URL): SocketOpener {
  return {
    target: () => 'server',
    open(_target, events) {
      const socket = new WebSocket(gameSocketUrl(appRoot));
      let closed = false;
      socket.addEventListener('open', () => events.open());
      socket.addEventListener('message', event => events.message(String(event.data)));
      socket.addEventListener('close', event => {
        if (!closed) events.close(event.code);
      });
      return {
        get isOpen() {
          return socket.readyState === WebSocket.OPEN;
        },
        send: text => socket.send(text),
        close() {
          closed = true;
          socket.close();
        },
      };
    },
  };
}
