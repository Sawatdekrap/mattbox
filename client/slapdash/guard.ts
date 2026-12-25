/*
 * Keeps the browser out of the way of a slapped phone. A page can't block taps on the browser's own
 * bars, so this hides them where it can (Android, not iPhone), absorbs the back button, and notices
 * when something like the address bar has taken over. phone.css keeps the pads off the page's edges
 * when the bars are showing.
 */

/** Below this much of its full height, the page is behind a keyboard. Bars alone take far less. */
const COVERED_BELOW = 0.7;

/** Whether the browser has taken over from a page that's still visible. No DOM, for tests. */
export class CoverWatch {
  private blurred = false;
  private width = 0;
  private height = 0;
  private tallest = 0;

  get covered(): boolean {
    return this.blurred || this.height < this.tallest * COVERED_BELOW;
  }

  focus(on: boolean): void {
    this.blurred = !on;
  }

  /** The visible size, not counting zoom. A new width is the phone turning, so it starts again. */
  resize(width: number, height: number): void {
    if (Math.abs(width - this.width) > 1) this.tallest = 0;
    this.width = width;
    this.height = height;
    this.tallest = Math.max(this.tallest, height);
  }

  /** The page was touched, so it's in use, whatever size it is now. */
  touched(): void {
    this.blurred = false;
    this.tallest = this.height;
  }
}

/** Focus can flicker, as when going full screen. Only losing it for this long counts. */
const BLUR_MS = 250;

const isTouch = (): boolean => matchMedia('(pointer: coarse)').matches;

/** Calls onChange whenever the page may have been covered or uncovered. */
export function watchCover(onChange: () => void): CoverWatch {
  const watch = new CoverWatch();
  // Without touch this is a computer, where another window having the focus is normal.
  if (!isTouch()) return watch;
  let blurTimer: ReturnType<typeof setTimeout> | undefined;
  addEventListener('blur', () => {
    clearTimeout(blurTimer);
    blurTimer = setTimeout(() => {
      watch.focus(false);
      onChange();
    }, BLUR_MS);
  });
  addEventListener('focus', () => {
    clearTimeout(blurTimer);
    watch.focus(true);
    onChange();
  });
  const view = window.visualViewport;
  const measure = (): void => {
    if (view) watch.resize(view.width * view.scale, view.height * view.scale);
  };
  measure();
  view?.addEventListener('resize', () => {
    measure();
    onChange();
  });
  return watch;
}

/** Hides the browser's bars, where the browser can. Only works during a tap or key press. */
export function goFullscreen(): void {
  if (!document.fullscreenEnabled || document.fullscreenElement || !isTouch()) return;
  document.documentElement.requestFullscreen({ navigationUI: 'hide' }).catch(() => {
    /* refused: the pads stay clear of the bars instead */
  });
}

interface GuardState {
  slapdashGuard?: boolean;
}

/**
 * Adds a history entry for the back button to use up. Call it from a tap: browsers skip entries
 * that a page adds by itself.
 */
export function guardBack(): void {
  if ((history.state as GuardState | null)?.slapdashGuard) return;
  history.pushState({ slapdashGuard: true } satisfies GuardState, '');
}
