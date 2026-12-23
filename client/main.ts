import { PARTY_KINDS } from '../src/game/protocol';
import type { PartyKind, ServerMessage } from '../src/game/protocol';
import { createLobby } from './lobby';
import { watchGames } from './net';
import { NET_MODE } from './party/mode';
import { peerOpener } from './party/peer';
import { CLOSE_NOT_FOUND } from './party/socket';

const p2p = NET_MODE === 'p2p';

const lobby = createLobby({
  // A game runs on its own pages: this tab becomes its big screen, or a player's page.
  onCreate: (kind, gameName) => openPage(`${PARTY_KINDS[kind].path}host.html`, { name: gameName }),
  onJoin: party =>
    openPage(PARTY_KINDS[party.kind].path, { code: party.code, name: lobby.playerName() }),
  ...(p2p && {
    onJoinCode: (code: string) => {
      lobby.setStatus('Finding that game…');
      findGame(code).then(
        kind => openPage(PARTY_KINDS[kind].path, { code, name: lobby.playerName() }),
        (error: Error) => lobby.setStatus(error.message)
      );
    },
  }),
});

if (p2p) {
  // Games run on their big screens, so there's no list of them to watch: join by code.
  lobby.setConnected(true);
} else {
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
}

/** Asks the big screen with this code which game it's running. */
function findGame(code: string): Promise<PartyKind> {
  return new Promise((resolve, reject) => {
    const socket = peerOpener().open(code, {
      open: () => {},
      message: text => {
        const message = JSON.parse(text) as ServerMessage;
        if (message.type !== 'games') return;
        socket.close();
        const party = message.parties.find(each => each.code === code);
        if (party) resolve(party.kind);
        else reject(new Error('That game has ended.'));
      },
      close: closeCode =>
        reject(
          new Error(
            closeCode === CLOSE_NOT_FOUND
              ? "There's no game with that code. Check the big screen."
              : "Can't reach that game's big screen. Join the same Wi-Fi as the big screen and try again."
          )
        ),
    });
  });
}

function openPage(path: string, params: Record<string, string>): void {
  const url = new URL(path, globalThis.location.href);
  for (const [key, value] of Object.entries(params)) if (value) url.searchParams.set(key, value);
  globalThis.location.assign(url);
}
