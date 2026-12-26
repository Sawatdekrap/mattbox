import { Peer } from 'peerjs';
import type { DataConnection } from 'peerjs';
import { GameHub } from '../../src/game/hub';
import type { HubLink } from '../../src/game/hub';
import { newPartyCode } from '../../src/game/party';
import type { Connection } from '../../src/game/party';
import { partyGameFactory } from '../../src/game/partyGames';
import type { PartyKind } from '../../src/game/protocol';
import { Dictionary } from '../../src/game/wobble/dictionary';
import type { DictionaryLease } from '../../src/game/wobble/dictionary';
import dictionaryUrl from '../../src/game/wobble/words.dawg?url';
import { IdleWatch, idleCover } from './hostIdle';
import type { IdleCover } from './hostIdle';
import { logLink } from './linkLog';
import type { LinkLog } from './linkLog';
import { netLog } from './netLog';
import {
  CHANNEL,
  peerIdFor,
  phoneName,
  PING,
  PING_EVERY_MS,
  PONG,
  QUIET_LIMIT_MS,
  SIGNALING,
  supportsWebRtc,
} from './peer';
import { CLOSE_FATAL } from './socket';
import { BUILD } from './version';
import type { PartySocket, SocketEvents, SocketOpener } from './socket';

/**
 * The game server, running in the big screen's own tab. It's the same GameHub the Node server runs,
 * with one party in it: the big screen reaches it through an in-page loopback, and phones through
 * WebRTC data channels, which it accepts as the peer `PEER_ID_PREFIX + code`.
 *
 * The tab is the server, so it has to stay open and awake: it holds a screen wake lock, and asks
 * before the page is closed or reloaded while phones are connected. A reload starts a fresh game
 * under the same code where it can, so phones find their way back to it by themselves.
 *
 * With no phones and nobody touching it for a while, it pauses: it leaves the signaling server and
 * lets the screen sleep until someone's back (hostIdle.ts). The game itself stays as it was.
 */

/** How long to keep trying to take back a code after a reload, while the old tab's claim expires. */
const RECLAIM_FOR_MS = 8000;
const RECLAIM_RETRY_MS = 1000;
/** Fresh codes to try before giving up for a while (each clash is with another game, worldwide). */
const FRESH_CODE_TRIES = 8;
/** Waits between rounds of tries when the signaling server can't be reached. */
const OFFLINE_RETRY_MS = [1000, 2000, 4000, 8000];
/** After a party ends, phones get a moment to hear about it before the channels close. */
const LINGER_MS = 1500;

/** A message and its fields on one line for the connection log, which leaves out what people typed. */
const withFields = (message: string, fields: object): string =>
  [
    message,
    ...Object.entries(fields)
      .filter(([name]) => name !== 'gameName')
      .map(([name, value]) => `${name} ${String(value)}`),
  ].join(', ');

const log = {
  info: (fields: object, message: string) => {
    console.debug(`[host] ${message}`, fields);
    netLog.info(withFields(message, fields));
  },
  warn: (fields: object, message: string) => {
    console.warn(`[host] ${message}`, fields);
    netLog.problem(withFields(message, fields));
  },
};

/** Fetches Wobble's dictionary from the site, once. Only a big screen hosting Wobble or Fuse needs it. */
let dictionary: Promise<Dictionary> | undefined;
function loadDictionary(): Promise<Dictionary> {
  dictionary ??= fetch(dictionaryUrl)
    .then(response => {
      if (!response.ok) throw new Error(`Dictionary: HTTP ${response.status}`);
      return response.arrayBuffer();
    })
    .then(buffer => Dictionary.fromBytes(new Uint8Array(buffer)))
    .catch((error: unknown) => {
      dictionary = undefined;
      throw error;
    });
  return dictionary;
}

export interface PrepareOptions {
  kind: PartyKind;
  /** A code to take back: the one this screen was hosting before a reload. */
  preferCode?: string;
}

/** A phone's channel, from its first knock. */
interface Phone {
  link?: HubLink;
  lastHeard: number;
  /** It has asked for something. The landing page only looks up which game a code is, then goes. */
  spoke?: boolean;
  log: LinkLog;
}

