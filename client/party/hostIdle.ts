import './hostIdle.css';

/** How long a big screen goes with no phones connected and nobody touching it before it pauses. */
export const IDLE_AFTER_MS = 10 * 60_000;

/**
 * Notices a big screen nobody is using. A phone being connected counts as use, however quiet it is:
 * people chat between matches, and a phone that slept couldn't get back in to a paused screen.
 */
export class IdleWatch {
  private lastUsed = Date.now();

  /** Someone touched the big screen, or a phone is connected or connecting. */
  used(): void {
    this.lastUsed = Date.now();
  }

  get isIdle(): boolean {
    return Date.now() - this.lastUsed >= IDLE_AFTER_MS;
  }
}

export interface IdleCover {
  /** Asks whether anyone's there, hiding the game's code, which doesn't work while paused. */
  ask(): void;
  /** The last try at reconnecting failed, and another is coming. */
  stillTrying(): void;
  hide(): void;
}

/** The cover over a paused big screen. Any click or key calls `onReturn`, once each time it asks. */
export function idleCover(onReturn: () => void): IdleCover {
  const cover = document.createElement('dialog');
  cover.className = 'idle-cover';
  const title = document.createElement('h2');
  const text = document.createElement('p');
  text.setAttribute('role', 'status');
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = "We're here";
  cover.append(title, text, button);
  document.body.append(cover);

  let asking = false;
  const comeBack = () => {
    if (!asking) return;
    asking = false;
    title.textContent = 'Welcome back';
    text.textContent = 'Getting your game code back…';
    button.hidden = true;
    onReturn();
  };
  cover.addEventListener('click', comeBack);
  // Escape would close it.
  cover.addEventListener('cancel', event => event.preventDefault());
  // Caught before the game's own shortcuts, so the key that wakes the screen doesn't start a match.
  addEventListener(
    'keydown',
    event => {
      if (!cover.open || event.metaKey || event.ctrlKey || event.altKey) return;
      event.preventDefault();
      event.stopImmediatePropagation();
      comeBack();
    },
    true
  );

  return {
    ask() {
      asking = true;
      title.textContent = 'Still there?';
      text.textContent = 'The game is paused. Click or press any key to let phones join again.';
      button.hidden = false;
      if (!cover.open) cover.showModal();
    },
    stillTrying() {
      text.textContent =
        "Can't reach the service that connects phones. Check this screen's internet connection. Still trying…";
    },
    hide() {
      asking = false;
      cover.close();
    },
  };
}
