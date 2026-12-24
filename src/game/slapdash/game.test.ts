import { afterEach, describe, expect, it } from 'vitest';
import type { PartyClient } from '../party';
import type { PartyRole } from '../protocol';
import { SlapdashGame } from './game';
import type { Cell, ModeId } from './messages';
import { LOOKS } from './shared';

/** Drives time by hand: scheduled steps run only as the test moves the clock past them. */
class TestGame extends SlapdashGame {
  clock = 1_000_000;
  private readonly pending = new Map<string, { at: number; fn: () => void }>();

  /** Moves the clock on, running everything that falls due in order. */
  advance(ms: number): void {
    const until = this.clock + ms;
    for (;;) {
      const next = [...this.pending].filter(([, p]) => p.at <= until);
      if (next.length === 0) break;
      const [key, step] = next.reduce((a, b) => (b[1].at < a[1].at ? b : a));
      this.pending.delete(key);
      this.clock = Math.max(this.clock, step.at);
      step.fn();
    }
    this.clock = until;
  }

  get idle(): boolean {
    return this.pending.size === 0;
  }

  protected override schedule(key: string, ms: number, fn: () => void): void {
    this.pending.set(key, { at: this.clock + Math.max(0, ms), fn });
  }

  protected override cancel(key: string): void {
    this.pending.delete(key);
  }

  protected override cancelAll(): void {
    this.pending.clear();
  }

  protected override now(): number {
    return this.clock;
  }
}

// eslint-disable-next-line @typescript-eslint/no-explicit-any -- tests reach into messages freely
type Sent = Record<string, any>;

interface FakeClient extends PartyClient {
  sent: Sent[];
  last(type: string): Sent | undefined;
}

function fakeClient(role: PartyRole): FakeClient {
  const sent: Sent[] = [];
  return {
    role,
    sent,
    send: data => sent.push(structuredClone(data)),
    last: type => sent.findLast(message => message.t === type),
  };
}

const games: SlapdashGame[] = [];
afterEach(() => {
  for (const game of games.splice(0)) game.stop();
});

function setup(count: number, mode: ModeId = 'rush') {
  const game = new TestGame();
  games.push(game);
  const host = fakeClient('host');
  game.connect(host);
  game.handle(host, { t: 'hello' });
  const phones = Array.from({ length: count }, (_, index) => {
    const phone = fakeClient('player');
    game.connect(phone);
    game.handle(phone, { t: 'join', name: `P${index}` });
    return phone;
  });
  game.handle(host, { t: 'settings', settings: { mode, rushSeconds: 30 } });

  const idOf = (phone: FakeClient): string => phone.last('state')!.you;
  const phoneOf = (id: string): FakeClient => phones.find(phone => idOf(phone) === id)!;
  const hold = (phone: FakeClient, on = true) => game.handle(phone, { t: 'hold', on });
  const start = () => {
    game.handle(host, { t: 'start' });
    for (const phone of phones) hold(phone);
    game.advance(700 + 3000);
  };
  const view = () => host.last('state')!;
  /** Every pad with an icon on it, as the phones were told. */
  const lit = () =>
    game.board.slots().flatMap(slot => {
      const cell = game.board.at(slot);
      return cell?.kind === 'icon' ? [{ ...slot, cell }] : [];
    });
  const tap = (at: { phone: string; half: number; cell?: Cell | null }, ms = 0) =>
    game.handle(phoneOf(at.phone), { t: 'tap', half: at.half, n: at.cell?.n ?? 0, ms });
  const player = (index: number) => game.players.get(idOf(phones[index]))!;
  return { game, host, phones, idOf, hold, start, view, lit, tap, player };
}

describe('looks', () => {
  it('gives all 24 players a different one', () => {
    const { game } = setup(24);
    expect(new Set([...game.players.values()].map(player => player.look)).size).toBe(24);
    expect(new Set(LOOKS.map(look => look.icon)).size).toBe(24);
  });

  it('gives a returning phone its old look back if it is free', () => {
    const { game } = setup(1);
    const phone = fakeClient('player');
    game.connect(phone);
    game.handle(phone, { t: 'hello', pid: 'abcdef12', name: 'Cy', look: 9 });
    expect(phone.last('you')).toMatchObject({ pid: 'abcdef12', look: 9 });
  });
});

