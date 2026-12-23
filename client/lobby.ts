import {
  isPartyKind,
  normalizePartyCode,
  PARTY_CODE_LENGTH,
  PARTY_KINDS,
} from '../src/game/protocol';
import type { PartyKind, PartySummary } from '../src/game/protocol';

export interface LobbyHandlers {
  onCreate(kind: PartyKind, gameName: string): void;
  onJoin(party: PartySummary): void;
  /**
   * Peer-to-peer mode, where there's no list of games: join the one with this code. Shows the
   * join-by-code form when given.
   */
  onJoinCode?(code: string): void;
}

export interface Lobby {
  playerName(): string;
  setGames(parties: PartySummary[]): void;
  setStatus(text: string): void;
  /** Enables the create and join controls once connected; disables them when disconnected. */
  setConnected(connected: boolean): void;
}

const NAME_KEY = 'party-games:name';

/** The lobby in index.html. Game and player names are user input, so never use innerHTML. */
export function createLobby(handlers: LobbyHandlers): Lobby {
  const nameInput = element<HTMLInputElement>('player-name');
  const kindSelect = element<HTMLSelectElement>('game-kind');
  const kindDescription = element<HTMLElement>('game-kind-description');
  const createForm = element<HTMLFormElement>('create-form');
  const gameNameInput = element<HTMLInputElement>('game-name');
  const createButton = element<HTMLButtonElement>('create-button');
  const list = element<HTMLUListElement>('games');
  const status = element<HTMLElement>('lobby-status');
  const joinForm = element<HTMLFormElement>('join-form');
  const joinCode = element<HTMLInputElement>('join-code');
  let connected = false;
  let parties: PartySummary[] = [];

  nameInput.value = initialName();

  for (const [kind, { label }] of Object.entries(PARTY_KINDS)) {
    kindSelect.append(new Option(label, kind));
  }
  const showKindDescription = () => {
    const kind = kindSelect.value;
    kindDescription.textContent = isPartyKind(kind) ? PARTY_KINDS[kind].description : '';
  };
  kindSelect.addEventListener('change', showKindDescription);
  showKindDescription();

  nameInput.addEventListener('change', () => {
    try {
      localStorage.setItem(NAME_KEY, nameInput.value.trim());
    } catch {
      // Storage unavailable (private window); the name just won't be remembered.
    }
  });

  createForm.addEventListener('submit', event => {
    event.preventDefault();
    const kind = kindSelect.value;
    if (!connected || !isPartyKind(kind)) return;
    handlers.onCreate(kind, gameNameInput.value.trim());
  });

  if (handlers.onJoinCode) {
    joinForm.hidden = false;
    joinForm.addEventListener('submit', event => {
      event.preventDefault();
      const typed = normalizePartyCode(joinCode.value);
      if (typed.length !== PARTY_CODE_LENGTH) {
        status.textContent = 'Type the 4-letter code from the big screen.';
        return;
      }
      status.textContent = '';
      handlers.onJoinCode?.(typed);
    });
  } else {
    list.hidden = false;
  }

  function render(): void {
    createButton.disabled = !connected;
    list.replaceChildren();

    if (parties.length === 0) {
      const empty = document.createElement('li');
      empty.className = 'empty';
      empty.textContent = connected ? 'No games running. Start one!' : 'Connecting…';
      list.append(empty);
      return;
    }

    for (const party of parties) {
      const full = party.players >= party.maxPlayers;
      const item = document.createElement('li');

      const name = document.createElement('span');
      name.className = 'game-name';
      name.textContent = party.name;

      const kind = document.createElement('span');
      kind.className = 'kind';
      kind.textContent = `${PARTY_KINDS[party.kind].label} · ${party.code}`;

      const count = document.createElement('span');
      count.className = 'count';
      count.textContent = `${party.players}/${party.maxPlayers}`;

      const join = document.createElement('button');
      join.type = 'button';
      join.textContent = full ? 'Full' : 'Join';
      join.disabled = full || !connected;
      join.addEventListener('click', () => handlers.onJoin(party));

      item.append(name, kind, count, join);
      list.append(item);
    }
  }

  render();

  return {
    playerName: () => nameInput.value.trim(),
    setGames: next => {
      parties = next;
      render();
    },
    setStatus: text => {
      status.textContent = text;
    },
    setConnected: next => {
      connected = next;
      render();
    },
  };
}

function initialName(): string {
  const fromUrl = new URLSearchParams(window.location.search).get('name');
  if (fromUrl) return fromUrl;
  try {
    const saved = localStorage.getItem(NAME_KEY);
    if (saved) return saved;
  } catch {
    // Storage unavailable; fall through to a random name.
  }
  return `Player-${crypto.getRandomValues(new Uint16Array(1))[0] % 1000}`;
}

function element<T extends HTMLElement>(id: string): T {
  const found = document.querySelector<T>(`#${id}`);
  if (!found) throw new Error(`#${id} is missing from index.html`);
  return found;
}
