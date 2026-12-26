import { netLog } from './netLog';

/**
 * Logs how one WebRTC link gets on: which kinds of address each end offered, which pair it settled
 * on, and when the path between them breaks. That's what tells a network that keeps devices apart
 * from a phone that slept. Addresses themselves are left out.
 */
export interface LinkLog {
  /** The link opened. */
  opened(): void;
  /** The link failed or dropped. Call it before closing the link. */
  failed(why: string): void;
  /** The link closed as expected. */
  finished(why: string): void;
}

/** For example "host x2, srflx x1". host is the local network, srflx the internet, relay TURN. */
function tally(types: readonly string[]): string {
  const counts = new Map<string, number>();
  for (const type of types) counts.set(type, (counts.get(type) ?? 0) + 1);
  return [...counts].map(([type, count]) => `${type} x${count}`).join(', ') || 'none';
}

export function logLink(pc: RTCPeerConnection | undefined, who: string): LinkLog {
  const began = Date.now();
  const sent: string[] = [];
  const stunErrors = new Set<string>();
  let over = false;

  pc?.addEventListener('icecandidate', ({ candidate }) => {
    if (candidate?.candidate) sent.push(candidate.type ?? 'unknown');
  });
  pc?.addEventListener('icecandidateerror', event => {
    const { errorCode, errorText } = event as RTCPeerConnectionIceErrorEvent;
    stunErrors.add(`${errorCode} ${errorText}`.trim());
  });
  pc?.addEventListener('iceconnectionstatechange', () => {
    const state = pc.iceConnectionState;
    if (over || state === 'closed') return;
    if (state === 'disconnected' || state === 'failed') netLog.problem(`${who}: path ${state}`);
    else netLog.info(`${who}: path ${state}`);
  });

  const details = () =>
    `path ${pc?.iceConnectionState ?? 'none'}, own addresses ${tally(sent)}` +
    (stunErrors.size > 0 ? `, address errors: ${[...stunErrors].join('; ')}` : '');

  /** Adds what only the browser's statistics know, a moment later. */
  const addStats = () => {
    pc?.getStats().then(
      stats => netLog.info(`${who}: ${statsText(stats)}`),
      () => {}
    );
  };

  return {
    opened() {
      netLog.info(`${who}: link open after ${Date.now() - began} ms, ${details()}`);
      addStats();
    },
    failed(why) {
      if (over) return;
      over = true;
      const age = Math.round((Date.now() - began) / 1000);
      netLog.problem(`${who}: ${why}, ${age} s after it began, ${details()}`);
      addStats();
    },
    finished(why) {
      if (over) return;
      over = true;
      netLog.info(`${who}: ${why}`);
    },
  };
}

interface Stat {
  id: string;
  type: string;
  candidateType?: string;
  protocol?: string;
  selectedCandidatePairId?: string;
  localCandidateId?: string;
  remoteCandidateId?: string;
  currentRoundTripTime?: number;
  nominated?: boolean;
  state?: string;
}

export function statsText(report: { forEach(each: (stat: Stat) => void): void }): string {
  const stats = new Map<string, Stat>();
  report.forEach(stat => stats.set(stat.id, stat));
  const all = [...stats.values()];
  const theirs = all.filter(stat => stat.type === 'remote-candidate');
  const parts = [`other end's addresses ${tally(theirs.map(stat => stat.candidateType ?? '?'))}`];

  const transport = all.find(stat => stat.selectedCandidatePairId);
  const pair =
    stats.get(transport?.selectedCandidatePairId ?? '') ??
    // Firefox has no transport statistics.
    all.find(
      stat => stat.type === 'candidate-pair' && stat.nominated && stat.state === 'succeeded'
    );
  if (pair) {
    const end = (id = '') => {
      const candidate = stats.get(id);
      return `${candidate?.candidateType ?? '?'}/${candidate?.protocol ?? '?'}`;
    };
    parts.push(`using ${end(pair.localCandidateId)} to ${end(pair.remoteCandidateId)}`);
    if (pair.currentRoundTripTime !== undefined) {
      parts.push(`round trip ${Math.round(pair.currentRoundTripTime * 1000)} ms`);
    }
  } else {
    parts.push('no working path');
  }
  return parts.join(', ');
}