describe('holding to start', () => {
  it('waits until every phone is held at once', () => {
    const { game, host, phones, hold } = setup(3);
    game.handle(host, { t: 'start' });
    expect(game.phase).toBe('ready');
    hold(phones[0]);
    hold(phones[1]);
    game.advance(60_000);
    expect(game.phase).toBe('ready');
    hold(phones[0], false);
    hold(phones[2]);
    game.advance(60_000);
    expect(game.phase).toBe('ready');
    hold(phones[0]);
    game.advance(700);
    expect(game.phase).toBe('countdown');
    game.advance(3000);
    expect(game.phase).toBe('play');
  });

  it('is called off when someone lets go straight away', () => {
    const { game, host, phones, hold } = setup(2);
    game.handle(host, { t: 'start' });
    phones.forEach(phone => hold(phone));
    game.advance(300);
    hold(phones[1], false);
    game.advance(5000);
    expect(game.phase).toBe('ready');
  });

  it('waits for a phone that joins late, and not for one that leaves', () => {
    const { game, host, phones, hold } = setup(2);
    game.handle(host, { t: 'start' });
    hold(phones[0]);
    const late = fakeClient('player');
    game.connect(late);
    game.handle(late, { t: 'join', name: 'Late' });
    hold(phones[1]);
    game.advance(5000);
    expect(game.phase).toBe('ready');
    game.disconnect(late);
    game.advance(700);
    expect(game.phase).toBe('countdown');
  });

  it('counts a phone that locks as let go', () => {
    const { game, host, phones, hold } = setup(2);
    game.handle(host, { t: 'start' });
    phones.forEach(phone => hold(phone));
    game.handle(phones[0], { t: 'awake', on: false });
    game.advance(5000);
    expect(game.phase).toBe('ready');
  });

  it('only lets the big screen or the first player start', () => {
    const { game, phones } = setup(2);
    game.handle(phones[1], { t: 'start' });
    expect(game.phase).toBe('lobby');
    game.handle(phones[0], { t: 'start' });
    expect(game.phase).toBe('ready');
  });

  it('needs two players for last one standing', () => {
    const { game, host } = setup(1, 'last');
    game.handle(host, { t: 'start' });
    expect(game.phase).toBe('lobby');
  });
});

describe('untrusted messages', () => {
  it('ignores nonsense', () => {
    const { game, host, phones, start } = setup(2);
    game.handle(host, { t: 'settings', settings: { mode: 'chess', rushSeconds: 9999 } });
    expect(game.settings).toEqual({ mode: 'rush', rushSeconds: 30 });
    start();
    for (const half of [2, -1, '0', null, undefined, Number.NaN]) {
      game.handle(phones[0], { t: 'tap', half, n: 0, ms: 0 });
    }
    game.handle(phones[0], { t: 'constructor' });
    game.handle(phones[0], { t: 'kick', pid: [...game.players.keys()][1] });
    game.handle(phones[0], { t: 'lobby' });
    expect(game.phase).toBe('play');
    expect(game.players.size).toBe(2);
  });
});

