import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { statsText } from './linkLog';
import { NetLog } from './netLog';

function fakeStorage() {
  const items = new Map<string, string>();
  return {
    get length() {
      return items.size;
    },
    key: (index: number) => [...items.keys()][index] ?? null,
    getItem: (key: string) => items.get(key) ?? null,
    setItem: (key: string, value: string) => void items.set(key, value),
    removeItem: (key: string) => void items.delete(key),
  };
}

describe('NetLog', () => {
  let storage: ReturnType<typeof fakeStorage>;
  const open = (page = '/fuse/') => new NetLog(page, 'build-1', () => storage);

  beforeEach(() => {
    vi.useFakeTimers({ now: Date.UTC(2026, 11, 26, 20) });
    storage = fakeStorage();
  });
  afterEach(() => vi.useRealTimers());

  it('keeps what happened on earlier pages, with their build', () => {
    open('/fuse/host.html').problem('phone abc: the link closed');
    vi.advanceTimersByTime(1000);
    const report = open('/').report({ Build: 'build-2' });
    expect(report).toContain('Build: build-2');
    expect(report).toContain('/fuse/host.html, build build-1');
    expect(report).toContain('20:00:00.000 ! phone abc: the link closed');
  });

  it('saves nothing for a page that never connected', () => {
    open().page('page loaded');
    vi.advanceTimersByTime(1000);
    expect(storage.length).toBe(0);
  });

  it('counts repeats instead of listing them', () => {
    const log = open();
    log.info('again');
    log.info('again');
    expect(log.session.events).toHaveLength(1);
    expect(log.report({})).toContain('again (x2)');
  });

  it('keeps the start and the end of a long session', () => {
    const log = open();
    for (let n = 0; n < 1000; n += 1) log.info(`event ${n}.`);
    const report = log.report({});
    expect(report).toContain('event 0.');
    expect(report).not.toContain('event 100.');
    expect(report).toContain('event 999.');
    expect(report).toContain('500 events left out');
  });

  it('forgets old sessions', () => {
    for (let n = 0; n < 20; n += 1) {
      open().info(`session ${n}.`);
      vi.advanceTimersByTime(1000);
    }
    expect(storage.length).toBe(12);
    expect(open().report({})).not.toContain('session 7.');
    vi.advanceTimersByTime(8 * 24 * 60 * 60_000);
    open().info('a week later');
    vi.advanceTimersByTime(1000);
    expect(storage.length).toBe(1);
  });

  it('finds the newest problem, whichever page it was on', () => {
    const past = open();
    past.problem('went quiet');
    past.problem('dropped');
    vi.advanceTimersByTime(1000);
    const log = open();
    log.info('fine now');
    expect(log.lastProblem()?.[1]).toBe('dropped');
  });

  it('works without storage, and ignores damaged records', () => {
    const blocked = new NetLog('/', 'b', () => {
      throw new Error('blocked');
    });
    blocked.problem('dropped');
    blocked.save();
    expect(blocked.report({})).toContain('dropped');
    storage.setItem('party.netlog.1-x', '{oops');
    expect(open().sessions()).toHaveLength(1);
  });
});

describe('statsText', () => {
  it('says which kinds of address a link uses, and never the addresses', () => {
    const text = statsText(
      new Map(
        [
          { id: 'T', type: 'transport', selectedCandidatePairId: 'P' },
          {
            id: 'P',
            type: 'candidate-pair',
            localCandidateId: 'L',
            remoteCandidateId: 'R',
            currentRoundTripTime: 0.012,
          },
          { id: 'L', type: 'local-candidate', candidateType: 'host', protocol: 'udp' },
          {
            id: 'R',
            type: 'remote-candidate',
            candidateType: 'srflx',
            protocol: 'udp',
            address: '203.0.113.9',
          },
        ].map(stat => [stat.id, stat])
      )
    );
    expect(text).toBe(
      "other end's addresses srflx x1, using host/udp to srflx/udp, round trip 12 ms"
    );
  });
});
