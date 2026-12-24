import { describe, expect, it, vi } from 'vitest';
import { GameHub } from './hub';
import type { Connection, PartyClient, PartyGame } from './party';
import type { ClientMessage, ServerMessage } from './protocol';

class EchoGame implements PartyGame {
  playerCount = 0;
  stop = vi.fn();
  connect(): void {}
  disconnect(): void {}
  handle(client: PartyClient, data: Record<string, unknown>): void {
    client.send({ echo: data });
  }
}

function page() {
  const received: ServerMessage[] = [];
  const connection: Connection & { isOpen: boolean } = {
    isOpen: true,
    send: text => received.push(JSON.parse(text) as ServerMessage),
  };
  return { connection, received, last: () => received.at(-1) };
}

const send = (link: { message(text: string): void }, message: ClientMessage) =>
  link.message(JSON.stringify(message));

function hub(options: Partial<ConstructorParameters<typeof GameHub>[0]> = {}) {
  return new GameHub({ createPartyGame: () => new EchoGame(), ...options });
}

describe('GameHub', () => {
  it('sends the game list on connect, and lets a hosting page start a party with a given code', () => {
    const games = hub({ maxGames: 1, newCode: () => 'BCDF' });
    const screen = page();
    const link = games.connect(screen.connection, { canHost: true })!;
    expect(screen.received[0]).toEqual({ type: 'games', parties: [] });

    send(link, { type: 'host-party', kind: 'gauntlet', gameName: '' });
    expect(screen.last()).toMatchObject({
      type: 'party-entered',
      role: 'host',
      party: { code: 'BCDF', kind: 'gauntlet' },
    });
    expect([...games.parties.keys()]).toEqual(['BCDF']);
  });

  it('never lets a page without canHost start a party', () => {
    const games = hub();
    const phone = page();
    const link = games.connect(phone.connection, { canHost: false })!;
    send(link, { type: 'host-party', kind: 'wobble', gameName: 'Mine' });
    expect(games.parties.size).toBe(0);
    expect(phone.received).toHaveLength(1);
  });

  it('routes a phone into the party by code, and its messages to the game', () => {
    const games = hub({ newCode: () => 'BCDF' });
    const screen = page();
    send(games.connect(screen.connection, { canHost: true })!, {
      type: 'host-party',
      kind: 'wobble',
      gameName: '',
    });
    const phone = page();
    const link = games.connect(phone.connection, { canHost: false })!;
    send(link, { type: 'enter-party', code: 'bcdf', role: 'player' });
    expect(phone.last()).toMatchObject({ type: 'party-entered', role: 'player' });

    send(link, { type: 'party', data: { t: 'hi' } });
    expect(phone.last()).toEqual({ type: 'party', data: { echo: { t: 'hi' } } });
  });

  it('tells phones which build the game is running, when it has one', () => {
    for (const build of ['2026-01-02-abc', undefined]) {
      const games = hub({ newCode: () => 'BCDF', build });
      send(games.connect(page().connection, { canHost: true })!, {
        type: 'host-party',
        kind: 'wobble',
        gameName: '',
      });
      const phone = page();
      const link = games.connect(phone.connection, { canHost: false })!;
      send(link, { type: 'enter-party', code: 'BCDF', role: 'player' });
      const entered = phone.last() as Extract<ServerMessage, { type: 'party-entered' }>;
      expect(entered.type).toBe('party-entered');
      expect(entered.build).toBe(build);
    }
  });

  it('drops oversized messages unread', () => {
    const games = hub();
    const screen = page();
    const link = games.connect(screen.connection, { canHost: true })!;
    link.message(
      JSON.stringify({ type: 'host-party', kind: 'wobble', gameName: 'x'.repeat(2000) })
    );
    expect(games.parties.size).toBe(0);
  });

  it('turns connections away when full, and makes room when one closes', () => {
    const games = hub({ maxConnections: 1 });
    const first = games.connect(page().connection, { canHost: true })!;
    expect(games.connect(page().connection, { canHost: true })).toBeUndefined();
    first.closed();
    first.closed();
    expect(games.connectionCount).toBe(0);
    expect(games.connect(page().connection, { canHost: true })).toBeDefined();
  });

  it('reports parties that end, and tells the phones still in them', () => {
    const games = hub({ newCode: () => 'BCDF' });
    const ended = vi.fn();
    games.onPartyEnded = ended;
    const screen = page();
    const host = games.connect(screen.connection, { canHost: true })!;
    send(host, { type: 'host-party', kind: 'wobble', gameName: '' });
    const phone = page();
    send(games.connect(phone.connection, { canHost: false })!, {
      type: 'enter-party',
      code: 'BCDF',
      role: 'player',
    });

    send(host, { type: 'end-party' });
    expect(ended).toHaveBeenCalledWith('BCDF');
    expect(phone.received).toContainEqual(
      expect.objectContaining({ type: 'error', code: 'party_not_found' })
    );
    expect(games.parties.size).toBe(0);
  });
});
