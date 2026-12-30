import { afterEach, describe, expect, it, vi } from 'vitest';
import { groupCount, isCaught, MugshotGame } from './game';
import type { Settings } from './game';
import { FEELINGS, MEMORY_MS, SKETCH_MS, VOTE_MS } from './shared';
import type { PartyClient } from '../party';
import { MAX_MESSAGE_LENGTH } from '../protocol';
import type { PartyRole } from '../protocol';

/** Drives time by hand: the clock moves and scheduled steps run only when the test says so. */
class TestGame extends MugshotGame {
  protected override readonly stateGapMs = 0;
  clock = 1_000_000;
  private pending?: { at: number; fn: () => void };

  /** Moves the clock on to the next scheduled step and runs it. */
  step(): void {
    const next = this.pending;
    this.pending = undefined;
    if (!next) return;
    this.clock = Math.max(this.clock, next.at);
    next.fn();
  }

  /** How long until the next scheduled step. */
  get wait(): number | undefined {
    return this.pending && this.pending.at - this.clock;
  }

  protected override schedule(ms: number, fn: () => void): void {
    this.pending = { at: this.clock + Math.max(0, ms), fn };
  }

  protected override cancelScheduled(): void {
    this.pending = undefined;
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

const games: MugshotGame[] = [];
afterEach(() => {
  for (const game of games.splice(0)) game.stop();
});

const NAMES = ['Ada', 'Bo', 'Cy', 'Di', 'Ed', 'Flo', 'Gus', 'Hal'];

function setup(count = 4, settings: Partial<Settings> = { rounds: 1 }) {
  const onPlayersChanged = vi.fn();
  const game = new TestGame({ onPlayersChanged });
  games.push(game);
  const say = (client: PartyClient, message: Record<string, unknown>) =>
    game.handle(client, message);
  const host = fakeClient('host');
  game.connect(host);
  say(host, { t: 'hello', role: 'host' });
  const join = (name: string) => {
    const phone = fakeClient('player');
    game.connect(phone);
    say(phone, { t: 'join', name, avatar: '🦊' });
    return phone;
  };
  const phones = Array.from({ length: count }, (_, i) => join(NAMES[i] ?? `P${i}`));
  say(host, { t: 'settings', settings });
  const idOf = (client: FakeClient) => client.last('state')!.you.id as string;
  const state = () => host.last('state')!;
  /** Starts a match and runs on to the phase named. */
  const runTo = (phase: string) => {
    if (game.phase === 'lobby') say(host, { t: 'start' });
    for (let i = 0; i < 100 && game.phase !== phase; i += 1) game.step();
    expect(game.phase).toBe(phase);
  };
  const current = () => game.match!.cases[game.match!.current];
  const artists = () => phones.filter(p => current().artists.some(a => a.pid === idOf(p)));
  const voters = () => phones.filter(p => !artists().includes(p));
  const vote = (phone: FakeClient, suspect: number) =>
    say(phone, { t: 'vote', case: current().id, suspect });
  const lock = (phone: FakeClient) => say(phone, { t: 'lock', case: current().id });
  return {
    game,
    host,
    phones,
    say,
    join,
    idOf,
    state,
    runTo,
    current,
    artists,
    voters,
    vote,
    lock,
    onPlayersChanged,
  };
}

describe('mugshot game', () => {
  it('needs two players, and only the host or the VIP can start', () => {
    const { game, host, phones, say, join, idOf } = setup(1);
    say(host, { t: 'start' });
    expect(game.phase).toBe('lobby');
    const bo = join('Bo');
    say(bo, { t: 'start' });
    expect(game.phase).toBe('lobby');
    expect(host.last('state')!.vip).toBe(idOf(phones[0]));
    say(phones[0], { t: 'start' });
    expect(game.phase).toBe('brief');
  });

  it('checks settings, which only the host can change', () => {
    const { game, host, phones, say } = setup(3, {});
    say(phones[0], { t: 'settings', settings: { rounds: 1 } });
    say(host, { t: 'settings', settings: { rounds: 99, level: 6 } });
    say(host, { t: 'settings', settings: { rounds: '2', level: -1 } });
    say(host, { t: 'settings', settings: null });
    expect(game.settings).toEqual({ rounds: 3, level: 0 });
    say(host, { t: 'settings', settings: { rounds: 2, level: 5 } });
    expect(game.settings).toEqual({ rounds: 2, level: 5 });
  });

  it('splits any number of players into groups that always leave someone to vote', () => {
    for (let n = 2; n <= 24; n += 1) {
      const groups = groupCount(n);
      expect(groups).toBeGreaterThanOrEqual(2);
      expect(groups).toBeLessThanOrEqual(6);
      expect(Math.ceil(n / groups)).toBeLessThanOrEqual(4);
    }
    const { game, phones, runTo, idOf } = setup(8);
    runTo('brief');
    const pids = game.match!.cases.flatMap(item => item.artists.map(a => a.pid));
    expect(pids.sort()).toEqual(phones.map(idOf).sort());
  });

  it('runs a whole match', () => {
    const { game, state, runTo } = setup(4, { rounds: 2 });
    const phases: string[] = [];
    runTo('brief');
    for (let i = 0; i < 100 && game.phase !== 'results'; i += 1) {
      const step = state().match.case?.reveal?.step;
      phases.push(step ? `${game.phase}:${step}` : game.phase);
      game.step();
    }
    const suspect = ['vote', 'reveal:votes', 'reveal:suspect', 'reveal:gallery'];
    const round = ['brief', 'memory', 'sketch', ...suspect, ...suspect];
    expect(phases).toEqual([...round, ...round]);
    expect(state().results.cases).toHaveLength(4);
    // Nobody voted, so everyone got away.
    expect(state().results.cases.every((c: Sent) => !c.caught)).toBe(true);
  });

  it('gives each phase its time', () => {
    const { game, runTo } = setup();
    runTo('memory');
    expect(game.wait).toBe(MEMORY_MS);
    runTo('sketch');
    expect(game.wait).toBeGreaterThanOrEqual(SKETCH_MS);
    runTo('vote');
    expect(game.wait).toBeGreaterThanOrEqual(VOTE_MS);
  });

  it("shows each artist their own suspect's memory, only while they remember", () => {
    const { game, host, phones, idOf, runTo } = setup();
    runTo('memory');
    for (const phone of phones) {
      const { memory } = phone.last('state')!.you;
      const item = game.match!.cases.find(c => c.artists.some(a => a.pid === idOf(phone)))!;
      const { skin, nose } = item.lineup.faces[item.lineup.answer];
      expect(memory.face).toMatchObject({ skin, nose });
    }
    expect(host.last('state')!.you).toBeUndefined();
    runTo('sketch');
    expect(phones[0].last('state')!.you.memory).toBeUndefined();
  });

  it('never says who did it before the reveal', () => {
    const { game, host, phones, runTo, voters, vote } = setup();
    runTo('vote');
    vote(voters()[0], 1);
    const clients = [host, ...phones];
    for (const client of clients) {
      const states = client.sent.filter(m => m.t === 'state');
      expect(states.every(s => !s.match?.case?.reveal)).toBe(true);
      expect(JSON.stringify(states)).not.toContain('"answer"');
      // Votes are only shown as someone having picked.
      expect(client.last('state')!.match.case.picked).toHaveLength(1);
    }
    game.step();
    expect(host.last('state')!.match.case.reveal.step).toBe('votes');
    expect(JSON.stringify(host.last('state'))).not.toContain('"answer"');
    game.step();
    expect(host.last('state')!.match.case.reveal.answer).toBeTypeOf('number');
  });

  it('takes a sketch as it is drawn, from its artist only, and shows it at the vote', () => {
    const { game, host, phones, say, idOf, runTo, current } = setup();
    runTo('sketch');
    const [ada, bo] = phones;
    const id = ada.last('state')!.you.sketch as string;
    const line = { t: 'line', id, n: 0, c: '#1b1d0e', w: 0, p: [1, 2] };
    say(bo, line);
    const own = () =>
      game.match!.cases.flatMap(c => c.artists).find(a => a.pid === idOf(ada))!.sketch;
    expect(own().steps).toHaveLength(0);
    say(ada, line);
    say(ada, { t: 'more', id, n: 0, p: [3, 4] });
    say(ada, { t: 'fill', id, n: 1, c: '#ff0000', x: 9, y: 9 });
    say(ada, { t: 'undo', id, n: 1 });
    expect(own().steps).toEqual([{ k: 'line', c: '#1b1d0e', w: 0, p: [1, 2, 3, 4] }]);
    // Nobody sees it until its case comes up.
    expect(host.last('sketch')).toBeUndefined();
    runTo('vote');
    say(ada, { t: 'undo', id, n: 0 });
    expect(own().steps).toHaveLength(1);
    while (!current().artists.some(a => a.pid === idOf(ada))) game.step();
    for (const client of [host, ...phones]) {
      expect(client.sent.some(m => m.t === 'sketch' && m.id === id && m.steps.length)).toBe(true);
    }
  });

  it('fits the busiest drawing message into the limit on messages from phones', () => {
    const { phones, runTo } = setup();
    runTo('sketch');
    const id = phones[0].last('state')!.you.sketch;
    const p = Array.from({ length: 180 }, () => 555);
    const data = { t: 'line', id, n: 399, c: '#1b1d0e', w: 1, p };
    expect(JSON.stringify({ type: 'party', data }).length).toBeLessThan(MAX_MESSAGE_LENGTH);
  });

  it('moves on once every artist here is done', () => {
    const { game, phones, say, runTo } = setup();
    runTo('sketch');
    const done = (phone: FakeClient, value = true) =>
      say(phone, { t: 'done', id: phone.last('state')!.you.sketch, done: value });
    phones.slice(1).forEach(phone => done(phone));
    expect(game.wait).toBeGreaterThan(5000);
    done(phones[0]);
    expect(game.wait).toBeLessThan(2000);
    // Changing your mind gives the time back.
    done(phones[0], false);
    expect(game.wait).toBeGreaterThan(5000);
    // So does someone who's gone not hold the rest up.
    game.disconnect(phones[0]);
    expect(game.wait).toBeLessThan(2000);
  });

  it('lets voters change their mind until they lock in, and artists not vote', () => {
    const { game, runTo, artists, voters, vote, lock, current } = setup();
    runTo('vote');
    vote(artists()[0], 0);
    expect(current().votes.size).toBe(0);
    const [first, second] = voters();
    lock(first);
    expect(current().locked.size).toBe(0);
    vote(first, 1);
    vote(first, 2);
    vote(first, 6);
    vote(first, 1.5);
    lock(first);
    vote(first, 3);
    expect([...current().votes.values()]).toEqual([2]);
    expect(game.wait).toBeGreaterThan(5000);
    vote(second, 4);
    lock(second);
    expect(game.wait).toBeLessThan(2000);
  });

  it('catches a suspect on more than half of the votes', () => {
    expect(isCaught(0, 0)).toBe(false);
    expect(isCaught(1, 2)).toBe(false);
    expect(isCaught(2, 3)).toBe(true);
    const { game, host, runTo, voters, vote, current } = setup();
    runTo('vote');
    const { answer } = current().lineup;
    voters().forEach(phone => vote(phone, answer));
    game.step();
    game.step();
    const { reveal } = host.last('state')!.match.case;
    expect(reveal).toMatchObject({ step: 'suspect', answer, caught: true });
    expect(host.last('state')!.match).toMatchObject({ caught: 1, closed: 1 });
    runTo('results');
    const { cases } = host.last('state')!.results;
    expect(cases[0]).toMatchObject({ caught: true, hit: 2, cast: 2 });
    expect(cases[1].caught).toBe(false);
  });

  it('leaves it to the one voter when two play', () => {
    const { game, host, runTo, voters, vote, lock, current } = setup(2);
    runTo('vote');
    expect(game.match!.cases).toHaveLength(2);
    const play = (right: boolean) => {
      const [voter, ...others] = voters();
      expect(others).toHaveLength(0);
      vote(voter, (current().lineup.answer + (right ? 0 : 1)) % 6);
      lock(voter);
      expect(game.wait).toBeLessThan(2000);
      game.step();
      game.step();
      return host.last('state')!.match.case.reveal.caught;
    };
    expect(play(true)).toBe(true);
    game.step();
    game.step();
    expect(game.phase).toBe('vote');
    expect(play(false)).toBe(false);
  });

  it('collects reactions from anyone and feelings from artists, then gives awards', () => {
    const { game, host, say, runTo, artists, voters, current } = setup();
    runTo('vote');
    const sketch = current().artists[0].sketchId;
    const [voter] = voters();
    const [artist] = artists();
    say(voter, { t: 'react', sketch, e: 0 });
    say(voter, { t: 'react', sketch, e: 0 });
    expect(current().artists[0].reactions).toEqual([1, 0, 0, 0]);
    game.clock += 1000;
    say(artist, { t: 'react', sketch, e: 0 });
    say(artist, { t: 'react', sketch, e: 9 });
    say(artist, { t: 'react', sketch: 'nope', e: 1 });
    expect(current().artists[0].reactions).toEqual([2, 0, 0, 0]);
    expect(host.last('react')).toMatchObject({ sketch, e: 0 });
    expect(voter.last('react')).toBeUndefined(); // only the big screen shows them
    say(voter, { t: 'feel', sketch, word: 1 });
    say(artist, { t: 'feel', sketch, word: FEELINGS.length });
    say(artist, { t: 'feel', sketch, word: 1 });
    say(artist, { t: 'feel', sketch, word: 3 });
    while (host.last('state')!.match.case.reveal?.step !== 'gallery') game.step();
    const { reveal } = host.last('state')!.match.case;
    expect(reveal.feelings).toEqual([{ pid: expect.any(String), sketch, word: 3 }]);
    expect(reveal.photos).toHaveLength(2);
    runTo('results');
    expect(host.last('state')!.results.awards).toEqual([
      { reaction: 0, count: 2, sketch, pid: expect.any(String) },
    ]);
    expect(host.last('sketch')!.id).toBe(sketch);
  });

  it('puts a phone that reloads back where it was, with its sketch', () => {
    const { game, phones, say, idOf, runTo } = setup();
    runTo('sketch');
    const [ada] = phones;
    const { sketch, id: before } = ada.last('state')!.you;
    say(ada, { t: 'line', id: sketch, n: 0, c: '#1b1d0e', w: 1, p: [5, 6] });
    const { pid } = ada.last('you')!;
    game.disconnect(ada);
    const again = fakeClient('player');
    game.connect(again);
    say(again, { t: 'hello', role: 'player', pid, name: 'Ada' });
    expect(idOf(again)).toBe(before);
    expect(again.last('state')!.you.sketch).toBe(sketch);
    expect(again.last('sketch')).toMatchObject({ id: sketch, steps: [{ p: [5, 6] }] });
  });

  it('lets someone who joins mid-round vote, and puts them in a group next round', () => {
    const { game, say, join, idOf, runTo, current } = setup(4, { rounds: 2 });
    runTo('vote');
    const late = join('Late');
    expect(late.last('state')!.you.group).toBeUndefined();
    expect(late.sent.some(m => m.t === 'sketch')).toBe(true);
    say(late, { t: 'vote', case: current().id, suspect: 0 });
    expect(current().votes.has(idOf(late))).toBe(true);
    while (game.match!.round === 1) game.step();
    expect(late.last('state')!.you.group).toBeTypeOf('number');
  });

  it('keeps a kicked player out until they join again', () => {
    const { game, host, phones, say, idOf } = setup(3);
    const hello = { t: 'hello', pid: phones[1].last('you')!.pid, name: 'Bo' };
    say(host, { t: 'kick', pid: idOf(phones[1]) });
    say(phones[1], hello);
    expect(game.players.size).toBe(2);
    say(phones[1], { t: 'join', name: 'Bo' });
    expect(game.players.size).toBe(3);
  });

  it('skips a case whose only artist is removed', () => {
    const { game, host, say, runTo, current } = setup(3);
    runTo('vote');
    const first = current();
    say(host, { t: 'kick', pid: first.artists[0].pid });
    expect(game.phase).toBe('vote');
    expect(current()).not.toBe(first);
  });

  it('ends the match when nearly everyone has gone', () => {
    const { game, phones, runTo } = setup(3, { rounds: 3 });
    runTo('vote');
    game.disconnect(phones[0]);
    game.disconnect(phones[1]);
    runTo('results');
    expect(game.match!.round).toBe(1);
  });

  it('lets only the host skip ahead or stop a match', () => {
    const { game, host, phones, say, runTo } = setup();
    runTo('sketch');
    say(phones[0], { t: 'skip' });
    say(phones[0], { t: 'lobby' });
    expect(game.phase).toBe('sketch');
    say(host, { t: 'skip' });
    expect(game.phase).toBe('vote');
    say(host, { t: 'lobby' });
    expect(game.phase).toBe('lobby');
    say(host, { t: 'skip' });
    expect(game.phase).toBe('lobby');
  });

  it('keeps rejoin keys private', () => {
    const { host, phones, runTo } = setup();
    runTo('results');
    const keys = phones.map(phone => phone.last('you')!.pid as string);
    for (const client of [host, ...phones]) {
      const others = JSON.stringify(client.sent.filter(m => m.t !== 'you'));
      for (const key of keys) expect(others).not.toContain(key);
    }
  });
});