class LocalHost {
  private hub?: GameHub;
  private peer?: Peer;
  private code?: string;
  private wobbleDictionary?: Dictionary;
  private ready?: Promise<void>;
  private prepared?: PrepareOptions;
  private readonly phones = new Map<DataConnection, Phone>();
  private sweep?: ReturnType<typeof setInterval>;
  private wakeLock?: WakeLockSentinel;
  private ended = false;
  private readonly idle = new IdleWatch();
  private cover?: IdleCover;
  /** Off the signaling server until someone comes back to the big screen. */
  private paused = false;
  /** Someone came back, and the signaling server hasn't let this screen back in yet. */
  private resuming = false;
  /** The signaling server was lost and hasn't been reached since: log that once, not every try. */
  private signalingLost = false;
  /** Set when the host has chosen to reload, so closing the page doesn't ask again. */
  reloading = false;

  /** Says what the next game will be, before the loopback opens. */
  prepare(options: PrepareOptions): void {
    this.prepared = options;
    this.ended = false;
  }

  /** The loopback for the big screen's own page. */
  readonly opener: SocketOpener = {
    // Nothing to connect to until the page has said what to host.
    target: () => (this.prepared ? 'local' : null),
    open: (_target, events) => this.openLoopback(events),
  };

  private openLoopback(events: SocketEvents): PartySocket {
    let open = false;
    let closed = false;
    let link: HubLink | undefined;
    const connection: Connection = {
      get isOpen() {
        return open && !closed;
      },
      // Delivered asynchronously, as a network would, so the page never re-enters the hub.
      send: text => queueMicrotask(() => !closed && events.message(text)),
    };

    this.start()
      .then(() => {
        if (closed) return;
        link = this.hub!.connect(connection, { canHost: true });
        if (!link) throw new Error('The hub refused the big screen');
        open = true;
        events.open();
      })
      .catch((error: unknown) => {
        log.warn({ error }, 'could not start hosting');
        if (!closed) {
          closed = true;
          const reason = error instanceof Error ? error.message : String(error);
          events.close(CLOSE_FATAL, `${reason} Reload to try again.`);
        }
      });

    return {
      get isOpen() {
        return open && !closed;
      },
      send: text => {
        if (open && !closed) queueMicrotask(() => link?.message(text));
      },
      close: () => {
        closed = true;
        link?.closed();
      },
    };
  }

  /** Claims a code with the signaling server and gets the game's files, once per game. */
  private start(): Promise<void> {
    if (this.ended) return Promise.reject(new Error('This game has ended.'));
    this.ready ??= this.setUp().catch((error: unknown) => {
      // Let the next loopback attempt try again.
      this.ready = undefined;
      throw error;
    });
    return this.ready;
  }

  private async setUp(): Promise<void> {
    if (!supportsWebRtc()) throw new Error('This browser has no WebRTC, so phones could not join.');
    const kind = this.prepared?.kind;
    if (kind === 'wobble' || kind === 'fuse') {
      this.wobbleDictionary ??= await loadDictionary().catch(() => {
        throw new Error("Couldn't load the word list.");
      });
    }
    if (!this.peer) await this.claimCode(this.prepared?.preferCode);
    this.hub ??= this.createHub();
    this.keepAwake();
  }

  private createHub(): GameHub {
    const hub = new GameHub({
      createPartyGame: partyGameFactory({ leaseWobbleDictionary: () => this.leaseDictionary() }),
      maxGames: 1,
      newCode: () => this.code!,
      log,
      build: BUILD ?? undefined,
    });
    hub.onPartyEnded = () => this.endHosting();
    return hub;
  }

  private leaseDictionary(): DictionaryLease {
    if (!this.wobbleDictionary) throw new Error('The Wobble dictionary has not loaded');
    return { dictionary: this.wobbleDictionary, release: () => {} };
  }

  /**
   * Registers as the peer for a code: the preferred one if it frees up in time, else a fresh one.
   * Only a code that stays taken is given up; an unreachable signaling server is waited out.
   */
  private async claimCode(preferCode: string | undefined): Promise<void> {
    let wanted = preferCode;
    for (let round = 0; ; round += 1) {
      let offline = false;
      if (wanted) {
        const until = Date.now() + RECLAIM_FOR_MS;
        let result: 'ok' | 'taken' | 'offline';
        do {
          result = await this.tryClaim(wanted);
          if (result === 'ok') return;
          if (result === 'offline') break;
          await sleep(RECLAIM_RETRY_MS);
        } while (Date.now() < until);
        if (result === 'offline') offline = true;
        else wanted = undefined;
      }
      if (!wanted && !offline) {
        for (let tries = 0; tries < FRESH_CODE_TRIES; tries += 1) {
          const result = await this.tryClaim(newPartyCode(new Set()));
          if (result === 'ok') return;
          if (result === 'offline') break;
        }
      }
      if (round >= OFFLINE_RETRY_MS.length) {
        throw new Error(
          "Can't get a game code from the service that connects phones. Check this screen's internet " +
            'connection. If lots of phones have joined from here lately, it can take about an hour to clear.'
        );
      }
      await sleep(OFFLINE_RETRY_MS[round]);
    }
  }

