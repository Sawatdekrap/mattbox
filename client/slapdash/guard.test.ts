import { beforeEach, describe, expect, it } from 'vitest';
import { CoverWatch } from './guard';

describe('CoverWatch', () => {
  let watch: CoverWatch;
  beforeEach(() => {
    watch = new CoverWatch();
    watch.resize(390, 660);
  });

  it('is covered while the page has lost focus', () => {
    expect(watch.covered).toBe(false);
    watch.focus(false);
    expect(watch.covered).toBe(true);
    watch.focus(true);
    expect(watch.covered).toBe(false);
  });

  it('is covered while a keyboard is up', () => {
    watch.resize(390, 340);
    expect(watch.covered).toBe(true);
    watch.resize(390, 660);
    expect(watch.covered).toBe(false);
  });

  it('ignores browser bars coming and going', () => {
    watch.resize(390, 780);
    watch.resize(390, 660);
    expect(watch.covered).toBe(false);
  });

  it('ignores the phone turning', () => {
    watch.resize(780, 330);
    expect(watch.covered).toBe(false);
  });

  it('comes back when touched, even if the page stays small', () => {
    watch.focus(false);
    watch.resize(390, 340);
    watch.touched();
    expect(watch.covered).toBe(false);
    watch.resize(390, 660);
    expect(watch.covered).toBe(false);
  });
});
