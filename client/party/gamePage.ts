import { isPartyKind, PARTY_KINDS } from '../../src/game/protocol';
import type { PartyKind } from '../../src/game/protocol';

/**
 * Any game's join screen takes any game's code, but each game has its own page. These get a phone
 * from the page it typed the code on to the one that can play it.
 */

const folder = (url: string | URL): string => new URL('./', url).pathname;

/** The page for this kind of game with this code, or null if `here` is already it. */
export function otherGamePage(kind: string, code: string, here: string, appRoot: URL): URL | null {
  // A kind this build doesn't know: the big screen is newer, and the page reloads to catch up.
  if (!isPartyKind(kind)) return null;
  const page = new URL(PARTY_KINDS[kind].path, appRoot);
  if (folder(page) === folder(here)) return null;
  page.searchParams.set('code', code);
  return page;
}

/** Where each game's phone page keeps who its player is. */
const meKey = (kind: PartyKind): string => `${kind}.me`;

function loadMe(kind: PartyKind): Record<string, unknown> {
  const saved = JSON.parse(localStorage.getItem(meKey(kind)) ?? 'null') as unknown;
  return saved && typeof saved === 'object' ? { ...saved } : {};
}

/**
 * Gives the next game's page the name this page's player goes by, so that it joins without asking
 * again. What else that game remembers about them stays.
 */
export function carryName(to: PartyKind, here: string, appRoot: URL): void {
  try {
    const kinds = Object.keys(PARTY_KINDS) as PartyKind[];
    const from = kinds.find(
      kind => folder(new URL(PARTY_KINDS[kind].path, appRoot)) === folder(here)
    );
    const name = from && loadMe(from).name;
    if (typeof name !== 'string' || !name) return;
    localStorage.setItem(meKey(to), JSON.stringify({ ...loadMe(to), name }));
  } catch {
    // Storage is blocked or unreadable; the next page asks for a name.
  }
}
