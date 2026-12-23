import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { WebSocket } from 'ws';
import type { PartyClient, PartyGame } from './party';
import type { PartyGameHooks } from './partyGames';
import { CLOSE_SERVER_FULL, WS_PATH } from './protocol';
import type { ClientMessage, ServerMessage } from './protocol';
import { attachGameServer } from './server';
import type { GameServer } from './server';
import { createServer } from 'node:http';
import type { Server } from 'node:http';
import type { AddressInfo } from 'node:net';

const sleep = (ms: number) => new Promise(resolve => setTimeout(resolve, ms));

/** A party game that echoes every message back, and counts a player for each `join`. */
class EchoGame implements PartyGame {
  playerCount = 0;
  stopped = false;
  readonly connected: PartyClient[] = [];

  constructor(readonly hooks: PartyGameHooks) {}

  connect(client: PartyClient): void {
    this.connected.push(client);
  }

  disconnect(client: PartyClient): void {
    this.connected.splice(this.connected.indexOf(client), 1);
  }

  handle(client: PartyClient, data: Record<string, unknown>): void {
    if (data.t === 'join') {
      this.playerCount += 1;
      this.hooks.onPlayersChanged();
    }
    client.send({ echo: data, role: client.role });
  }

  stop(): void {
    this.stopped = true;
  }
}

