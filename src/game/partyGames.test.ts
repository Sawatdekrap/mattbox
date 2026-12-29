import { describe, expect, it, vi } from 'vitest';
import { FuseGame } from './fuse/game';
import { GauntletGame } from './gauntlet/game';
import { MugshotGame } from './mugshot/game';
import { partyGameFactory } from './partyGames';
import { SlapdashGame } from './slapdash/game';
import { SquiggleGame } from './squiggle/game';
import { leaseWobbleDictionary } from './wobble/dictionaryFile';
import { WobbleGame } from './wobble/game';

describe('partyGameFactory', () => {
  const createPartyGame = partyGameFactory({ leaseWobbleDictionary });

  it('creates Wobble with the shared dictionary, reporting player changes', () => {
    const onPlayersChanged = vi.fn();
    const game = createPartyGame('wobble', { code: 'BCDF', onPlayersChanged });
    const phone = { role: 'player' as const, send: vi.fn() };
    game.connect(phone);
    game.handle(phone, { t: 'join', name: 'Ada' });

    expect(game).toBeInstanceOf(WobbleGame);
    expect(game.playerCount).toBe(1);
    expect(onPlayersChanged).toHaveBeenCalledOnce();
    game.stop();
  });

  it('releases the Wobble dictionary when the game stops', () => {
    const game = createPartyGame('wobble', { code: 'BCDF', onPlayersChanged: vi.fn() });
    const probe = leaseWobbleDictionary();
    probe.release();
    game.stop();

    const after = leaseWobbleDictionary();
    expect(after.dictionary).not.toBe(probe.dictionary);
    after.release();
  });

  it('creates Gauntlet, reporting player changes', () => {
    const onPlayersChanged = vi.fn();
    const game = createPartyGame('gauntlet', { code: 'BCDF', onPlayersChanged });
    const phone = { role: 'player' as const, send: vi.fn() };
    game.connect(phone);
    game.handle(phone, { t: 'join', name: 'Ada' });

    expect(game).toBeInstanceOf(GauntletGame);
    expect(game.playerCount).toBe(1);
    expect(onPlayersChanged).toHaveBeenCalledOnce();
    game.stop();
  });

  it('creates Fuse with the shared dictionary, reporting player changes', () => {
    const onPlayersChanged = vi.fn();
    const game = createPartyGame('fuse', { code: 'BCDF', onPlayersChanged });
    const phone = { role: 'player' as const, send: vi.fn() };
    game.connect(phone);
    game.handle(phone, { t: 'join', name: 'Ada' });

    expect(game).toBeInstanceOf(FuseGame);
    expect(game.playerCount).toBe(1);
    expect(onPlayersChanged).toHaveBeenCalledOnce();
    game.stop();
  });

  it('creates Slapdash, reporting player changes', () => {
    const onPlayersChanged = vi.fn();
    const game = createPartyGame('slapdash', { code: 'BCDF', onPlayersChanged });
    const phone = { role: 'player' as const, send: vi.fn() };
    game.connect(phone);
    game.handle(phone, { t: 'join', name: 'Ada' });

    expect(game).toBeInstanceOf(SlapdashGame);
    expect(game.playerCount).toBe(1);
    expect(onPlayersChanged).toHaveBeenCalledOnce();
    game.stop();
  });

  it('creates Mugshot, reporting player changes', () => {
    const onPlayersChanged = vi.fn();
    const game = createPartyGame('mugshot', { code: 'BCDF', onPlayersChanged });
    const phone = { role: 'player' as const, send: vi.fn() };
    game.connect(phone);
    game.handle(phone, { t: 'join', name: 'Ada' });

    expect(game).toBeInstanceOf(MugshotGame);
    expect(game.playerCount).toBe(1);
    expect(onPlayersChanged).toHaveBeenCalledOnce();
    game.stop();
  });

  it('creates Squiggle, reporting player changes', () => {
    const onPlayersChanged = vi.fn();
    const game = createPartyGame('squiggle', { code: 'BCDF', onPlayersChanged });
    const phone = { role: 'player' as const, send: vi.fn() };
    game.connect(phone);
    game.handle(phone, { t: 'join', name: 'Ada' });

    expect(game).toBeInstanceOf(SquiggleGame);
    expect(game.playerCount).toBe(1);
    expect(onPlayersChanged).toHaveBeenCalledOnce();
    game.stop();
  });
});
