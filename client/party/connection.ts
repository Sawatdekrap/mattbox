import {
  CLOSE_SERVER_FULL,
  normalizePartyCode,
  PARTY_HOST_GRACE_SECONDS,
  PARTY_KINDS,
} from '../../src/game/protocol';
import type {
  ClientMessage,
  ErrorCode,
  PartyKind,
  PartyRole,
  PartySummary,
  ServerMessage,
} from '../../src/game/protocol';
import { carryName, otherGamePage } from './gamePage';
import { CHECK_EVERY_MS, HostUpdates, updateButton } from './hostUpdates';
import { leaveOffer } from './leaveGame';
import type { LocalHost } from './localHost';
import { NET_MODE } from './mode';
import { netLog } from './netLog';
import { addReportButton } from './netReport';
import { peerOpener, QUIET_LIMIT_MS } from './peer';
import { PhoneAwake } from './phoneAwake';
import {
  CLOSE_FATAL,
  CLOSE_NO_SIGNALING,
  CLOSE_NOT_FOUND,
  CLOSE_REFUSED,
  closeText,
  webSocketOpener,
} from './socket';
import type { PartySocket, SocketOpener } from './socket';
import { BUILD, findNewerBuild, isNewer, reloadIfOutdated, reloadOnceFor } from './version';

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
  /**
   * Big screens call this on every state from the game: whether it's between matches (the lobby or
   * the final results), and how many players it has. Only then does the page look for a newer build
   * of the site, and reload or offer to (see hostUpdates.ts).
   */
  setBetweenMatches(between: boolean, players: number): void;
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

/**
 * Peer-to-peer big screens keep what they were hosting by code, so a reload can start the same kind
 * of game again under the same code, and phones rejoin it by themselves.
 */
const LOCAL_PARTY_KEY = 'party.local.';

function saveLocalParty(party: PartySummary): void {
  try {
    localStorage.setItem(
      LOCAL_PARTY_KEY + party.code,
      JSON.stringify({ kind: party.kind, gameName: party.name })
    );
  } catch {
    // Storage is blocked; a reload will show the game as ended.
  }
}

function loadLocalParty(code: string): { kind: PartyKind; gameName: string } | undefined {
  try {
    const saved = JSON.parse(localStorage.getItem(LOCAL_PARTY_KEY + code) ?? 'null') as unknown;
    if (
      saved &&
      typeof saved === 'object' &&
      'kind' in saved &&
      typeof saved.kind === 'string' &&
      Object.hasOwn(PARTY_KINDS, saved.kind)
    ) {
      const gameName =
        'gameName' in saved && typeof saved.gameName === 'string' ? saved.gameName : '';
      return { kind: saved.kind as PartyKind, gameName };
    }
  } catch {
    // Unreadable: treat it as gone.
  }
  return undefined;
}

function forgetLocalParty(code: string): void {
  try {
    localStorage.removeItem(LOCAL_PARTY_KEY + code);
  } catch {
    // Storage is blocked, so there's nothing to forget.
  }
}

/** Errors that mean this page can't be in the party it asked for, so it stops trying to enter it. */
const CANT_ENTER: ReadonlySet<ErrorCode> = new Set([
  'party_not_found',
  'party_full',
  'party_not_host',
  'party_unreachable',
]);

/** What to tell a phone that can't get through to its big screen, by how its last try failed. */
function unreachableText(closeCode: number): string {
  if (closeCode === CLOSE_REFUSED) {
    return (
      "The service that connects phones isn't letting new ones in. If lots have joined from this " +
      'Wi-Fi lately, it can take about an hour to clear.'
    );
  }
  if (closeCode === CLOSE_NO_SIGNALING) {
    return "Can't reach the service that connects phones. Check your internet connection and try again.";
  }
  return "Can't reach that game's big screen. Join the same Wi-Fi as the big screen and try again.";
}

/** Failed attempts at a code this page has never been in before it says the screen is unreachable. */
const FIRST_JOIN_TRIES = 3;

const RETRY_MS = 400;
const RETRY_STEP_MS = 500;
const RETRY_MAX_MS = 4000;