describe('rush', () => {
  it('shows every icon once, with the other pads dark', () => {
    const { game, start, lit } = setup(5);
    start();
    game.advance(1000);
    expect(new Set(lit().map(at => at.cell.look)).size).toBe(5);
    expect(lit()).toHaveLength(5);
    expect(game.board.free()).toHaveLength(5);
  });

  it('scores for the icon’s owner, whoever’s phone it is on, and moves it elsewhere', () => {
    const { game, start, lit, tap } = setup(3);
    start();
    game.advance(1000);
    const at = lit()[0];
    const owner = [...game.players.values()].find(player => player.look === at.cell.look)!;
    tap(at);
    expect(owner.score).toBe(1);
    expect(lit()).toHaveLength(2);
    // The same tap again is stale: the icon has gone.
    tap(at);
    expect(owner.score).toBe(1);
    game.advance(600);
    const back = lit().find(other => other.cell.look === owner.look)!;
    expect(back.phone).not.toBe(at.phone);
  });

  it('brings icons back in the order they were tapped', () => {
    const { game, start, lit, tap } = setup(4);
    start();
    game.advance(1000);
    const [first, second] = lit();
    tap(first);
    game.advance(100);
    tap(second);
    game.advance(460);
    const looks = lit().map(at => at.cell.look);
    expect(looks).toContain(first.cell.look);
    expect(looks).not.toContain(second.cell.look);
    game.advance(100);
    expect(lit()).toHaveLength(4);
  });

  it('plays on one phone, from half to half', () => {
    const { game, start, lit, tap, player } = setup(1);
    start();
    for (let index = 0; index < 5; index += 1) {
      game.advance(1000);
      const [at] = lit();
      tap(at);
      game.advance(1000);
      expect(lit()[0].half).not.toBe(at.half);
    }
    game.advance(30_000);
    expect(game.results).toMatchObject({ solo: true });
    expect(player(0).score).toBe(5);
    expect(player(0).wins).toBe(0);
  });

  it('moves icons off a phone that leaves, and uses it again when it is back', () => {
    const { game, phones, start, lit, idOf } = setup(3);
    start();
    game.advance(1000);
    game.handle(phones[1], { t: 'awake', on: false });
    game.advance(10);
    expect(lit()).toHaveLength(3);
    expect(lit().every(at => at.phone !== idOf(phones[1]))).toBe(true);
    game.handle(phones[1], { t: 'awake', on: true });
    expect(game.board.phones).toHaveLength(3);
  });

  it('copes when more icons than pads are left', () => {
    const { game, phones, start, lit, tap } = setup(4);
    start();
    game.advance(1000);
    for (const phone of phones.slice(1)) game.handle(phone, { t: 'awake', on: false });
    game.advance(1000);
    expect(lit()).toHaveLength(2);
    for (let index = 0; index < 10; index += 1) {
      tap(lit()[0]);
      game.advance(700);
      expect(lit()).toHaveLength(2);
    }
  });

  it('takes a removed player’s icon away', () => {
    const { game, host, start, lit } = setup(3);
    start();
    game.advance(1000);
    game.handle(host, { t: 'kick', pid: [...game.players.keys()][1] });
    game.advance(1000);
    expect(lit()).toHaveLength(2);
  });

  it('ends on time, and players who tie share the win', () => {
    const { game, start, lit, tap, player } = setup(3);
    start();
    game.advance(1000);
    for (const index of [0, 1]) tap(lit().find(at => at.cell.look === player(index).look)!);
    game.advance(30_000);
    expect(game.phase).toBe('results');
    expect(game.results!.winners).toHaveLength(2);
    expect(game.results!.standings.map(s => s.place)).toEqual([1, 1, 3]);
    expect(game.idle).toBe(true);
  });
});

