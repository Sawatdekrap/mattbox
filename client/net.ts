/** A page at the app's root (or a URL for that root), which the socket URL resolves against. */
export type AppPage = Pick<Location, 'href' | 'protocol'>;

/**
 * Resolves the socket URL relative to the page, so it works at the site root and behind a path
 * prefix such as https://example.com/games/.
 */
export function gameSocketUrl(page: AppPage = window.location): string {
  const url = new URL('ws', page.href);
  url.protocol = page.protocol === 'https:' ? 'wss:' : 'ws:';
  url.search = '';
  return url.toString();
}
