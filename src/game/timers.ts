// Timer helpers for the game rules, which run in Node (the server) and in browsers (a big screen).

/**
 * Lets Node exit with this timer still pending, as Node's `timer.unref()` does. Browser timers are
 * plain numbers with nothing to unref.
 */
export function unref(timer: ReturnType<typeof setTimeout> | undefined): void {
  if (typeof timer === 'object' && timer !== null && 'unref' in timer) timer.unref();
}