describe('echo', () => {
  /** Watches a go until it's time to repeat it, and returns the pads that lit up. */
  function watch(t: ReturnType<typeof setup>) {
    const run: { phone: string; half: number }[] = [];
    let seen = 0;
    for (let guard = 0; guard < 5000 && t.view().match?.stage !== 'repeat'; guard += 1) {
      t.game.advance(20);
      if (t.view().match?.stage !== 'show') continue;
      const [at] = t.lit();
      if (at && at.cell.n !== seen) {
        seen = at.cell.n;
        run.push(at);
      }
    }
    return run;
  }

  it('shows each player a run on whole phones, and lets them repeat it', () => {
    const t = setup(3, 'echo');
    t.start();
    expect(t.phones[0].last('pad')).toMatchObject({ whole: true });
    const run = watch(t);
    expect(run).toHaveLength(3);
    const { turn } = t.view().match;
    for (const at of run) t.tap({ ...at, cell: null });
    expect(t.view().match.stage).toBe('pass');
    expect(t.game.players.get(turn)!.score).toBe(3);
    t.game.advance(1000);
    expect(t.view().match.turn).not.toBe(turn);
  });

  it('puts a player out on a wrong phone, and gives the round to who is left', () => {
    const t = setup(2, 'echo');
    t.start();
    const [first] = watch(t);
    const wrong = t.game.board.slots().find(slot => slot.phone !== first.phone)!;
    t.tap(wrong);
    expect(t.view().match.stage).toBe('miss');
    t.game.advance(2000);
    const run = watch(t);
    const { turn } = t.view().match;
    for (const at of run) t.tap({ ...at, cell: null });
    t.game.advance(1000);
    expect(t.game.results).toMatchObject({ winners: [turn] });
  });

  it('is shared when everyone left misses in the same round', () => {
    const t = setup(2, 'echo');
    t.start();
    // Nobody taps anything: too slow is a miss.
    t.game.advance(60_000);
    expect(t.game.phase).toBe('results');
    expect(t.game.results!.winners).toHaveLength(2);
  });

  it('gets a hop longer each round, and plays solo on two halves', () => {
    const t = setup(1, 'echo');
    t.start();
    expect(t.phones[0].last('pad')).toMatchObject({ whole: false });
    for (const length of [3, 4, 5]) {
      const run = watch(t);
      expect(run).toHaveLength(length);
      for (const at of run) t.tap({ ...at, cell: null });
      t.game.advance(1000);
    }
    t.game.advance(60_000);
    expect(t.game.results!.standings[0].score).toBe(5);
  });

  it('starts a go again when a phone drops out of it', () => {
    const t = setup(3, 'echo');
    t.start();
    watch(t);
    const { turn } = t.view().match;
    t.game.disconnect(t.phones[2]);
    expect(t.view().match).toMatchObject({ stage: 'intro', turn });
    expect(watch(t)).toHaveLength(3);
  });

  it('pauses with no phones left, and carries on when one is back', () => {
    const t = setup(2, 'echo');
    t.start();
    for (const phone of t.phones) t.game.handle(phone, { t: 'awake', on: false });
    expect(t.view().match.stage).toBe('paused');
    t.game.advance(60_000);
    expect(t.view().match.stage).toBe('paused');
    t.game.handle(t.phones[0], { t: 'awake', on: true });
    expect(t.view().match.stage).toBe('intro');
  });

  it('moves on when the player whose go it is is removed', () => {
    const t = setup(3, 'echo');
    t.start();
    const { turn } = t.view().match;
    t.game.handle(t.host, { t: 'kick', pid: turn });
    expect(t.view().match.turn).not.toBe(turn);
    expect(t.game.phase).toBe('play');
  });
});

