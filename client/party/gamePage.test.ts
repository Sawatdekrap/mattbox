import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { carryName, otherGamePage } from './gamePage';

const ROOT = new URL('https://party.example/games/');
const GAUNTLET = 'https://party.example/games/gauntlet/?code=WXYZ';

describe('otherGamePage', () => {
  it("opens the game's own page with the code", () => {
    expect(otherGamePage('fuse', 'BCDF', GAUNTLET, ROOT)?.href).toBe(
      'https://party.example/games/fuse/?code=BCDF'
    );
  });

  it('stays on the page that can play it, however its address is written', () => {
    expect(otherGamePage('gauntlet', 'BCDF', GAUNTLET, ROOT)).toBeNull();
    const file = 'https://party.example/games/gauntlet/index.html';
    expect(otherGamePage('gauntlet', 'BCDF', file, ROOT)).toBeNull();
  });

  it('stays put for a game this build has never heard of', () => {
    expect(otherGamePage('chess', 'BCDF', GAUNTLET, ROOT)).toBeNull();
    expect(otherGamePage('toString', 'BCDF', GAUNTLET, ROOT)).toBeNull();
  });
});

describe('carryName', () => {
  let saved: Map<string, string>;
  beforeEach(() => {
    saved = new Map();
    vi.stubGlobal('localStorage', {
      getItem: (key: string) => saved.get(key) ?? null,
      setItem: (key: string, value: string) => void saved.set(key, value),
    });
  });
  afterEach(() => void vi.unstubAllGlobals());
  const fuse = () => JSON.parse(saved.get('fuse.me') ?? 'null') as unknown;

  it('gives a new game the name, but not the rejoin key', () => {
    saved.set('gauntlet.me', '{"pid":"abc123","name":"Ann"}');
    carryName('fuse', GAUNTLET, ROOT);
    expect(fuse()).toEqual({ name: 'Ann' });
  });

  it('keeps what else that game knows about the player', () => {
    saved.set('gauntlet.me', '{"name":"Ann"}');
    saved.set('fuse.me', '{"pid":"xyz789","name":"Old","avatar":"🦊"}');
    carryName('fuse', GAUNTLET, ROOT);
    expect(fuse()).toEqual({ pid: 'xyz789', name: 'Ann', avatar: '🦊' });
  });

  it('does nothing without a name, or with storage blocked', () => {
    carryName('fuse', GAUNTLET, ROOT);
    expect(fuse()).toBeNull();
    vi.stubGlobal('localStorage', undefined);
    expect(() => carryName('fuse', GAUNTLET, ROOT)).not.toThrow();
  });
});
