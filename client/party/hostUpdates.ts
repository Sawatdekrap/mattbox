import './hostUpdates.css';

/** Don't look for a new build more often than this. */
export const CHECK_GAP_MS = 60_000;
/** How often a big screen left open between matches looks for a new build. */
export const CHECK_EVERY_MS = 5 * 60_000;

export interface HostUpdatesOptions {
  /** The published build, if it's newer than this page. */
  findNewer(): Promise<string | null>;
  /** Whether reloading right now would disturb nobody. */
  canReloadQuietly(): boolean;
  /** Reloads without asking. Returns false if it won't, because it already tried for this build. */
  reload(build: string): boolean;
  /** Shows or hides the offer to update. */
  offer(show: boolean): void;
}

/**
 * Keeps a big screen up to date. Its tab runs the game, and may be left open for days while phones
 * load the newest pages, so between matches it looks for a newer build. With nobody playing it
 * reloads by itself; otherwise it offers the host a button. It never does either during a match.
 */
export class HostUpdates {
  private between = false;
  private players = 0;
  private found: string | null = null;
  private lastCheck = -Infinity;

  constructor(private readonly options: HostUpdatesOptions) {}

  /** The game's state changed: whether it's between matches, and how many players it has. */
  setState(between: boolean, players: number): void {
    this.between = between;
    this.players = players;
    this.check();
  }

  /** Acts on a newer build, looking for one first if it hasn't lately. */
  check(): void {
    this.act();
    if (!this.between || this.found || Date.now() - this.lastCheck < CHECK_GAP_MS) return;
    this.lastCheck = Date.now();
    void this.options.findNewer().then(build => {
      this.found = build;
      this.act();
    });
  }

  private act(): void {
    if (!this.between || !this.found) {
      this.options.offer(false);
      return;
    }
    if (this.players === 0 && this.options.canReloadQuietly() && this.options.reload(this.found)) {
      return;
    }
    this.options.offer(true);
  }
}

/** The button that offers an update, in the corner of the big screen. */
export function updateButton(onClick: () => void): (show: boolean) => void {
  let button: HTMLButtonElement | undefined;
  return show => {
    if (!button) {
      if (!show) return;
      button = document.createElement('button');
      button.type = 'button';
      button.className = 'update-btn';
      button.textContent = 'Update ready: click to reload';
      button.addEventListener('click', onClick);
      document.body.append(button);
    }
    button.hidden = !show;
  };
}
