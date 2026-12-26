import { Peer } from 'peerjs';
import type { DataConnection, PeerOptions } from 'peerjs';
import { CLOSE_LOST, CLOSE_NO_SIGNALING, CLOSE_NOT_FOUND, CLOSE_REFUSED } from './socket';
import type { PartySocket, SocketOpener } from './socket';

/**
 * Peer-to-peer play: the big screen runs the game in its own tab (localHost.ts) and each phone opens
 * a WebRTC data channel straight to it, over the local network when they share one.
 *
 * WebRTC needs a matchmaker to introduce the two ends: the signaling server. By default this uses
 * PeerJS's free public one, which only carries the few KB of setup per connection; game traffic never
 * goes through it. A big screen registers as the peer `PEER_ID_PREFIX + code`, so a phone that knows
 * the code knows whom to call. VITE_SIGNALING points it at another server (docs/SIGNALING.md).
 */
export const PEER_ID_PREFIX = 'mattbox-party-v1-';

/**
 * Signaling and ICE settings. Unset fields use PeerJS's defaults (its cloud server, Google STUN,
 * PeerJS TURN, which had stopped resolving in December 2026). STUN is what lets phones on another
 * network join, so keep it. `server` is VITE_SIGNALING, and `page` the address it's relative to.
 */
export function signalingOptions(server: string | undefined, page: string): PeerOptions {
  if (!server) return { debug: 1 };
  const url = new URL(server, page);
  const secure = url.protocol === 'https:';
  return {
    debug: 1,
    host: url.hostname,
    port: Number(url.port) || (secure ? 443 : 80),
    path: url.pathname.endsWith('/') ? url.pathname : `${url.pathname}/`,
    secure,
  };
}

export const SIGNALING = signalingOptions(
  import.meta.env.VITE_SIGNALING,
  globalThis.location?.href
);

export const peerIdFor = (code: string): string => PEER_ID_PREFIX + code;

/**
 * Data channels don't reliably notice a peer that vanished (a phone that slept, a laptop that left
 * the Wi-Fi), so each end pings the other and drops the link after a quiet spell.
 */
export const PING = '~ping';
export const PONG = '~pong';
export const PING_EVERY_MS = 4000;
export const QUIET_LIMIT_MS = 15_000;
/** How long a phone waits for a data channel to open before trying again. */
const OPEN_TIMEOUT_MS = 15_000;

/** Options every data channel uses: ordered and reliable like a WebSocket, strings sent as-is. */
export const CHANNEL = { reliable: true, serialization: 'raw' } as const;

export function supportsWebRtc(): boolean {
  return typeof RTCPeerConnection === 'function';
}

/**
 * A phone's links to big screens: one data channel to the big screen with the party's code. Each
 * link has its own short-lived Peer, so a phone waking from sleep starts afresh.
 */
export function peerOpener(): SocketOpener {
  return {
    target: code => code,
    open(code, events) {
      let peer: Peer | undefined;
      let channel: DataConnection | undefined;
      let open = false;
      let done = false;
      /** The signaling server has let this phone in, so any trouble after this is with the link. */
      let signaled = false;
      let lastHeard = Date.now();
      const timers: ReturnType<typeof setTimeout>[] = [];

      const finish = (closeCode: number | null) => {
        if (done) return;
        done = true;
        open = false;
        for (const timer of timers) clearTimeout(timer);
        peer?.destroy();
        if (closeCode !== null) events.close(closeCode);
      };

      /**
       * Why the link didn't open. Browsers hide the reason a WebSocket failed, but PeerJS first
       * fetches an id over HTTP: with one in hand the server is up, and it's the WebSocket it refused.
       */
      const failure = () => (signaled ? CLOSE_LOST : peer?.id ? CLOSE_REFUSED : CLOSE_NO_SIGNALING);

      if (!supportsWebRtc()) {
        queueMicrotask(() => finish(CLOSE_LOST));
      } else {
        peer = new Peer(SIGNALING);
        timers.push(setTimeout(() => finish(failure()), OPEN_TIMEOUT_MS));
        peer.on('error', error => {
          finish(error.type === 'peer-unavailable' ? CLOSE_NOT_FOUND : failure());
        });
        peer.on('open', () => {
          if (done || !peer) return;
          signaled = true;
          channel = peer.connect(peerIdFor(code), CHANNEL);
          channel.on('open', () => {
            if (done) return;
            open = true;
            lastHeard = Date.now();
            clearTimeout(timers[0]);
            // The channel is up, so the signaling server is no longer needed.
            peer?.disconnect();
            const ping = setInterval(() => {
              if (Date.now() - lastHeard > QUIET_LIMIT_MS) finish(CLOSE_LOST);
              else channel?.send(PING);
            }, PING_EVERY_MS);
            timers.push(ping as unknown as ReturnType<typeof setTimeout>);
            events.open();
          });
          channel.on('data', data => {
            if (done || typeof data !== 'string') return;
            lastHeard = Date.now();
            if (data === PONG) return;
            if (data === PING) {
              channel?.send(PONG);
              return;
            }
            events.message(data);
          });
          channel.on('close', () => finish(CLOSE_LOST));
          channel.on('error', () => finish(CLOSE_LOST));
        });
      }

      const socket: PartySocket = {
        get isOpen() {
          return open && !done;
        },
        send: text => {
          if (open && !done) channel?.send(text);
        },
        close: () => finish(null),
      };
      return socket;
    },
  };
}
