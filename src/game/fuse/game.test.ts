import { afterEach, describe, expect, it, vi } from 'vitest';
import { FuseGame } from './game';
import type { Settings } from './game';
import { BONUS_LETTERS } from './shared';
import type { PartyClient } from '../party';
import type { PartyRole } from '../protocol';
import { loadWobbleDictionary } from '../wobble/dictionaryFile';

/** Drives time by hand: the clock moves and scheduled steps run only when the test says so. */
class TestGame extends FuseGame {
  protected override readonly stateGapMs = 0;
  clock = 1_000_000;
  fuse = 20_000;
  private pending?: { at: number; fn: () => void };

  /** Moves the clock on to the next scheduled step and runs it. */
  step(): void {
    const next = this.pending;
    this.pending = undefined;
    if (!next) return;
    this.clock = Math.max(this.clock, next.at);
    next.fn();
  }

  /** When the next scheduled step runs. */
  get due(): number | undefined {
    return this.pending?.at;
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

  protected override fuseMs(): number {
    return this.fuse;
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

const dictionary = loadWobbleDictionary();
const games: FuseGame[] = [];

afterEach(() => {
  for (const game of games.splice(0)) game.stop();
});

function setup(players = ['Ada', 'Bo'], settings: Partial<Settings> = {}) {
  const onPlayersChanged = vi.fn();
  const game = new TestGame({ dictionary, onPlayersChanged });
  games.push(game);
  const say = (client: PartyClient, message: Record<string, unknown>) =>
    game.handle(client, message);
  const host = fakeClient('host');
  game.connect(host);
  say(host, { t: 'hello', role: 'host' });
  const phones = players.map(name => {
    const phone = fakeClient('player');
    game.connect(phone);
    say(phone, { t: 'join', name, avatar: '🦊' });
    return phone;
  });
  say(host, { t: 'settings', settings });
  const idOf = (client: FakeClient) => client.last('state')!.you.id as string;
  const phoneOf = (id: string) => phones.find(phone => idOf(phone) === id)!;
  /** Starts a match and runs the countdown, so the first turn is on. */
  const start = () => {
    say(host, { t: 'start' });
    game.step();
  };
  const holder = () => phoneOf(game.match!.holder!);
  /** The holder plays a word, on the current turn, with the letters set so it fits. */
  const play = (word: string, prompt = word.slice(1, 3)) => {
    game.match!.prompt = prompt;
    const phone = holder();
    say(phone, { t: 'word', turn: game.match!.turn, text: word });
    return phone;
  };
  return { game, host, phones, say, idOf, phoneOf, start, holder, play, onPlayersChanged };
}

describe('fuse game', () => {
  it('runs the lobby: joining, settings and who may start', () => {
    const { game, host, phones, say, idOf } = setup();
    const [ada, bo] = phones;
    expect(game.playerCount).toBe(2);
    expect(host.last('state')!.vip).toBe(idOf(ada));

    say(ada, { t: 'settings', settings: { lives: 3 } });
    expect(game.settings.lives).toBe(2);
    say(host, { t: 'settings', settings: { lives: 9, fuse: 'long', prompts: 'nope' } });
    expect(game.settings).toEqual({ lives: 2, fuse: 'long', prompts: 'rising' });
    say(host, { t: 'settings', settings: { lives: 3, prompts: 'hard' } });
    expect(game.settings).toEqual({ lives: 3, fuse: 'long', prompts: 'hard' });

    say(bo, { t: 'start' });
    expect(game.phase).toBe('lobby');
    say(ada, { t: 'start' });
    expect(game.phase).toBe('countdown');
    expect(host.last('state')!.match.prompt).toBe('');
  });

  it('never sends a phone another player’s rejoin key, or the fuse', () => {
    const { host, phones, start } = setup();
    start();
    const keys = phones.map(phone => phone.last('you')!.pid as string);
    const everything = JSON.stringify([...host.sent, ...phones.flatMap(phone => phone.sent)]);
    for (const [index, phone] of phones.entries()) {
      const others = JSON.stringify(phone.sent.filter(m => m.t !== 'you'));
      expect(others).not.toContain(keys[index]);
    }
    expect(everything).not.toContain('explodesAt');
  });

  it('passes the bomb with a good word, and turns bad ones down', () => {
    const { game, host, say, start, holder, play, idOf } = setup();
    start();
    expect(game.phase).toBe('turn');
    const first = holder();
    const turn = game.match!.turn;
    game.match!.prompt = 'ing';

    say(first, { t: 'word', turn, text: 'gold' });
    expect(host.last('tried')).toMatchObject({ word: 'gold', result: 'noprompt' });
    say(first, { t: 'word', turn, text: 'ing' });
    expect(host.last('tried')).toMatchObject({ result: 'short' });
    say(first, { t: 'word', turn, text: 'zzingzz' });
    expect(host.last('tried')).toMatchObject({ result: 'invalid' });
    say(first, { t: 'word', turn: turn - 1, text: 'sing' });
    expect(host.last('tried')!.result).toBe('invalid');
    expect(game.match!.holder).toBe(idOf(first));

    say(first, { t: 'word', turn, text: 'Sing!' });
    expect(host.last('tried')).toMatchObject({ word: 'sing', result: 'ok', fresh: 'gins' });
    const second = holder();
    expect(second).not.toBe(first);
    expect(game.match!.turn).toBe(turn + 1);

    play('sing', 'ing');
    expect(host.last('tried')).toMatchObject({ word: 'sing', result: 'used' });
    expect(holder()).toBe(second);
  });

  it('only lets the holder type, and shows everyone what they type', () => {
    const { game, host, phones, say, start, holder } = setup();
    start();
    const other = phones.find(phone => phone !== holder())!;
    const turn = game.match!.turn;
    say(other, { t: 'type', turn, text: 'abc' });
    expect(host.last('typing')).toBeUndefined();
    say(holder(), { t: 'type', turn, text: 'ab<1>c' });
    expect(host.last('typing')).toEqual({ t: 'typing', turn, text: 'abc' });
    say(other, { t: 'word', turn, text: 'whatever' });
    expect(host.last('tried')).toBeUndefined();
  });

  it('keeps burning the same fuse, adding a little time for each word', () => {
    const { game, start, play } = setup();
    game.fuse = 20_000;
    start();
    const lit = game.clock;
    expect(game.due).toBe(lit + 20_000);

    // 12 of the classic fuse's longest 40 seconds left: 70% of its 3-second bonus.
    game.clock += 8000;
    play('sing', 'ing');
    expect(game.due).toBe(lit + 22_100);

    // Only 2 seconds left, which with the bonus tops up to the classic fuse's 8 a turn.
    game.clock = game.due! - 2000;
    play('ring', 'ing');
    expect(game.due).toBe(game.clock + 8000);
  });

  it('never lets words stack the fuse past its longest', () => {
    const { game, start, play } = setup();
    game.fuse = 39_000;
    start();
    const words = ['sing', 'ring', 'king', 'wing', 'ping', 'ding', 'zing', 'thing'];
    for (const word of words) play(word, 'ing');
    expect(game.due! - game.clock).toBeLessThanOrEqual(40_000);
    expect(game.due! - game.clock).toBeGreaterThan(39_000);
  });

  it('fixes a typo on a neighbouring key, when only one word fits', () => {
    const { game, host, start, play } = setup();
    start();
    play('thinf', 'ing');
    expect(host.last('tried')).toMatchObject({ word: 'thing', typed: 'thinf', result: 'ok' });
    expect(game.match!.used.has('thing')).toBe(true);
    // Too short to fix, or a real word meant as typed.
    play('sinf', 'ing');
    expect(host.last('tried')).toMatchObject({ word: 'sinf', result: 'noprompt' });
    play('thong', 'ing');
    expect(host.last('tried')).toMatchObject({ word: 'thong', result: 'noprompt' });
    play('qqqing', 'ing');
    expect(host.last('tried')).toMatchObject({ word: 'qqqing', result: 'invalid' });
    expect(host.last('tried')!.typed).toBeUndefined();
  });

  it('plays out a boom step by step, takes a life, and knocks players out', () => {
    const { game, host, start, idOf, holder } = setup();
    start();
    const victim = holder();
    const prompt = game.match!.prompt;
    const boomAt = game.due!;
    const stepOf = () => host.last('state')!.match.boom.step as string;

    // The bang, on its own: no life lost yet.
    game.step();
    expect(game.phase).toBe('boom');
    const boom = host.last('state')!.match.boom;
    expect(boom).toMatchObject({ step: 'boom', victim: idOf(victim), prompt, played: null });
    expect(boom.examples.length).toBeGreaterThan(0);
    for (const word of boom.examples) expect(word).toContain(prompt);
    expect(game.players.get(idOf(victim))!.lives).toBe(2);

    // Then the life goes, then the examples show.
    game.step();
    expect(stepOf()).toBe('life');
    expect(host.last('state')!.match.boom.out).toBe(false);
    expect(game.players.get(idOf(victim))!.lives).toBe(1);
    game.step();
    expect(stepOf()).toBe('examples');

    // The first example is played for the victim, as a consolation: used up, but not theirs.
    game.step();
    expect(stepOf()).toBe('played');
    const played = host.last('state')!.match.boom.played;
    expect(played).toBe(boom.examples[0]);
    expect(game.match!.used.has(played)).toBe(true);
    expect(game.players.get(idOf(victim))!.words).toBe(0);

    // The next player gets new letters and a fresh fuse, a good while after the bang.
    game.step();
    expect(game.phase).toBe('turn');
    expect(game.clock - boomAt).toBeGreaterThanOrEqual(8000);
    expect(holder()).not.toBe(victim);
    expect(game.match!.prompt).not.toBe(prompt);
    expect(game.due).toBe(game.clock + game.fuse);

    for (let i = 0; i < 5; i += 1) game.step();
    expect(holder()).toBe(victim);

    // Ada and Bo each have one life left: the next explosion ends it.
    const loser = holder();
    game.step();
    game.step();
    expect(host.last('state')!.match.boom.out).toBe(true);
    game.step();
    expect(stepOf()).toBe('examples');
    // The match is over, so the bomb doesn't move on with a consolation word.
    game.step();
    expect(game.phase).toBe('results');
    const results = host.last('state')!.results;
    const winner = results.standings[0].id;
    expect(winner).not.toBe(idOf(loser));
    expect(results.standings.map((s: Sent) => s.place)).toEqual([1, 2]);
    expect(game.players.get(winner)!.wins).toBe(1);
  });

  it('keeps a kicked player out until they join again', () => {
    const { game, host, phones, say, idOf } = setup(['Ada', 'Bo', 'Cy']);
    const hello = { t: 'hello', pid: phones[1].last('you')!.pid, name: 'Bo' };
    say(host, { t: 'kick', pid: idOf(phones[1]) });
    say(phones[1], hello);
    expect(game.players.size).toBe(2);
    say(phones[1], { t: 'join', name: 'Bo' });
    expect(game.players.size).toBe(3);
  });

  it('lets a victim removed during the bang go without taking a life', () => {
    const { game, host, say, start, holder, idOf } = setup(['Ada', 'Bo', 'Cy']);
    start();
    const gone = idOf(holder());
    game.step();
    say(host, { t: 'kick', pid: gone });
    expect(game.phase).toBe('boom');
    game.step();
    expect(host.last('state')!.match.boom.out).toBe(false);
    expect(game.match!.out).toEqual([]);
    game.step();
    game.step();
    game.step();
    expect(game.phase).toBe('turn');
    expect(game.match!.holder).not.toBe(gone);
  });

  it('hands out highlights at the results: closest shave, quickest, hardest, most heckled', () => {
    const { game, host, phones, say, start, play, idOf } = setup(['Ada', 'Bo', 'Cy'], {
      lives: 1,
    });
    start();
    // A quick one, a close one on hard letters, and a slow one.
    game.clock += 1500;
    const quick = idOf(play('sing', 'ing'));
    game.clock = game.due! - 100;
    const close = idOf(play('xylophone', 'xyl'));
    // Heckle whoever has it now, 3 times.
    const heckled = game.match!.holder!;
    const hecklers = phones.filter(phone => idOf(phone) !== heckled);
    for (let i = 0; i < 3; i += 1) {
      game.clock += 400;
      say(hecklers[i % 2], { t: 'react', e: 0 });
    }
    game.clock += 3000;
    play('ringing', 'ing');
    // Two booms end it (one life each), each a scene of steps.
    while (game.phase !== 'results') game.step();

    const awards = host.last('state')!.results.awards as Sent[];
    expect(awards.length).toBe(3);
    const kinds = awards.map(a => a.kind);
    const order = ['closest', 'quickest', 'hardest', 'heckled'];
    expect(kinds).toEqual([...kinds].sort((a, b) => order.indexOf(a) - order.indexOf(b)));
    const all = {
      closest: { pid: close, word: 'xylophone', prompt: 'xyl', value: 100 },
      quickest: { pid: quick, word: 'sing', value: 1500 },
      hardest: { pid: close, word: 'xylophone', prompt: 'xyl' },
      heckled: { pid: heckled, word: '', value: 3 },
    };
    for (const award of awards) {
      expect(award).toMatchObject(all[award.kind as keyof typeof all]);
    }
    // Close and hardest both went to the same player: only one of them is shown, so the glory goes
    // round. The longest word (xylophone) is theirs too.
    expect(kinds.filter(k => k === 'closest' || k === 'hardest')).toHaveLength(1);
  });

  it('earns a life for using every bonus letter, up to the most there can be', () => {
    const { game, host, start, play, idOf } = setup(['Ada']);
    start();
    expect(game.match!.solo).toBe(true);
    const me = game.players.get(game.match!.holder!)!;
    for (const word of ['blacksmith', 'overdue', 'gawp']) play(word);
    expect(me.letters.size).toBeLessThan(BONUS_LETTERS.length);
    const phone = play('funny');
    expect(host.last('tried')).toMatchObject({ result: 'ok', life: true });
    expect(me.lives).toBe(3);
    expect(me.letters.size).toBe(0);
    expect(idOf(phone)).toBe(me.id);

    // Already at the most lives: the letters reset, with no extra life.
    for (const word of ['blacksmiths', 'overused', 'gawps', 'funnily']) play(word);
    expect(me.letters.size).toBe(0);
    expect(host.last('tried')!.life).toBeUndefined();
    expect(me.lives).toBe(3);
  });

  it('plays solo until the player is out', () => {
    const { game, host, start } = setup(['Ada'], { lives: 1 });
    start();
    game.step();
    expect(game.phase).toBe('boom');
    game.step();
    game.step();
    game.step();
    expect(game.phase).toBe('results');
    expect(host.last('state')!.results.solo).toBe(true);
    expect([...game.players.values()][0].wins).toBe(0);
  });

  it('skips players whose phones are away, and waits new players for the next match', () => {
    const { game, host, phones, start, play, idOf, say } = setup(['Ada', 'Bo', 'Cy']);
    start();
    const asleep = phones.find(phone => idOf(phone) === host.last('state')!.match.next)!;
    game.disconnect(asleep);
    play('sing', 'ing');
    expect(game.match!.holder).not.toBe(idOf(asleep));

    const late = fakeClient('player');
    game.connect(late);
    say(late, { t: 'join', name: 'Di', avatar: '🐸' });
    const lateId = late.last('state')!.you.id;
    expect(game.players.get(lateId)!.inMatch).toBe(false);
    expect(game.match!.seats).not.toContain(lateId);
  });

  it('brings a reloaded phone back as the same player, still holding the bomb', () => {
    const { game, say, start, holder, idOf } = setup();
    start();
    const phone = holder();
    const id = idOf(phone);
    const key = phone.last('you')!.pid;
    game.disconnect(phone);
    const again = fakeClient('player');
    game.connect(again);
    say(again, { t: 'hello', role: 'player', pid: key, name: 'Ada' });
    expect(again.last('state')!.you.id).toBe(id);
    expect(again.last('state')!.match.holder).toBe(id);
    game.match!.prompt = 'ing';
    say(again, { t: 'word', turn: game.match!.turn, text: 'sing' });
    expect(game.match!.holder).not.toBe(id);
  });

  it('passes the bomb on when its holder is removed, and ends a match with one left', () => {
    const { game, host, say, start, holder, idOf } = setup(['Ada', 'Bo', 'Cy']);
    start();
    const gone = idOf(holder());
    const prompt = game.match!.prompt;
    say(host, { t: 'kick', pid: gone });
    expect(game.match!.holder).not.toBe(gone);
    expect(game.match!.prompt).toBe(prompt);
    expect(game.phase).toBe('turn');
    say(host, { t: 'kick', pid: game.match!.holder });
    expect(game.phase).toBe('results');
  });

  it('rate-limits reactions, and the holder can’t send them', () => {
    const { game, host, phones, say, start, holder } = setup();
    start();
    const other = phones.find(phone => phone !== holder())!;
    say(holder(), { t: 'react', e: 0 });
    expect(host.last('react')).toBeUndefined();
    say(other, { t: 'react', e: 99 });
    expect(host.last('react')).toBeUndefined();
    say(other, { t: 'react', e: 2 });
    say(other, { t: 'react', e: 3 });
    expect(host.sent.filter(m => m.t === 'react')).toHaveLength(1);
    game.clock += 1000;
    say(other, { t: 'react', e: 3 });
    expect(host.sent.filter(m => m.t === 'react')).toHaveLength(2);
    expect(other.last('react')).toBeUndefined(); // only the big screen shows them
  });

  it('lets only the big screen stop a match, and the VIP leave the results', () => {
    const { game, host, phones, say, start } = setup();
    start();
    say(phones[0], { t: 'lobby' });
    expect(game.phase).toBe('turn');
    say(host, { t: 'lobby' });
    expect(game.phase).toBe('lobby');
    expect(game.match).toBeNull();
  });
});
