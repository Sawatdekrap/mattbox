import { describe, expect, it } from 'vitest';
import { dealLineup } from './faces';
import type { Photo } from './photos';
import { pickPhotos, SCENES, shareShown, shows } from './photos';

describe('memories', () => {
  it('gives each artist a different scene', () => {
    const photos = pickPhotos(['nose', 'hair'], 4, 2);
    expect(new Set(photos.map(p => p.scene)).size).toBe(4);
    for (const { scene, flip } of photos) if (flip) expect(SCENES[scene]).toBe('side');
  });

  it('hides more at harder levels', () => {
    const hedge = (level: number): Photo => ({ scene: 'hedge', flip: false, level });
    expect(shows(hedge(1), 'mouth')).toBe(true);
    expect(shows(hedge(2), 'mouth')).toBe(false);
    expect(shows(hedge(2), 'nose')).toBe(true);
    expect(shows(hedge(3), 'nose')).toBe(false);
    expect(shows(hedge(3), 'eyes')).toBe(true);
    expect(shows(hedge(5), 'eyes')).toBe(true);
  });

  it.each([1, 2, 3, 4, 5])('shows a pair most of what tells level %i apart', level => {
    for (let i = 0; i < 100; i += 1) {
      const { varied } = dealLineup(level);
      expect(shareShown(pickPhotos(varied, 2, level), varied)).toBeGreaterThanOrEqual(0.8);
      expect(shareShown(pickPhotos(varied, 1, level), varied)).toBeGreaterThanOrEqual(0.5);
    }
  });
});
