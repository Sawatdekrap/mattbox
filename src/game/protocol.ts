// Shared between the server (src/) and the browser client (client/).
// Keep this file free of runtime dependencies so both bundles can import it.

export const MAX_GAMES = 10; // concurrent games on one server
export const MAX_CONNECTIONS = 400; // sockets on one server, in the lobby or in a game
export const WS_PATH = '/ws';
export const MAX_GAME_NAME_LENGTH = 24;
/** Longer messages from a page are dropped unread. No game needs more. */
export const MAX_MESSAGE_LENGTH = 1024;

/** What the landing page and the server need to know about a kind of party game. */
export interface PartyKindInfo {
  label: string;
  /** The folder its pages are in, relative to the app. */
  path: string;
  /** Players who can join. The landing page shows it. */
  maxPlayers: number;
  /**
   * Connected players it takes to start, for a game that needs other people. Its rules refuse to
   * start below it, and its lobby and the landing page say so. Default: 1.
   */
  minPlayers?: number;
  /**
   * Sockets that can be in the party as players at once. A phone that reconnects keeps its old
   * socket until the heartbeat closes it, so a game where everyone's phone drops at once needs room
   * for both. Default: maxPlayers.
   */
  maxConnections?: number;
  /** How long the party waits for a big screen to come back. Default: PARTY_HOST_GRACE_SECONDS. */
  hostGraceSeconds?: number;
}

/**
 * Party games, played like a game show: one big screen hosts the game and shows it to the room, and
 * everyone plays on their own phone or browser, joining with a short code. Each kind has its own pages at `path` (relative to the app): `path` is the player's
 * controller and `path` + `host.html` the big screen. The landing page shows a card for each (client/games.ts).
 */
export const PARTY_KINDS = {
  wobble: {
    label: 'Wobble',
    path: 'wobble/',
    maxPlayers: 24,
  },
  gauntlet: {
    label: 'Gauntlet',
    path: 'gauntlet/',
    maxPlayers: 24,
  },
  fuse: {
    label: 'Fuse',
    path: 'fuse/',
    maxPlayers: 24,
  },
  slapdash: {
    label: 'Slapdash',
    path: 'slapdash/',
    maxPlayers: 24,
  },
  mugshot: {
    label: 'Mugshot',
    path: 'mugshot/',
    maxPlayers: 24,
    minPlayers: 2,
  },
  squiggle: {
    label: 'Squiggle',
    path: 'squiggle/',
    maxPlayers: 24,
    minPlayers: 2,
  },
} as const satisfies Record<string, PartyKindInfo>;

export type PartyKind = keyof typeof PARTY_KINDS;

export function isPartyKind(value: unknown): value is PartyKind {
  return typeof value === 'string' && Object.hasOwn(PARTY_KINDS, value);
}

/** Party codes are this many letters from PARTY_CODE_LETTERS: no vowels, so they never spell words. */
export const PARTY_CODE_LENGTH = 4;
export const PARTY_CODE_LETTERS = 'BCDFGHJKLMNPQRSTVWXZ';
/**
 * A party with no big screen connected ends after this long, whether or not phones are still in it.
 * Long enough for the big screen to reload or ride out a Wi-Fi blip.
 */
export const PARTY_HOST_GRACE_SECONDS = 30;

export type PartyRole = 'host' | 'player';

/** Normalises a typed party code: upper case, letters only. */
export function normalizePartyCode(value: string): string {
  return value.toUpperCase().replaceAll(/[^A-Z]/g, '');
}

/** WebSocket close code sent when the server is at MAX_CONNECTIONS. */
export const CLOSE_SERVER_FULL = 4001;

/** A running party game as shown in the lobby. Players join it by its code. */
export interface PartySummary {
  code: string;
  kind: PartyKind;
  name: string;
  /** Players who have joined, including any whose phone has gone to sleep. */
  players: number;
  maxPlayers: number;
}

export type ErrorCode =
  | 'too_many_games'
  | 'party_not_found'
  | 'party_full'
  /** Entering as a big screen without the party's host token. */
  | 'party_not_host'
  /**
   * Peer-to-peer only, raised by the page itself: it can't get through to the big screen. Either the
   * signaling server is out of reach or turning phones away, or the Wi-Fi keeps devices apart. The
   * message says which.
   */
  | 'party_unreachable';

/**
 * Client -> server. A socket starts in the lobby. `host-party` and `enter-party` move it into a
 * party game (leaving any current one), and `leave` returns it to the lobby.
 */
export type ClientMessage =
  | { type: 'leave' }
  /** Starts a party game with this socket as its big screen. */
  | { type: 'host-party'; kind: PartyKind; gameName: string }
  /**
   * Connects to a running party game as its big screen or as a player's controller. A big screen
   * must send the host token it was given in `party-entered`.
   */
  | { type: 'enter-party'; code: string; role: PartyRole; hostToken?: string }
  /** A message for the party game this socket is in. Each game checks its own messages. */
  | { type: 'party'; data: Record<string, unknown> }
  /** Ends the party this socket is the big screen of, for everyone in it. Ignored from phones. */
  | { type: 'end-party' };

/** Server -> client. */
export type ServerMessage =
  /** The active games. Sent to lobby sockets on connect, on leave, and whenever the list changes. */
  | { type: 'games'; parties: PartySummary[] }
  /**
   * Sent on host-party and enter-party, before any of the party game's own messages. Big screens
   * also get the party's host token, the secret they need to enter it as a big screen again.
   * `build` is the build of the site the game is running, where the big screen runs it, so an older
   * phone page knows to look for an update (client/party/version.ts).
   */
  | {
      type: 'party-entered';
      party: PartySummary;
      role: PartyRole;
      hostToken?: string;
      build?: string;
    }
  /** A message from the party game. */
  | { type: 'party'; data: unknown }
  | { type: 'error'; code: ErrorCode; message: string };

export function parseClientMessage(raw: string): ClientMessage | undefined {
  let message: unknown;
  try {
    message = JSON.parse(raw);
  } catch {
    return undefined;
  }

  if (!isRecord(message)) return undefined;

  switch (message.type) {
    case 'leave': {
      return { type: 'leave' };
    }
    case 'host-party': {
      if (!isPartyKind(message.kind)) return undefined;
      return { type: 'host-party', kind: message.kind, gameName: asString(message.gameName) };
    }
    case 'enter-party': {
      const code = normalizePartyCode(asString(message.code));
      if (code.length !== PARTY_CODE_LENGTH) return undefined;
      if (message.role !== 'host') return { type: 'enter-party', code, role: 'player' };
      return { type: 'enter-party', code, role: 'host', hostToken: asString(message.hostToken) };
    }
    case 'party': {
      if (!isRecord(message.data) || Array.isArray(message.data)) return undefined;
      return { type: 'party', data: message.data };
    }
    case 'end-party': {
      return { type: 'end-party' };
    }
    default: {
      return undefined;
    }
  }
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null;
}

function asString(value: unknown): string {
  return typeof value === 'string' ? value : '';
}
