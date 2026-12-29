import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { PartyKind, ServerMessage } from '../../src/game/protocol';
import { connectParty } from './connection';
import { OFFER_AFTER_MS } from './leaveGame';
import { CLOSE_LOST, CLOSE_NOT_FOUND } from './socket';
import type { SocketEvents } from './socket';

/** Every link the page has opened, newest last. */
const links = vi.hoisted(
  () => [] as { code: string; events: SocketEvents; sent: string[]; closed: boolean }[]
);
vi.mock('./netReport', () => ({ addReportButton: () => {} }));
vi.mock('./peer', () => ({
  QUIET_LIMIT_MS: 15_000,
  peerOpener: () => ({
    target: (code: string | null) => code,
    open(code: string, events: SocketEvents) {
      const link = { code, events, sent: [] as string[], closed: false };
      links.push(link);
      let open = false;
      const opened = events.open;
      events.open = () => {
        open = true;
        opened();
      };
      return {
        get isOpen() {
          return open && !link.closed;
        },
        send: (text: string) => void link.sent.push(text),
        close: () => {
          link.closed = true;
        },
      };
    },
  }),
}));

class FakeButton extends EventTarget {
  hidden = false;
}

describe("a phone's connection", () => {
  let button: FakeButton;
  const replace = vi.fn();
  const handlers = {
    onMessage: vi.fn(),
    onEntered: vi.fn(),
    onStatus: vi.fn(),
    onError: vi.fn(),
    onFatal: vi.fn(),
  };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.clearAllMocks();
    links.length = 0;
    button = new FakeButton();
    vi.stubGlobal(
      'document',
      Object.assign(new EventTarget(), {
        visibilityState: 'visible',
        createElement: () => button,
        querySelector: (selector: string) => (selector === '#conn' ? { append: () => {} } : null),
      })
    );
    vi.stubGlobal('addEventListener', () => {});
    vi.stubGlobal('location', { href: 'https://party.example/gauntlet/', replace });
    vi.stubGlobal('localStorage', { getItem: () => null, setItem: () => {}, removeItem: () => {} });
  });
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.useRealTimers();
  });

  const last = () => links.at(-1)!;
  const say = (message: ServerMessage) => last().events.message(JSON.stringify(message));
  const enter = (kind: PartyKind, code: string) => {
    const net = connectParty('player', handlers);
    net.enter(code);
    last().events.open();
    say({
      type: 'party-entered',
      party: { code, kind, name: kind, players: 0, maxPlayers: 24 },
      role: 'player',
    });
    return net;
  };

  it('joins a game of its own kind', () => {
    enter('gauntlet', 'BCDF');
    expect(handlers.onEntered).toHaveBeenCalledOnce();
    expect(replace).not.toHaveBeenCalled();
  });

  it("goes to another kind of game's page instead of joining it", async () => {
    enter('fuse', 'BCDF');
    expect(String(replace.mock.calls[0][0])).toBe('https://party.example/fuse/?code=BCDF');
    expect(handlers.onEntered).not.toHaveBeenCalled();
    expect(last().closed).toBe(true);
    await vi.advanceTimersByTimeAsync(60_000);
    expect(links).toHaveLength(1);
  });

  it('offers a way out only once the big screen has been gone a while', async () => {
    enter('gauntlet', 'BCDF');
    expect(button.hidden).toBe(true);
    last().events.close(CLOSE_LOST);
    await vi.advanceTimersByTimeAsync(OFFER_AFTER_MS - 1);
    expect(button.hidden).toBe(true);
    // A try that fails in the meantime doesn't start the wait again.
    last().events.close(CLOSE_LOST);
    await vi.advanceTimersByTimeAsync(1);
    expect(button.hidden).toBe(false);
  });

  it('takes the way out back when the big screen returns', async () => {
    enter('gauntlet', 'BCDF');
    last().events.close(CLOSE_LOST);
    await vi.advanceTimersByTimeAsync(OFFER_AFTER_MS);
    expect(button.hidden).toBe(false);
    last().events.open();
    expect(button.hidden).toBe(true);
  });

  it('leaves for a new code straight away, and stops trying the old one', async () => {
    const net = enter('gauntlet', 'BCDF');
    last().events.close(CLOSE_LOST);
    await vi.advanceTimersByTimeAsync(OFFER_AFTER_MS);
    button.dispatchEvent(new Event('click'));
    expect(net.code).toBeNull();
    expect(button.hidden).toBe(true);
    expect(handlers.onStatus).toHaveBeenLastCalledWith(true);
    expect(handlers.onError).toHaveBeenCalledExactlyOnceWith(
      'party_unreachable',
      expect.stringContaining('4-letter code')
    );
    const before = links.length;
    await vi.advanceTimersByTimeAsync(60_000);
    expect(links).toHaveLength(before);

    net.enter('GHJK');
    expect(last().code).toBe('GHJK');
  });

  it('is told straight away if it asks for the game it left and it has gone', async () => {
    const net = enter('gauntlet', 'BCDF');
    last().events.close(CLOSE_LOST);
    await vi.advanceTimersByTimeAsync(OFFER_AFTER_MS);
    button.dispatchEvent(new Event('click'));
    net.enter('BCDF');
    last().events.close(CLOSE_NOT_FOUND);
    expect(handlers.onError).toHaveBeenLastCalledWith('party_not_found', expect.any(String));
  });
});