describe('attachGameServer', () => {
  let http: Server;
  let game: GameServer;
  let url: string;
  const sockets: WebSocket[] = [];
  const echoGames: EchoGame[] = [];

  beforeEach(async () => {
    http = createServer();
    game = attachGameServer(http, {
      heartbeatMs: 30,
      maxConnections: 8,
      maxGames: 2,
      partyHostGraceMs: 100,
      createPartyGame: (_kind, hooks) => {
        const echo = new EchoGame(hooks);
        echoGames.push(echo);
        return echo;
      },
    });
    await new Promise<void>(resolve => http.listen(0, resolve));
    url = `ws://localhost:${(http.address() as AddressInfo).port}${WS_PATH}`;
  });

  afterEach(async () => {
    for (const socket of sockets.splice(0)) socket.terminate();
    echoGames.length = 0;
    await game.close();
    await new Promise(resolve => http.close(resolve));
  });

  function open(options: { autoPong?: boolean } = {}) {
    const socket = new WebSocket(url, options);
    sockets.push(socket);
    const inbox: ServerMessage[] = [];
    socket.on('message', (data: Buffer) =>
      inbox.push(JSON.parse(data.toString()) as ServerMessage)
    );
    // A matching `type` would otherwise pin the argument to one ClientMessage variant, so a
    // malformed payload such as `{ type: 'party', data: [1, 2] }` could not be sent.
    function send(message: ClientMessage): void;
    function send(message: Record<string, unknown>): void;
    function send(message: ClientMessage | Record<string, unknown>): void {
      const payload = JSON.stringify(message);
      if (socket.readyState === WebSocket.OPEN) socket.send(payload);
      else socket.once('open', () => socket.send(payload));
    }
    return {
      socket,
      send,
      async next<T extends ServerMessage['type']>(
        type: T,
        where: (message: Extract<ServerMessage, { type: T }>) => boolean = () => true
      ): Promise<Extract<ServerMessage, { type: T }>> {
        return vi.waitFor(() => {
          const index = inbox.findIndex(
            m => m.type === type && where(m as Extract<ServerMessage, { type: T }>)
          );
          if (index === -1) throw new Error(`no ${type} message yet`);
          return inbox.splice(0, index + 1).at(-1) as Extract<ServerMessage, { type: T }>;
        });
      },
    };
  }

  async function hostParty(gameName = 'Word nerds') {
    const screen = open();
    screen.send({ type: 'host-party', kind: 'wobble', gameName });
    const entered = await screen.next('party-entered');
    return { screen, code: entered.party.code, entered };
  }

  it('starts a party with the host as its big screen and lists it in the lobby', async () => {
    const lobby = open();
    await lobby.next('games');
    const { entered, code } = await hostParty();

    expect(entered).toEqual({
      type: 'party-entered',
      role: 'host',
      party: { code, kind: 'wobble', name: 'Word nerds', players: 0, maxPlayers: 24 },
      hostToken: expect.stringMatching(/^[\w-]{24}$/),
    });
    expect(code).toMatch(/^[A-Z]{4}$/);
    expect(game.parties.get(code)?.name).toBe('Word nerds');
    const { parties } = await lobby.next('games', m => m.parties.length === 1);
    expect(parties[0]).toMatchObject({ code, kind: 'wobble' });
  });

  it('names parties that are not given a name', async () => {
    const { entered, code } = await hostParty('  ');
    expect(entered.party.name).toBe(`Wobble ${code}`);
  });

  it('tells the game its party code', async () => {
    const { code } = await hostParty();
    expect(echoGames[0].hooks.code).toBe(code);
  });

  it('routes messages between the party game and each client, wrapped', async () => {
    const { screen, code } = await hostParty();
    const phone = open();
    phone.send({ type: 'enter-party', code: code.toLowerCase(), role: 'player' });
    expect(await phone.next('party-entered')).toMatchObject({ role: 'player' });

    phone.send({ type: 'party', data: { t: 'hello', n: 1 } });
    expect(await phone.next('party')).toEqual({
      type: 'party',
      data: { echo: { t: 'hello', n: 1 }, role: 'player' },
    });
    screen.send({ type: 'party', data: { t: 'start' } });
    expect((await screen.next('party')).data).toEqual({ echo: { t: 'start' }, role: 'host' });

    // Entering twice is a no-op.
    phone.send({ type: 'enter-party', code, role: 'player' });
    phone.send({ type: 'party', data: { t: 'ping' } });
    expect((await phone.next('party')).data).toEqual({ echo: { t: 'ping' }, role: 'player' });
    expect(echoGames[0].connected).toHaveLength(2);
  });

  it('updates the lobby when a party’s players change', async () => {
    const lobby = open();
    await lobby.next('games');
    const { code } = await hostParty();
    const phone = open();
    phone.send({ type: 'enter-party', code, role: 'player' });
    phone.send({ type: 'party', data: { t: 'join' } });

    const { parties } = await lobby.next('games', m => m.parties[0]?.players === 1);
    expect(parties[0].code).toBe(code);
  });

  it('reports a code with no party', async () => {
    const phone = open();
    phone.send({ type: 'enter-party', code: 'ZZZZ', role: 'player' });
    expect(await phone.next('error')).toMatchObject({ code: 'party_not_found' });
  });

  it('limits how many games can run at once', async () => {
    await hostParty();
    await hostParty();

    const third = open();
    third.send({ type: 'host-party', kind: 'wobble', gameName: '' });
    expect(await third.next('error')).toMatchObject({ code: 'too_many_games' });
    expect(game.parties.size).toBe(2);
  });

  it('keeps a party through big screen reloads and ends it once no big screen is back', async () => {
    const lobby = open();
    await lobby.next('games');
    const { screen, code, entered } = await hostParty();
    const phone = open();
    phone.send({ type: 'enter-party', code, role: 'player' });
    await phone.next('party-entered');
    screen.socket.close();
    await vi.waitFor(() => expect(echoGames[0].connected).toHaveLength(1));

    // The big screen reloads within the grace time and gets its party back with its token.
    const again = open();
    again.send({ type: 'enter-party', code, role: 'host', hostToken: entered.hostToken });
    expect(await again.next('party-entered')).toMatchObject({ role: 'host', party: { code } });
    await sleep(150);
    expect(game.parties.has(code)).toBe(true);

    // The big screen leaves for good. The phone is still connected, but the party ends, and the
    // phone is told so and is back in the lobby.
    again.send({ type: 'leave' });
    await again.next('games');
    expect(await phone.next('error')).toEqual({
      type: 'error',
      code: 'party_not_found',
      message: 'This game has ended.',
    });
    expect(game.parties.has(code)).toBe(false);
    expect(echoGames[0].stopped).toBe(true);
    await lobby.next('games', m => m.parties.length === 0);
    await phone.next('games', m => m.parties.length === 0);
    phone.send({ type: 'party', data: { t: 'ping' } });
    phone.send({ type: 'enter-party', code, role: 'player' });
    expect(await phone.next('error')).toMatchObject({ code: 'party_not_found' });
  });

  it('only lets a socket with the host token in as a big screen', async () => {
    const { code, entered } = await hostParty();
    expect(entered.hostToken).toMatch(/^[\w-]{24}$/);

    const stranger = open();
    stranger.send({ type: 'enter-party', code, role: 'host' });
    expect(await stranger.next('error')).toMatchObject({ code: 'party_not_host' });
    stranger.send({ type: 'enter-party', code, role: 'host', hostToken: 'guess' });
    expect(await stranger.next('error')).toMatchObject({ code: 'party_not_host' });
    expect(echoGames[0].connected).toHaveLength(1);

    // It can still join as a player, and isn't sent the token.
    stranger.send({ type: 'enter-party', code, role: 'player', hostToken: entered.hostToken });
    const asPlayer = await stranger.next('party-entered');
    expect(asPlayer.role).toBe('player');
    expect(asPlayer).not.toHaveProperty('hostToken');

    // A second big screen with the token gets in, and doesn't end the party when the first leaves.
    const second = open();
    second.send({ type: 'enter-party', code, role: 'host', hostToken: entered.hostToken });
    expect(await second.next('party-entered')).toMatchObject({ role: 'host' });
  });

  it('ends the party for everyone when its big screen ends it, and only then', async () => {
    const lobby = open();
    await lobby.next('games');
    const { screen, code } = await hostParty();
    const phone = open();
    phone.send({ type: 'enter-party', code, role: 'player' });
    await phone.next('party-entered');

    // Phones, and sockets not in the party, can't end it.
    phone.send({ type: 'end-party' });
    lobby.send({ type: 'end-party' });
    phone.send({ type: 'party', data: { t: 'ping' } });
    expect((await phone.next('party')).data).toEqual({ echo: { t: 'ping' }, role: 'player' });
    expect(game.parties.has(code)).toBe(true);

    screen.send({ type: 'end-party' });
    expect(await screen.next('error')).toMatchObject({ code: 'party_not_found' });
    expect(await phone.next('error')).toMatchObject({ code: 'party_not_found' });
    expect(game.parties.has(code)).toBe(false);
    expect(echoGames[0].stopped).toBe(true);
    await lobby.next('games', m => m.parties.length === 0);

    // Both sockets are back in the lobby and can start or join something else.
    screen.send({ type: 'host-party', kind: 'wobble', gameName: '' });
    expect(await screen.next('party-entered')).toMatchObject({ role: 'host' });
  });

  it('ignores malformed party messages', async () => {
    const { screen } = await hostParty();
    screen.send({ type: 'party', data: [1, 2] });
    screen.send({ type: 'party', data: 'hi' });
    screen.send({ type: 'enter-party', code: 'TOOLONG', role: 'host' });
    screen.send({ type: 'host-party', kind: 'chess', gameName: '' });
    screen.send({ type: 'party', data: { t: 'ok' } });
    expect((await screen.next('party')).data).toEqual({ echo: { t: 'ok' }, role: 'host' });
  });

  it('moves a socket that enters another party', async () => {
    const first = await hostParty();
    const second = await hostParty();
    const phone = open();
    phone.send({ type: 'enter-party', code: first.code, role: 'player' });
    await phone.next('party-entered');
    phone.send({ type: 'enter-party', code: second.code, role: 'player' });
    await phone.next('party-entered');

    expect(echoGames[0].connected).toHaveLength(1);
    expect(echoGames[1].connected).toHaveLength(2);
  });

  it('starts with no games and sends the list to new connections', async () => {
    expect(await open().next('games')).toEqual({ type: 'games', parties: [] });
  });

  it('rejects connections beyond the server limit', async () => {
    await Promise.all(Array.from({ length: 8 }, () => open().next('games')));

    const extra = open();
    const code = await new Promise<number>(resolve => extra.socket.on('close', resolve));

    expect(code).toBe(CLOSE_SERVER_FULL);
  });

  it('drops connections that stop answering pings', async () => {
    const healthy = open();
    await healthy.next('games');
    const stale = open({ autoPong: false });

    expect(await new Promise<number>(resolve => stale.socket.on('close', resolve))).toBe(1006);
    expect(healthy.socket.readyState).toBe(WebSocket.OPEN);
  });
});
