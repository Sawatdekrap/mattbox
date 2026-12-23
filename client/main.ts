import { PARTY_KINDS } from '../src/game/protocol';
import { createLobby } from './lobby';
import { watchGames } from './net';

const lobby = createLobby({
  // A game runs on its own pages: this tab becomes its big screen, or a player's page.
  onCreate: (kind, gameName) => openPage(`${PARTY_KINDS[kind].path}host.html`, { name: gameName }),
  onJoin: party =>
    openPage(PARTY_KINDS[party.kind].path, { code: party.code, name: lobby.playerName() }),
});

watchGames({
  onGames: parties => {
    lobby.setConnected(true);
    lobby.setGames(parties);
  },
  onClose: reason => {
    lobby.setConnected(false);
    lobby.setStatus(reason);
  },
});

function openPage(path: string, params: Record<string, string>): void {
  const url = new URL(path, globalThis.location.href);
  for (const [key, value] of Object.entries(params)) if (value) url.searchParams.set(key, value);
  globalThis.location.assign(url);
}