describe('last one standing', () => {
  function untilFlash(t: ReturnType<typeof setup>) {
    for (let guard = 0; guard < 2000 && t.view().match?.stage !== 'flash'; guard += 1) {
      t.game.advance(10);
    }
    expect(t.view().match.stage).toBe('flash');
  }

  it('flashes everyone still in, and the slowest is out until one is left', () => {
    const t = setup(4, 'last');
    t.start();
    for (let left = 4; left > 1; left -= 1) {
      untilFlash(t);
      expect(t.lit()).toHaveLength(left);
      const order = t.lit();
      const slowest = [...t.game.players.values()].find(p => p.look === order.at(-1)!.cell.look)!;
      for (const at of order) {
        t.game.advance(400);
        t.tap(at, t.game.clock);
      }
      expect(t.view().match).toMatchObject({ stage: 'out', justOut: [slowest.id] });
      t.game.advance(2600);
    }
    expect(t.game.phase).toBe('results');
    expect(t.game.results!.winners).toHaveLength(1);
    expect(t.game.results!.standings.map(s => s.place)).toEqual([1, 2, 3, 4]);
  });

  it('never shows a trick that looks like someone still in', () => {
    const t = setup(3, 'last');
    t.start();
    const alive = new Set([...t.game.players.values()].map(player => player.look));
    let tricks = 0;
    for (let step = 0; step < 20_000; step += 1) {
      t.game.advance(20);
      if (t.game.phase !== 'play') {
        t.start();
      }
      if (t.view().match?.stage !== 'wait') continue;
      for (const slot of t.game.board.slots()) {
        const cell = t.game.board.at(slot);
        if (!cell) continue;
        tricks += 1;
        expect(cell.kind).toBe('fake');
        if (cell.look !== null && alive.has(cell.look)) expect(cell.tint).not.toBe(cell.look);
      }
    }
    expect(tricks).toBeGreaterThan(0);
  });

  it('goes by the time on the phone, but only up to a point', () => {
    const t = setup(2, 'last');
    t.start();
    untilFlash(t);
    const [first, second] = t.lit();
    const owner = (at: typeof first) =>
      [...t.game.players.values()].find(player => player.look === at.cell.look)!;
    t.game.advance(1000);
    t.tap(first, 990);
    t.game.advance(100);
    // This one's phone was slow to light up and slow to say so.
    t.tap(second, 850);
    expect(owner(second).tapMs).toBe(850);
    expect(t.view().match.justOut).toEqual([owner(first).id]);
  });

  it('does not believe an impossible time', () => {
    const t = setup(3, 'last');
    t.start();
    untilFlash(t);
    t.game.advance(2000);
    const [at] = t.lit();
    t.tap(at, 1);
    const { tapMs } = [...t.game.players.values()].find(p => p.look === at.cell.look)!;
    expect(tapMs).toBeGreaterThanOrEqual(1700);
  });

  it('puts out everyone who does not tap in time', () => {
    const t = setup(4, 'last');
    t.start();
    untilFlash(t);
    const [at] = t.lit();
    t.tap(at);
    t.game.advance(7000);
    expect(t.view().match.justOut).toHaveLength(3);
    t.game.advance(3000);
    expect(t.game.results!.standings.map(s => s.place)).toEqual([1, 2, 2, 2]);
  });

  it('gives up with no winner when nobody is tapping', () => {
    const t = setup(3, 'last');
    t.start();
    t.game.advance(60_000);
    expect(t.game.phase).toBe('results');
    expect(t.game.results!.winners).toEqual([]);
  });

  it('plays the round again when a phone drops out with an icon on it', () => {
    const t = setup(3, 'last');
    t.start();
    untilFlash(t);
    const at = t.lit()[0];
    t.game.handle(t.phones.find(phone => t.idOf(phone) === at.phone)!, { t: 'awake', on: false });
    expect(t.view().match).toMatchObject({ stage: 'wait', round: 1 });
    untilFlash(t);
    expect(t.lit()).toHaveLength(3);
  });

  it('pauses while there are more players in than pads', () => {
    const t = setup(4, 'last');
    t.start();
    for (const phone of t.phones.slice(1)) t.game.handle(phone, { t: 'awake', on: false });
    expect(t.view().match.stage).toBe('paused');
    t.game.handle(t.phones[1], { t: 'awake', on: true });
    expect(t.view().match.stage).toBe('wait');
  });
});

describe('coming back mid-match', () => {
  it('is the same player, and is sent what its phone shows', () => {
    const { game, phones, start, idOf } = setup(2);
    start();
    game.advance(1000);
    const id = idOf(phones[0]);
    const { pid } = phones[0].last('you')!;
    game.disconnect(phones[0]);
    const again = fakeClient('player');
    game.connect(again);
    game.handle(again, { t: 'hello', pid });
    expect(again.last('state')!.you).toBe(id);
    expect(again.last('pad')).toBeDefined();
    expect(game.players.size).toBe(2);
  });

  it('has new players wait for the next match', () => {
    const { game, start, view } = setup(2);
    start();
    const late = fakeClient('player');
    game.connect(late);
    game.handle(late, { t: 'join', name: 'Late' });
    expect(view().players[2]).toMatchObject({ inMatch: false });
    expect(late.last('pad')).toBeUndefined();
  });
});
