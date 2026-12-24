import { describe, expect, it } from 'vitest';
import { introMs, INTROS } from '../../src/game/slapdash/intros';
import { MODES } from '../../src/game/slapdash/shared';
import { INTRO_SCRIPTS, litAt, momentAt, tallyAt } from './introScript';

describe.each(MODES.map(({ id }) => ({ mode: id })))("$mode's intro", ({ mode }) => {
  const steps = INTROS[mode];
  const script = INTRO_SCRIPTS[mode];

  it('is short, in a few steps, each with a few words', () => {
    expect(introMs(mode)).toBeLessThanOrEqual(17_000);
    expect(script.steps).toHaveLength(steps.length);
    for (const { title, text } of steps) {
      expect(title.length).toBeLessThanOrEqual(28);
      expect(text.length).toBeLessThanOrEqual(50);
      expect(`${title} ${text}`).not.toMatch(/!/);
    }
  });

  it('never lights two things on one pad', () => {
    for (let ms = 0; ms < introMs(mode); ms += 20) {
      const pads = litAt(mode, momentAt(mode, ms)).map(({ pad }) => pad.join());
      expect(new Set(pads).size).toBe(pads.length);
    }
  });

  it('fits every tap inside its step', () => {
    for (const [index, { taps = [] }] of script.steps.entries()) {
      for (const { at } of taps) expect(at).toBeLessThan(steps[index].ms - 300);
    }
  });

  it('taps what is lit, except in Echo, where the phones are dark', () => {
    for (const [step, { taps = [] }] of script.steps.entries()) {
      for (const { pad, at } of taps) {
        const lit = litAt(mode, { step, ms: at - 1 }).some(on => on.pad.join() === pad.join());
        expect(lit).toBe(mode !== 'echo');
      }
    }
  });

  it('keeps flashes at least half a second apart', () => {
    for (const { lit } of script.steps) {
      const starts = [...new Set(lit.filter(on => on.from > 0).map(on => on.from))].sort(
        (a, b) => a - b
      );
      for (const [index, start] of starts.entries()) {
        // Echo's answer to a wrong tap is the one exception: the cross, then the right phone.
        if (index > 0 && mode !== 'echo')
          expect(start - starts[index - 1]).toBeGreaterThanOrEqual(500);
      }
    }
  });

  it('holds its last moment, for a page that is running late', () => {
    expect(momentAt(mode, introMs(mode) + 5000).step).toBe(steps.length - 1);
    expect(tallyAt(mode, momentAt(mode, 0))).toEqual(script.steps[0].tally[0][1]);
  });
});
