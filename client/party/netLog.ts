import { BUILD, COMMIT } from './version';

/**
 * A record of what this browser's connections did, for working out afterwards why one failed. It's
 * kept in localStorage, so it outlives reloads and finished games, and never leaves the browser
 * unless someone copies the report (netReport.ts).
 *
 * Each page load is a session with its own key, so tabs open side by side don't overwrite each
 * other. Never log names, IP addresses or host tokens: people paste this into chats.
 */

/** When (ms since 1970), what, whether it's a problem, and how many times in a row. */
export type LogEvent = [at: number, text: string, bad: 0 | 1, times: number];

export interface LogSession {
  started: number;
  page: string;
  build: string;
  /** Events left out of the middle of a long session. */
  dropped: number;
  events: LogEvent[];
}

const KEY = 'party.netlog.';
const KEEP_SESSIONS = 12;
const KEEP_FOR_MS = 7 * 24 * 60 * 60_000;
/** A big screen logs for every phone, so this covers a full room with some trouble. */
const KEEP_EVENTS = 500;
/** How a session began is kept however long it gets. */
const KEEP_FIRST = 40;
const MAX_TEXT = 300;
const SAVE_AFTER_MS = 500;
/** About as much as chat apps and issue trackers take in one message. */
const MAX_REPORT = 60_000;

type Store = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

export class NetLog {
  readonly session: LogSession;
  private readonly key: string;
  /** Nothing is saved until there's a connection to talk about, so browsing doesn't push games out. */
  private worthSaving = false;
  private saving?: ReturnType<typeof setTimeout>;

  constructor(
    page: string,
    build: string,
    private readonly store: () => Store | undefined
  ) {
    const started = Date.now();
    this.key = `${KEY}${started}-${Math.random().toString(36).slice(2, 8)}`;
    this.session = { started, page, build, dropped: 0, events: [] };
  }

  /** Something a connection did. */
  readonly info = (text: string): void => {
    this.add(text, 0);
    this.worthSaving = true;
    this.saveSoon();
  };

  /** Something that went wrong with a connection. */
  readonly problem = (text: string): void => {
    this.add(text, 1);
    this.worthSaving = true;
    this.saveSoon();
  };

  /** Something about the page that may explain a connection's trouble, such as being hidden. */
  readonly page = (text: string): void => {
    this.add(text, 0);
    this.saveSoon();
  };

  private add(text: string, bad: 0 | 1): void {
    const clean = text.replaceAll(/\s+/g, ' ').slice(0, MAX_TEXT);
    const { events } = this.session;
    const last = events.at(-1);
    if (last && last[1] === clean) {
      last[0] = Date.now();
      last[3] += 1;
      return;
    }
    events.push([Date.now(), clean, bad, 1]);
    if (events.length > KEEP_EVENTS) {
      events.splice(KEEP_FIRST, 1);
      this.session.dropped += 1;
    }
  }

  private saveSoon(): void {
    if (this.worthSaving) this.saving ??= setTimeout(() => this.save(), SAVE_AFTER_MS);
  }

  /** Writes the session now. Call it before the page may be frozen or closed. */
  save(): void {
    clearTimeout(this.saving);
    this.saving = undefined;
    if (!this.worthSaving) return;
    try {
      const store = this.store();
      if (!store) return;
      if (store.getItem(this.key) === null) this.prune(store);
      store.setItem(this.key, JSON.stringify(this.session));
    } catch {
      // Storage is blocked or full: the report still has this page's own events.
    }
  }

  /** Makes room for this session. Keys sort by when they started. */
  private prune(store: Store): void {
    const keys = logKeys(store);
    const cutoff = Date.now() - KEEP_FOR_MS;
    keys.forEach((key, index) => {
      const started = Number.parseInt(key.slice(KEY.length), 10);
      if (index < keys.length - (KEEP_SESSIONS - 1) || !(started > cutoff)) store.removeItem(key);
    });
  }

  /** Every session on record, newest first, starting with this page's own. */
  sessions(): LogSession[] {
    const past: LogSession[] = [];
    try {
      const store = this.store();
      for (const key of store ? logKeys(store) : []) {
        if (key === this.key) continue;
        const session = readSession(store!.getItem(key));
        if (session) past.push(session);
      }
    } catch {
      // Storage is blocked: there's only this page.
    }
    return [this.session, ...past.sort((a, b) => b.started - a.started)];
  }