/**
 * The link for a party game's page: the big screen, or a player's phone. In the default
 * peer-to-peer mode a big screen runs the game in its own tab (localHost.ts) and phones connect to
 * it over WebRTC (peer.ts); in server mode every page uses a WebSocket to the Node server.
 *
 * In peer-to-peer mode nothing outlives the big screen, so a phone that loses it keeps trying for
 * PARTY_HOST_GRACE_SECONDS (a reload takes a few) and then reports the game as ended, as the server
 * would have.
 */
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
  // Every game's join screen and lobbies have these ids.
  addReportButton('#s-join, #s-lobby, #h-lobby');
  let socket: PartySocket | undefined;
  /** What the open socket is connected to (see SocketOpener.target). */
  let socketTarget: string | null = null;
  let code: string | null = null;
  let hostToken: string | undefined;
  let pendingHost: { kind: PartyKind; gameName: string } | undefined;
  let retries = 0;
  let stopped = false;
  /** Codes this page has been in, so losing one is a reconnect and not a wrong code. */
  const entered = new Set<string>();
  /** When this page lost its party's big screen, while trying to reach it again. */
  let lostSince: number | null = null;
  /** When the open link last brought a message: a dead link is noticed only some time after. */
  let lastHeard = Date.now();
  /** Failed attempts at a code this page has never been in. */
  let firstTries = 0;
  const awake = role === 'player' ? new PhoneAwake() : undefined;
  const offerToLeave = role === 'player' ? leaveOffer(() => leave()) : undefined;
  const showStatus = (connected: boolean) => {
    offerToLeave?.(connected);
    handlers.onStatus(connected);
  };

  const p2pHost = NET_MODE === 'p2p' && role === 'host';
  let host: LocalHost | undefined;
  const opener: SocketOpener | Promise<SocketOpener> =
    NET_MODE === 'server'
      ? webSocketOpener(appRoot)
      : role === 'player'
        ? peerOpener()
        : import('./localHost').then(
            module => {
              host = module.localHost();
              return host.opener;
            },
            async () => {
              // Most likely a new build was published as this page loaded, replacing its files.
              netLog.problem("couldn't load the page's game files");
              if (!(await reloadIfOutdated())) {
                stopped = true;
                handlers.onFatal("Couldn't load the game. Reload to try again.");
              }
              return new Promise<never>(() => {});
            }
          );

  let resolvedOpener = opener instanceof Promise ? undefined : opener;
  const openerReady = Promise.resolve(opener).then(ready => (resolvedOpener = ready));

  /** Tells this tab's game server what it will host, before its loopback opens. */
  const prepareHost = (options: Parameters<LocalHost['prepare']>[0]) => {
    if (host) host.prepare(options);
    else void openerReady.then(() => host?.prepare(options));
  };

  const sendRaw = (message: ClientMessage): boolean => {
    if (!socket?.isOpen) return false;
    socket.send(JSON.stringify(message));
    return true;
  };

  /** Hosts or enters as asked, once the socket is open, opening one to the right place if needed. */
  const join = () => {
    if (!connectTo()) return;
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

  /** Stops trying to reach a party and tells the page why. */
  const giveUp = (reason: ErrorCode, text: string) => {
    netLog.problem(`gave up on ${code}: ${reason}`);
    awake?.keep(false);
    if (code) forgetHostToken(code);
    code = null;
    hostToken = undefined;
    lostSince = null;
    firstTries = 0;
    clearTimeout(retryTimer);
    if (NET_MODE === 'p2p') {
      closeSocket();
      // Nothing left to reconnect to, so stop showing that it's trying.
      showStatus(true);
    }
    handlers.onError(reason, text);
  };

  /** The player would rather join another game than wait for this one's big screen. */
  const leave = () => {
    netLog.info(`left ${code ?? 'no game'} to join another`);
    awake?.keep(false);
    // Asking for this code again is a new try at it, not a reconnect.
    if (code) entered.delete(code);
    code = null;
    lostSince = null;
    firstTries = 0;
    clearTimeout(retryTimer);
    closeSocket();
    showStatus(true);
    // The one error whose text every page shows as it is.
    handlers.onError('party_unreachable', 'Enter the 4-letter code from the big screen.');
  };

  /** Opens the right page for a game of another kind than this page's. Returns false if it's ours. */
  const goToItsPage = (party: PartySummary): boolean => {
    const here = globalThis.location.href;
    const page = otherGamePage(party.kind, party.code, here, appRoot);
    if (!page) return false;
    netLog.info(`${party.code} is a ${party.kind} game: opening its page`);
    stopped = true;
    closeSocket();
    carryName(party.kind, here, appRoot);
    // Replaced, so that Back doesn't return to a page that can't play this game.
    globalThis.location.replace(page);
    return true;
  };

  const handle = (message: ServerMessage) => {
    switch (message.type) {
      case 'party-entered': {
        // Before saying hello, so the game never counts a player who's about to go.
        if (role === 'player' && goToItsPage(message.party)) break;
        code = message.party.code;
        entered.add(code);
        awake?.keep(true);
        lostSince = null;
        firstTries = 0;
        if (message.hostToken) {
          hostToken = message.hostToken;
          saveHostToken(code, hostToken);
        }
        if (p2pHost) saveLocalParty(message.party);
        netLog.info(
          `entered ${message.party.kind} game ${code} as ${role}, ${message.party.players} players` +
            (role === 'player' ? `, big screen's build ${message.build ?? 'unstamped'}` : '')
        );
        handlers.onEntered(message.party);
        // The big screen is running a newer build than this phone's page, so catch up with it. The
        // page's address has the code by now, so it comes straight back.
        if (role === 'player' && isNewer(message.build)) void reloadIfOutdated();
        break;
      }
      case 'party': {
        if (message.data && typeof message.data === 'object' && 't' in message.data) {
          if (message.data.t === 'kicked') netLog.info('the host kicked this player');
        }
        handlers.onMessage(message.data);
        break;
      }
      case 'error': {
        netLog.problem(`game said ${message.code}: ${message.message}`);
        if (shouldRetryEntering(message.code)) {
          closeSocket();
          retry();
          break;
        }
        if (message.code === 'party_not_found' && code) {
          forgetHostToken(code);
          if (p2pHost) forgetLocalParty(code);
        }
        if (CANT_ENTER.has(message.code)) {
          awake?.keep(false);
          code = null;
          hostToken = undefined;
          // A phone's link goes to one big screen, which has nothing more to say to it.
          if (NET_MODE === 'p2p' && role === 'player') closeSocket();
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

  /**
   * A phone coming back to a party it was in can be turned away for a moment: its old link may still
   * hold a player slot until the heartbeat drops it, and (peer to peer) a big screen that just
   * reloaded answers before it has started the new game. Those get retried for the grace period.
   */
  const shouldRetryEntering = (error: ErrorCode): boolean => {
    if (role !== 'player' || !code || !entered.has(code)) return false;
    const transient =
      error === 'party_full' ||
      (NET_MODE === 'p2p' && error === 'party_not_found' && lostSince !== null);
    if (!transient) return false;
    lostSince ??= Date.now();
    return Date.now() - lostSince <= PARTY_HOST_GRACE_SECONDS * 1000;
  };

  let retryTimer: ReturnType<typeof setTimeout> | undefined;
  const retry = () => {
    if (stopped) return;
    clearTimeout(retryTimer);
    const wait = Math.min(RETRY_MAX_MS, RETRY_MS + retries * RETRY_STEP_MS);
    retries += 1;
    netLog.info(`trying again in ${wait} ms (try ${retries})`);
    retryTimer = setTimeout(() => {
      socketTarget = null;
      connectTo();
    }, wait);
  };

  /** A link closed or never opened. Decides whether to try again. */
  const onClosed = (closeCode: number, reason?: string) => {
    socket = undefined;
    socketTarget = null;
    showStatus(false);
    netLog.problem(
      `${code ?? 'no game yet'}: ${closeText(closeCode)}${reason ? `: ${reason}` : ''}` +
        (code && entered.has(code) ? ', after being in the game' : '')
    );
    if (closeCode === CLOSE_SERVER_FULL) {
      stopped = true;
      handlers.onFatal('The server is full. Try again later.');
      return;
    }
    if (closeCode === CLOSE_FATAL) {
      stopped = true;
      handlers.onFatal(reason ?? 'This game could not start. Reload to try again.');
      // A new build may have replaced files this page still wanted, such as the word list.
      if (role === 'host') void reloadIfOutdated();
      return;
    }
    if (NET_MODE === 'p2p' && role === 'player' && code) {
      if (entered.has(code)) {
        // A link that died quietly took up to QUIET_LIMIT_MS to notice, and a quiet lobby may have
        // sent nothing for longer than that.
        lostSince ??= Math.max(lastHeard, Date.now() - QUIET_LIMIT_MS);
        if (Date.now() - lostSince > PARTY_HOST_GRACE_SECONDS * 1000) {
          // Only a phone that could ask for the big screen knows that it's gone.
          if (closeCode === CLOSE_REFUSED || closeCode === CLOSE_NO_SIGNALING) {
            giveUp('party_unreachable', unreachableText(closeCode));
          } else {
            giveUp('party_not_found', 'This game has ended.');
          }
          return;
        }
      } else if (closeCode === CLOSE_NOT_FOUND) {
        giveUp('party_not_found', 'There is no game with that code.');
        return;
      } else if ((firstTries += 1) >= FIRST_JOIN_TRIES) {
        giveUp('party_unreachable', unreachableText(closeCode));
        return;
      }
    }
    retry();
  };

  const closeSocket = () => {
    const old = socket;
    socket = undefined;
    socketTarget = null;
    old?.close();
  };

  /**
   * Makes sure a socket is open, or opening, to where this page's party is. Returns true when the
   * socket is open and ready for messages.
   */
  function connectTo(): boolean {
    if (stopped) return false;
    if (!resolvedOpener) {
      void openerReady.then(join);
      return false;
    }
    return openWith(resolvedOpener);
  }

  function openWith(ready: SocketOpener): boolean {
    const target = ready.target(code);
    if (target === null) {
      closeSocket();
      return false;
    }
    if (socket && socketTarget === target) return socket.isOpen;
    closeSocket();
    clearTimeout(retryTimer);
    socketTarget = target;
    const next: PartySocket = ready.open(target, {
      open: () => {
        if (socket !== next) return;
        retries = 0;
        showStatus(true);
        join();
      },
      message: text => {
        if (socket !== next) return;
        lastHeard = Date.now();
        handle(JSON.parse(text) as ServerMessage);
      },
      close: (closeCode, reason) => {
        if (socket === next) onClosed(closeCode, reason);
      },
    });
    socket = next;
    return next.isOpen;
  }

  // Phones freeze sockets while the screen sleeps; reconnect straight away on waking.
  // A link still opening is left to finish; one that died while asleep is noticed by its close.
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible' && !stopped && !socket) {
      clearTimeout(retryTimer);
      join();
    }
  });

  let wasBetween: boolean | undefined;
  const updates = role === 'host' && BUILD ? watchForUpdates(() => host) : undefined;

  connectTo();

  return {
    host(kind, gameName) {
      netLog.info(`starting a ${kind} game`);
      code = null;
      hostToken = undefined;
      pendingHost = { kind, gameName };
      prepareHost({ kind });
      join();
    },
    enter(next) {
      const wanted = normalizePartyCode(next);
      if (p2pHost) {
        // The game ran in this tab, so after a reload it's gone: start the same kind of game again,
        // under the same code if it can be had, for phones to find.
        const saved = loadLocalParty(wanted);
        netLog.info(
          `page reloaded: ${saved ? `starting ${saved.kind} again as` : 'nothing saved for'} ${wanted}`
        );
        if (!saved) {
          queueMicrotask(() => handlers.onError('party_not_found', 'This game has ended.'));
          return;
        }
        code = null;
        pendingHost = saved;
        prepareHost({ kind: saved.kind, preferCode: wanted });
        join();
        return;
      }
      netLog.info(`${role} joining ${wanted}`);
      code = wanted;
      firstTries = 0;
      hostToken = role === 'host' ? loadHostToken(code) : undefined;
      pendingHost = undefined;
      join();
    },
    send: data => sendRaw({ type: 'party', data }),
    end: () => sendRaw({ type: 'end-party' }),
    setBetweenMatches(between, players) {
      if (between !== wasBetween) {
        netLog.info(`${between ? 'between matches' : 'match started'}, ${players} players`);
        wasBetween = between;
      }
      updates?.setState(between, players);
    },
    get code() {
      return code;
    },
  };
}

/** A host who clicked or typed this recently may be choosing settings, which a reload would lose. */
const HOST_BUSY_MS = 60_000;

/** Starts keeping this big screen's page up to date. */
function watchForUpdates(localHost: () => LocalHost | undefined): HostUpdates {
  let lastInput = -Infinity;
  const touched = () => (lastInput = Date.now());
  addEventListener('pointerdown', touched, true);
  addEventListener('keydown', touched, true);

  const updates = new HostUpdates({
    findNewer: findNewerBuild,
    canReloadQuietly: () =>
      !localHost()?.phoneCount &&
      // A page can't go back to full screen by itself.
      !document.fullscreenElement &&
      Date.now() - lastInput > HOST_BUSY_MS,
    reload: reloadOnceFor,
    offer: updateButton(() => {
      const host = localHost();
      if (host) host.reloading = true;
      location.reload();
    }),
  });
  setInterval(() => updates.check(), CHECK_EVERY_MS);
  document.addEventListener('visibilitychange', () => {
    if (document.visibilityState === 'visible') updates.check();
  });
  return updates;
}
