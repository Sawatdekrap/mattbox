/**
 * Which build of the site a page is from, and whether a newer one has been published.
 *
 * `vite build` stamps every page with a `<meta name="build">` (vite.config.mts): the time it was
 * built, then the commit, so a later build sorts after an earlier one. To look for a newer build, a
 * page fetches its own address again and reads the stamp. That also refreshes the browser's copy, so
 * the reload that follows gets the page that was just seen. The dev server doesn't stamp pages, so
 * nothing here does anything there.
 */

/** The build stamp in a page's HTML. */
export function buildIn(html: string): string | null {
  return /<meta name="build" content="([^"]+)"/.exec(html)?.[1] ?? null;
}

/** This page's own build, or null if it has no stamp. */
export const BUILD: string | null =
  globalThis.document?.querySelector<HTMLMetaElement>('meta[name="build"]')?.content || null;

/** The commit this page was built from. The dev server says so too, unlike `build`. */
export const COMMIT: string | null =
  globalThis.document?.querySelector<HTMLMetaElement>('meta[name="commit"]')?.content || null;

/** True when `other` is a later build than `own`. False when either has no stamp. */
export function isNewer(other: unknown, own: string | null = BUILD): other is string {
  return typeof other === 'string' && own !== null && other > own;
}

const FETCH_TIMEOUT_MS = 5000;

/** The published build, if it's newer than this page. null if not, or if the site can't be reached. */
export async function findNewerBuild(): Promise<string | null> {
  if (!BUILD) return null;
  try {
    const response = await fetch(location.href, {
      cache: 'no-cache',
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    const published = response.ok ? buildIn(await response.text()) : null;
    return isNewer(published) ? published : null;
  } catch {
    // Offline or slow: carry on with the page we have.
    return null;
  }
}

const TRIED_KEY = 'party.reloadedFor';

/**
 * Reloads the page to get `build`, at most once per tab for each build, so a page that somehow comes
 * back old can't reload for ever. Returns false if it isn't reloading.
 */
export function reloadOnceFor(build: string): boolean {
  try {
    if (sessionStorage.getItem(TRIED_KEY) === build) return false;
    sessionStorage.setItem(TRIED_KEY, build);
  } catch {
    // Storage is blocked, so there's no way to know whether this has been tried.
    return false;
  }
  location.reload();
  return true;
}

/** Reloads the page if a newer build is published. Resolves to whether it's reloading. */
export async function reloadIfOutdated(): Promise<boolean> {
  const build = await findNewerBuild();
  return build !== null && reloadOnceFor(build);
}
