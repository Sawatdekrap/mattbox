import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { peerOpener, signalingOptions } from './peer';
import { CLOSE_LOST, CLOSE_NO_SIGNALING, CLOSE_NOT_FOUND, CLOSE_REFUSED } from './socket';

/** A stand-in for PeerJS's Peer, whose events the test fires. */
const { FakePeer } = vi.hoisted(() => {
  type Listener = (value?: unknown) => void;
  class FakePeer {
    static last: FakePeer;
    id: string | null = null;
    private readonly listeners = new Map<string, Listener>();
    constructor() {
      FakePeer.last = this;
    }
    on(event: string, listener: Listener): void {
      this.listeners.set(event, listener);
    }
    fire(event: string, value?: unknown): void {
      this.listeners.get(event)?.(value);
    }
    connect() {
      return { on: () => {}, send: () => {} };
    }
    destroy(): void {}
  }
  return { FakePeer };
});
vi.mock('peerjs', () => ({ Peer: FakePeer }));

describe('signalingOptions', () => {
  const page = 'http://192.168.1.20:5173/slapdash/?code=ABCD';

  it("uses PeerJS's own server unless told otherwise", () => {
    expect(signalingOptions(undefined, page)).toEqual({ debug: 1 });
  });

  it('takes a path on the address the page came from', () => {
    expect(signalingOptions('/signal/', page)).toMatchObject({
      host: '192.168.1.20',
      port: 5173,
      path: '/signal/',
      secure: false,
    });
  });

  it('takes a server elsewhere', () => {
    expect(signalingOptions('https://signal.example.com', page)).toMatchObject({
      host: 'signal.example.com',
      port: 443,
      path: '/',
      secure: true,
    });
  });
});

describe('a phone that cannot get through', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('RTCPeerConnection', class {});
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  function open() {
    const close = vi.fn();
    peerOpener().open('ABCD', { open: vi.fn(), message: vi.fn(), close });
    return { close, peer: FakePeer.last };
  }

  it('says the signaling server is out of reach when it never got an id', () => {
    const { close, peer } = open();
    peer.fire('error', { type: 'server-error' });
    expect(close).toHaveBeenCalledWith(CLOSE_NO_SIGNALING);
  });

  it('says it was turned away when it got an id but no connection', () => {
    const { close, peer } = open();
    peer.id = 'phone';
    peer.fire('error', { type: 'network' });
    expect(close).toHaveBeenCalledWith(CLOSE_REFUSED);
  });

  it('blames the link once signaling has let it in', () => {
    const { close, peer } = open();
    peer.id = 'phone';
    peer.fire('open');
    vi.advanceTimersByTime(15_000);
    expect(close).toHaveBeenCalledWith(CLOSE_LOST);
  });

  it('says there is no such game when nobody has the code', () => {
    const { close, peer } = open();
    peer.id = 'phone';
    peer.fire('open');
    peer.fire('error', { type: 'peer-unavailable' });
    expect(close).toHaveBeenCalledWith(CLOSE_NOT_FOUND);
  });
});