  private tryClaim(code: string): Promise<'ok' | 'taken' | 'offline'> {
    return new Promise(resolve => {
      const peer = new Peer(peerIdFor(code), SIGNALING);
      let settled = false;
      const settle = (result: 'ok' | 'taken' | 'offline', why = '') => {
        if (settled) return;
        settled = true;
        if (result !== 'ok') netLog.problem(`couldn't claim ${code}: ${why}`);
        if (result === 'ok') {
          this.adopt(peer, code);
        } else {
          peer.destroy();
        }
        resolve(result);
      };
      const timeout = setTimeout(() => settle('offline', 'signalling never answered'), 10_000);
      peer.on('open', () => settle('ok'));
      peer.on('error', error =>
        settle(
          error.type === 'unavailable-id' ? 'taken' : 'offline',
          `${error.type}: ${error.message}`
        )
      );
      peer.on('open', () => clearTimeout(timeout));
      peer.on('error', () => clearTimeout(timeout));
    });
  }

  /** Takes the claimed peer: accepts phones on it and keeps it registered. */
  private adopt(peer: Peer, code: string): void {
    this.peer = peer;
    this.code = code;
    log.info({ code }, 'hosting');
    peer.on('connection', channel => this.acceptPhone(channel));
    // Losing the signaling server only stops new phones joining; reconnect to it in the background.
    let wait = 1000;
    peer.on('disconnected', () => {
      if (this.peer !== peer || peer.destroyed || this.paused) return;
      if (!this.signalingLost) netLog.problem('lost signalling: no new phones until it is back');
      this.signalingLost = true;
      if (this.resuming) this.cover?.stillTrying();
      setTimeout(() => {
        if (this.peer === peer && !peer.destroyed && peer.disconnected && !this.paused) {
          peer.reconnect();
        }
      }, wait);
      wait = Math.min(wait * 2, 15_000);
    });
    peer.on('open', () => {
      wait = 1000;
      if (this.signalingLost) netLog.info('signalling is back');
      this.signalingLost = false;
      if (!this.resuming) return;
      this.resuming = false;
      this.idle.used();
      this.cover?.hide();
    });
    peer.on('error', error => {
      // Repeats with every try at reconnecting.
      if (!this.signalingLost) log.warn({ type: error.type }, 'signaling error');
      // Another game took the code while this one was paused. Nobody's connected, so start afresh:
      // a reload tries for the code again, then picks a new one.
      if (this.resuming && error.type === 'unavailable-id') location.reload();
    });
    this.idle.used();
    const used = () => this.idle.used();
    addEventListener('pointerdown', used, true);
    addEventListener('keydown', used, true);
    this.sweep = setInterval(() => {
      // Counted before quiet phones go: after the computer sleeps, they're all quiet at once.
      if (this.phoneCount > 0) this.idle.used();
      this.dropQuietPhones();
      if (this.idle.isIdle) this.pause();
    }, PING_EVERY_MS);
  }

  /** Nobody's using this screen: leave the signaling server and let the screen sleep. */
  private pause(): void {
    if (this.paused || this.resuming || this.ended) return;
    log.info({ code: this.code }, 'paused: nobody is here');
    this.paused = true;
    this.cover ??= idleCover(() => this.resume());
    this.cover.ask();
    // Only leaves the signaling server. The peer keeps its id to reconnect with.
    this.peer?.disconnect();
    void this.wakeLock?.release().catch(() => {});
  }

  /** Someone's back: take the code up again. The cover goes once phones can join. */
  private resume(): void {
    log.info({ code: this.code }, 'resuming');
    this.paused = false;
    this.resuming = true;
    this.takeWakeLock();
    if (this.peer?.disconnected) this.peer.reconnect();
  }

