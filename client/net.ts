import { CLOSE_SERVER_FULL } from '../src/game/protocol';
import type { PartySummary, ServerMessage } from '../src/game/protocol';

/** A page at the app's root (or a URL for that root), which the socket URL resolves against. */
export type AppPage = Pick<Location, 'href' | 'protocol'>;

/**
 * Resolves the socket URL relative to the page, so it works at the site root and behind a path
 * prefix such as https://example.com/games/.
 */
export function gameSocketUrl(page: AppPage = window.location): string {
  const url = new URL('ws', page.href);
  url.protocol = page.protocol === 'https:' ? 'wss:' : 'ws:';
  url.search = '';
  return url.toString();
}

export interface LobbyConnectionHandlers {
  /** The active games, on connecting and whenever the list changes. */
  onGames(parties: PartySummary[]): void;
  onClose(reason: string): void;
}

/** The lobby's socket. It only listens: games are hosted and joined from their own pages. */
export function watchGames(handlers: LobbyConnectionHandlers): void {
  const socket = new WebSocket(gameSocketUrl());
  socket.addEventListener('message', event => {
    const message = JSON.parse(event.data as string) as ServerMessage;
    if (message.type === 'games') handlers.onGames(message.parties);
  });
  socket.addEventListener('close', event => {
    handlers.onClose(
      event.code === CLOSE_SERVER_FULL
        ? 'Server is full. Try again later.'
        : 'Disconnected from server. Reload to reconnect.'
    );
  });
}
