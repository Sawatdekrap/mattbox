import type { PartyConnection } from './connection';

/**
 * How a match ends and the next one begins, the same in every game (see docs/STYLE.md). The pages
 * bring the buttons and their looks; this gives them their behaviour.
 */

/** How long a button that takes two clicks waits for the second. */
export const ARMED_MS = 3000;
/** The VIP's results buttons come up under fingers that are still playing, so they wait a moment. */
export const SETTLE_MS = 1500;

type Net = Pick<PartyConnection, 'send' | 'end'>;

/** What a game with too few players is waiting for, or '' once it has enough. */
export function waitingFor(here: number, min = 1): string {
  const more = min - here;
  return more > 0 ? `Waiting for ${more} more ${more === 1 ? 'player' : 'players'}` : '';
}

/**
 * Makes a button that loses something take two clicks within 3 seconds. The second click must land
 * on the armed label, so nobody ends a game by accident. Returns a function that disarms it.
 */
export function twoClicks(btn: HTMLElement, armedLabel: string, act: () => void): () => void {
  const label = btn.textContent;
  let armed: ReturnType<typeof setTimeout> | undefined;
  const reset = (): void => {
    clearTimeout(armed);
    armed = undefined;
    btn.classList.remove('armed');
    btn.textContent = label;
  };
  btn.addEventListener('click', () => {
    if (armed !== undefined) {
      reset();
      act();
      return;
    }
    armed = setTimeout(reset, ARMED_MS);
    btn.classList.add('armed');
    btn.textContent = armedLabel;
  });
  return reset;
}

function showAgain(button: HTMLButtonElement, here: number, min: number): void {
  const waiting = waitingFor(here, min);
  button.disabled = waiting !== '';
  button.textContent = waiting || 'Play again';
}

const buttons = (selector: string): NodeListOf<HTMLButtonElement> =>
  document.querySelectorAll<HTMLButtonElement>(selector);

export interface HostControlsOptions {
  /** Whether the game is in its lobby or on its final results, when Enter starts a match. */
  betweenMatches(): boolean;
  /** Runs before a match starts, on the click or key press that starts it. */
  onStart?(): void;
  /** What Enter does the rest of the time. */
  onOtherEnter?(): void;
}

export interface HostControls {
  /** Call on every state of the final results: how many players are here, of how many it needs. */
  showResults(here: number, min?: number): void;
}

/**
 * The big screen's buttons: #startBtn and #againBtn start a match, .to-lobby goes back when nothing
 * would be lost, .stop-match abandons a match, and .end-game closes the game for everyone (every
 * page in it is told `party_not_found`).
 */
export function hostControls(net: Net, options: HostControlsOptions): HostControls {
  const start = (): void => {
    options.onStart?.();
    net.send({ t: 'start' });
  };
  const toLobby = (): void => void net.send({ t: 'lobby' });
  for (const btn of buttons('#startBtn, #againBtn')) btn.addEventListener('click', start);
  for (const btn of buttons('.to-lobby')) btn.addEventListener('click', toLobby);
  for (const btn of buttons('.stop-match')) twoClicks(btn, 'Click again to stop', toLobby);
  for (const btn of buttons('.end-game')) {
    twoClicks(btn, 'Click again to end the game', () => void net.end());
  }
  addEventListener('keydown', e => {
    // A held key mustn't start a match and then act on it too.
    if (e.key !== 'Enter' || e.repeat) return;
    if (e.target instanceof Element && e.target.closest('button, input')) return;
    if (options.betweenMatches()) start();
    else options.onOtherEnter?.();
  });
  const again = document.querySelector<HTMLButtonElement>('#againBtn')!;
  return { showResults: (here, min = 1) => showAgain(again, here, min) };
}

export interface PhoneResults {
  /** Whether this phone is the VIP's, which gets the buttons. The others get a line instead. */
  vip: boolean;
  /** Whether the results have only just come up. */
  entered: boolean;
  here: number;
  min?: number;
}

/**
 * The phone's results: the VIP's #vipAgain and #vipLobby in #resVip, or #resWait for everyone else.
 * Returns what to call on every state of the final results.
 */
export function phoneControls(net: Net, onStart?: () => void): (results: PhoneResults) => void {
  const again = document.querySelector<HTMLButtonElement>('#vipAgain')!;
  const lobby = document.querySelector<HTMLElement>('#vipLobby')!;
  const box = document.querySelector<HTMLElement>('#resVip')!;
  const wait = document.querySelector<HTMLElement>('#resWait')!;
  let shownAt = -Infinity;
  const settled = (): boolean => performance.now() - shownAt > SETTLE_MS;
  again.addEventListener('click', () => {
    if (!settled()) return;
    onStart?.();
    net.send({ t: 'start' });
  });
  lobby.addEventListener('click', () => {
    if (settled()) net.send({ t: 'lobby' });
  });
  return ({ vip, entered, here, min = 1 }) => {
    if (vip && (entered || box.hidden)) shownAt = performance.now();
    box.hidden = !vip;
    wait.hidden = vip;
    showAgain(again, here, min);
  };
}