  private acceptPhone(channel: DataConnection): void {
    // The caller picks the channel's serialization, and PeerJS builds whatever it names, so check
    // this is a data channel of the kind phones open before touching it.
    if (
      typeof channel?.on !== 'function' ||
      typeof channel.close !== 'function' ||
      channel.serialization !== CHANNEL.serialization
    ) {
      try {
        channel?.close?.();
      } catch {
        // Not a channel: nothing to close.
      }
      return;
    }
    this.idle.used();
    const name = phoneName(channel.peer);
    netLog.info(`${name}: connecting`);
    const phone: Phone = { lastHeard: Date.now(), log: logLink(channel.peerConnection, name) };
    const connection: Connection = {
      get isOpen() {
        return channel.open;
      },
      send: text => channel.send(text),
    };
    channel.on('open', () => {
      if (!this.hub || this.ended) {
        channel.close();
        return;
      }
      phone.lastHeard = Date.now();
      phone.link = this.hub.connect(connection, { canHost: false });
      if (phone.link) {
        phone.log.opened();
      } else {
        phone.log.failed('turned away: too many connections');
        channel.close();
      }
    });
    channel.on('data', data => {
      if (typeof data !== 'string') return;
      phone.lastHeard = Date.now();
      if (data === PING) channel.send(PONG);
      else if (data !== PONG) {
        phone.spoke = true;
        phone.link?.message(data);
      }
    });
    const gone = (why: string) => {
      if (!this.phones.has(channel)) return;
      if (phone.link && !phone.spoke) phone.log.finished('only looked up the game');
      else phone.log.failed(why);
      this.phones.delete(channel);
      phone.link?.closed();
      channel.close();
    };
    channel.on('close', () => gone('the link closed'));
    channel.on('error', error => gone(`link error ${error.type}`));
    this.phones.set(channel, phone);
  }

  private dropQuietPhones(): void {
    const now = Date.now();
    for (const [channel, phone] of this.phones) {
      try {
        const quiet = now - phone.lastHeard;
        if (quiet > QUIET_LIMIT_MS) {
          phone.log.failed(
            phone.link ? `heard nothing for ${Math.round(quiet / 1000)} s` : 'the link never opened'
          );
          this.phones.delete(channel);
          phone.link?.closed();
          channel.close();
        } else if (channel.open) {
          channel.send(PING);
        }
      } catch (error) {
        // One broken channel mustn't stop the sweep for the rest.
        this.phones.delete(channel);
        phone.log.failed('sending to it failed');
        phone.link?.closed();
        log.warn({ error }, 'dropped a broken channel');
      }
    }
  }

  /** Phones connected right now. */
  get phoneCount(): number {
    let count = 0;
    for (const phone of this.phones.values()) if (phone.link) count += 1;
    return count;
  }

  /** The party ended: let phones hear so, then stop answering as its code. */
  private endHosting(): void {
    this.ended = true;
    void this.wakeLock?.release().catch(() => {});
    setTimeout(() => {
      clearInterval(this.sweep);
      for (const channel of this.phones.keys()) channel.close();
      this.phones.clear();
      this.peer?.destroy();
    }, LINGER_MS);
  }

  /** Keeps the screen on while hosting, taking the lock again whenever the tab comes back. */
  private keepAwake(): void {
    if (this.wakeLockWanted) return;
    this.wakeLockWanted = true;
    const take = () => this.takeWakeLock();
    document.addEventListener('visibilitychange', take);
    addEventListener('pointerdown', take, { once: true });
    take();
  }

  private takeWakeLock(): void {
    if (!('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
    if (this.ended || this.paused || (this.wakeLock && !this.wakeLock.released)) return;
    navigator.wakeLock
      .request('screen')
      .then(lock => {
        this.wakeLock = lock;
        // Paused or ended while asking.
        if (this.paused || this.ended) void lock.release().catch(() => {});
      })
      .catch(() => {
        // Refused (no user gesture yet, low battery, insecure page): the screen may sleep.
      });
  }

  private wakeLockWanted = false;
}

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

let instance: LocalHost | undefined;

/** The page's one local host. Created on first use, so only big screens ever start one. */
export function localHost(): LocalHost {
  if (!instance) {
    instance = new LocalHost();
    const host = instance;
    // Closing or reloading the tab ends the game for every phone, so check first.
    addEventListener('beforeunload', event => {
      if (host.phoneCount > 0 && !host.reloading) event.preventDefault();
    });
  }
  return instance;
}

export type { LocalHost };