  /** The newest problem on record, for showing above the report. */
  lastProblem(): LogEvent | undefined {
    return this.sessions()
      .flatMap(session => session.events)
      .filter(event => event[2])
      .reduce<LogEvent | undefined>(
        (last, each) => (last && last[0] > each[0] ? last : each),
        undefined
      );
  }

  /** The report to copy: `about`, then each session. Oldest sessions go first if it's too long. */
  report(about: Record<string, string>): string {
    let text = `Mattbox connection log\n${Object.entries(about)
      .map(([name, value]) => `${name}: ${value}`)
      .join('\n')}\nTimes are UTC. "!" marks a problem.\n`;
    const sessions = this.sessions();
    for (const [index, session] of sessions.entries()) {
      const part = sessionText(session, index === 0);
      if (index > 0 && text.length + part.length > MAX_REPORT) {
        text += `\n(${sessions.length - index} older pages left out)\n`;
        break;
      }
      text += part;
    }
    return text;
  }
}

function logKeys(store: Store): string[] {
  const keys: string[] = [];
  for (let index = 0; index < store.length; index += 1) {
    const key = store.key(index);
    if (key?.startsWith(KEY)) keys.push(key);
  }
  return keys.sort();
}

function readSession(saved: string | null): LogSession | undefined {
  try {
    const session = JSON.parse(saved ?? 'null') as LogSession | null;
    return Array.isArray(session?.events) ? session : undefined;
  } catch {
    return undefined;
  }
}

function sessionText({ started, page, build, dropped, events }: LogSession, current: boolean) {
  const lines = events.map(
    ([at, text, bad, times]) =>
      `${new Date(at).toISOString().slice(11, 23)} ${bad ? '!' : ' '} ${text}${times > 1 ? ` (x${times})` : ''}`
  );
  if (dropped) lines.splice(KEEP_FIRST, 0, `… ${dropped} events left out …`);
  const day = new Date(started).toISOString().slice(0, 19).replace('T', ' ');
  return `\n== ${day} ${page}${current ? ' (this page)' : ''}, build ${build}\n${lines.join('\n')}\n`;
}

export const BUILD_NAME = BUILD ?? `dev server, commit ${COMMIT ?? 'unknown'}`;

/** This page's log. */
export const netLog = new NetLog(
  globalThis.location?.pathname ?? '',
  BUILD_NAME,
  // Reading `localStorage` throws where it's blocked, so only inside NetLog's try blocks.
  () => (globalThis.document ? localStorage : undefined)
);

/** Timers this late mean the device slept, or froze the page. */
const GAP_MS = 20_000;
const TICK_MS = 5000;

/** Notes what the browser and network do to the page, which explains most dropped links. */
function watchPage(): void {
  const { page, problem } = netLog;
  page(`page loaded, ${document.visibilityState}, ${navigator.onLine ? 'online' : 'offline'}`);
  document.addEventListener('visibilitychange', () => {
    page(`page ${document.visibilityState}`);
    if (document.visibilityState === 'hidden') netLog.save();
  });
  addEventListener('pagehide', () => {
    page('page left');
    netLog.save();
  });
  addEventListener('pageshow', event => event.persisted && page('page restored by Back'));
  addEventListener('online', () => page('browser online'));
  addEventListener('offline', () => problem('browser offline'));
  const network = connectionInfo();
  network?.addEventListener?.('change', () => page(`network changed: ${networkText()}`));
  addEventListener('error', event => problem(`page error: ${event.message}`));
  addEventListener('unhandledrejection', event => problem(`page error: ${String(event.reason)}`));

  let last = Date.now();
  let wasVisible = true;
  setInterval(() => {
    const gap = Date.now() - last;
    const visible = document.visibilityState === 'visible';
    // Hidden pages have slow timers anyway.
    if (gap > GAP_MS && visible && wasVisible) {
      page(`page was frozen for ${Math.round(gap / 1000)} s (device asleep?)`);
    }
    last = Date.now();
    wasVisible = visible;
  }, TICK_MS);
}

/** Chrome and Android only: what kind of network this is. */
interface NetworkInformation extends EventTarget {
  type?: string;
  effectiveType?: string;
  rtt?: number;
}

const connectionInfo = (): NetworkInformation | undefined =>
  (navigator as Navigator & { connection?: NetworkInformation }).connection;

export function networkText(): string {
  const info = connectionInfo();
  const kind = [info?.type, info?.effectiveType && `speed ${info.effectiveType}`]
    .filter(Boolean)
    .join(', ');
  return `${navigator.onLine ? 'online' : 'offline'}${kind ? `, ${kind}` : ''}`;
}

// Last, once everything it uses is defined.
if (globalThis.document) watchPage();
