import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import { newPartyCode, Party } from './party';
import type { PartyClient, PartyGame } from './party';
import { PARTY_CODE_LENGTH, PARTY_CODE_LETTERS } from './protocol';

function fakeSocket() {
  return { readyState: WebSocket.OPEN, send: vi.fn() } as unknown as WebSocket & {
    send: ReturnType<typeof vi.fn>;
  };
}

function fakeGame() {
  const clients: PartyClient[] = [];
  const disconnect = vi.fn();
  const handle = vi.fn();
  const stop = vi.fn();
  const game: PartyGame = {
    playerCount: 3,
    connect: (client: PartyClient) => clients.push(client),
    disconnect,
    handle,
    stop,
  };
  return { game, clients, disconnect, handle, stop };
}

describe('party', () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  function party(maxPlayers = 2, maxConnections?: number) {
    const fake = fakeGame();
    const onHostGone = vi.fn();
    const created = new Party({
      code: 'BCDF',
      kind: 'wobble',
      name: 'Words',
      maxPlayers,
      maxConnections,
      game: fake.game,
      hostGraceMs: 1000,
      onHostGone,
    });
    return { party: created, game: fake, onHostGone };
  }

  it('tells a client it has entered, then wraps the game’s messages for it', () => {
    const { party: p, game } = party();
    const socket = fakeSocket();
    p.enter(socket, 'host');

    expect(JSON.parse(socket.send.mock.calls[0][0] as string)).toEqual({
      type: 'party-entered',
      party: { code: 'BCDF', kind: 'wobble', name: 'Words', players: 3, maxPlayers: 2 },
      role: 'host',
      hostToken: expect.stringMatching(/^[\w-]{24}$/),
    });
    expect(game.clients[0].role).toBe('host');
    game.clients[0].send({ t: 'hi' });
    expect(JSON.parse(socket.send.mock.calls[1][0] as string)).toEqual({
      type: 'party',
      data: { t: 'hi' },
    });
  });

  it('serialises a message sent to many clients once', () => {
    const { party: p, game } = party(3);
    const sockets = [fakeSocket(), fakeSocket(), fakeSocket()];
    for (const socket of sockets) p.enter(socket, 'player');
    const stringify = vi.spyOn(JSON, 'stringify');

    const message = { t: 'tick', n: 1 };
    for (const client of game.clients) client.send(message);
    game.clients[0].send({ t: 'tick', n: 2 });

    expect(stringify).toHaveBeenCalledTimes(2);
    stringify.mockRestore();
    const sent = sockets.map(socket => socket.send.mock.calls.at(-1)?.[0] as string);
    expect(sent.slice(1)).toEqual([sent[1], sent[1]]);
    expect(JSON.parse(sent[1])).toEqual({ type: 'party', data: message });
    expect(JSON.parse(sent[0])).toEqual({ type: 'party', data: { t: 'tick', n: 2 } });
  });

  it('gives its host token only to big screens, and checks tokens against it', () => {
    const { party: p } = party();
    const screen = fakeSocket();
    const phone = fakeSocket();
    p.enter(screen, 'host');
    p.enter(phone, 'player');
    const { hostToken } = JSON.parse(screen.send.mock.calls[0][0] as string) as {
      hostToken: string;
    };
    expect(JSON.parse(phone.send.mock.calls[0][0] as string)).not.toHaveProperty('hostToken');

    expect(p.isHostToken(hostToken)).toBe(true);
    expect(p.isHostToken(undefined)).toBe(false);
    expect(p.isHostToken('')).toBe(false);
    expect(p.isHostToken(`${hostToken}x`)).toBe(false);
    expect(p.isHostToken(hostToken.replace(/^./, c => (c === 'A' ? 'B' : 'A')))).toBe(false);
    expect(party().party.isHostToken(hostToken)).toBe(false);
  });

  it('passes messages to the game only from clients that entered', () => {
    const { party: p, game } = party();
    const socket = fakeSocket();
    p.handle(socket, { t: 'start' });
    expect(game.handle).not.toHaveBeenCalled();

    p.enter(socket, 'player');
    p.handle(socket, { t: 'start' });
    expect(game.handle).toHaveBeenCalledWith(game.clients[0], { t: 'start' });
  });

  it('doesn’t send to closed sockets', () => {
    const { party: p } = party();
    const send = vi.fn();
    p.enter({ readyState: WebSocket.CLOSED, send } as unknown as WebSocket, 'player');
    expect(send).not.toHaveBeenCalled();
  });

  it('is full when every controller slot is taken, but always lets big screens in', () => {
    const { party: p } = party(1);
    p.enter(fakeSocket(), 'host');
    expect(p.isFull).toBe(false);
    p.enter(fakeSocket(), 'player');
    expect(p.isFull).toBe(true);
  });

  it('can let in more controllers than players, for phones that reconnect', () => {
    const { party: p } = party(1, 2);
    p.enter(fakeSocket(), 'player');
    expect(p.isFull).toBe(false);
    p.enter(fakeSocket(), 'player');
    expect(p.isFull).toBe(true);
    expect(p.summary().maxPlayers).toBe(1);
  });

  it('calls onHostGone once no big screen has been connected for hostGraceMs', () => {
    const { party: p, game, onHostGone } = party();
    const screen = fakeSocket();
    vi.advanceTimersByTime(900);
    p.enter(screen, 'host');
    vi.advanceTimersByTime(5000);
    expect(onHostGone).not.toHaveBeenCalled();

    // Phones still connected don't keep the party going.
    const phone = fakeSocket();
    p.enter(phone, 'player');
    p.leave(screen);
    p.leave(screen);
    expect(game.disconnect).toHaveBeenCalledOnce();
    expect(p.connectionCount).toBe(1);
    vi.advanceTimersByTime(1000);
    expect(onHostGone).toHaveBeenCalledOnce();
  });

  it('waits for the last big screen, and lets one that comes back in time keep the party', () => {
    const { party: p, onHostGone } = party();
    const first = fakeSocket();
    const second = fakeSocket();
    p.enter(first, 'host');
    p.enter(second, 'host');
    p.leave(first);
    vi.advanceTimersByTime(5000);
    expect(onHostGone).not.toHaveBeenCalled();

    // The big screen reloads: its old socket closes and a new one enters within the grace time.
    p.leave(second);
    vi.advanceTimersByTime(900);
    p.enter(fakeSocket(), 'host');
    vi.advanceTimersByTime(5000);
    expect(onHostGone).not.toHaveBeenCalled();
  });

  it('knows each socket’s role, and only players leaving doesn’t start the timer', () => {
    const { party: p, onHostGone } = party();
    const screen = fakeSocket();
    const phone = fakeSocket();
    p.enter(screen, 'host');
    p.enter(phone, 'player');
    expect(p.roleOf(screen)).toBe('host');
    expect(p.roleOf(phone)).toBe('player');
    expect(p.roleOf(fakeSocket())).toBeUndefined();
    expect(p.sockets).toEqual([screen, phone]);

    p.leave(phone);
    vi.advanceTimersByTime(5000);
    expect(onHostGone).not.toHaveBeenCalled();
  });

  it('stops its game and timer, and forgets its connections, when stopped', () => {
    const { party: p, game, onHostGone } = party();
    p.enter(fakeSocket(), 'player');
    p.stop();
    vi.advanceTimersByTime(5000);
    expect(game.stop).toHaveBeenCalledOnce();
    expect(onHostGone).not.toHaveBeenCalled();
    expect(p.connectionCount).toBe(0);
  });
});

describe('newPartyCode', () => {
  it('makes codes from the code letters', () => {
    const code = newPartyCode(new Set());
    expect(code).toHaveLength(PARTY_CODE_LENGTH);
    for (const letter of code) expect(PARTY_CODE_LETTERS).toContain(letter);
  });

  it('skips codes that are taken', () => {
    const values = [0, 0, 0, 0, 0.99, 0, 0, 0];
    const code = newPartyCode(new Set(['BBBB']), () => values.shift()!);
    expect(code).toBe('ZBBB');
  });
});
