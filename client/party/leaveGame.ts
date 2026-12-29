import './leaveGame.css';

/** Most drops mend by themselves sooner than this, and fingers may still be playing. */
export const OFFER_AFTER_MS = 5000;

/**
 * The way out for a phone that has lost its big screen: a button on the "Reconnecting…" banner,
 * once it's been lost for a while. Returns what to call whenever the link goes up or down.
 */
export function leaveOffer(leave: () => void): (connected: boolean) => void {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'leave-game';
  button.textContent = 'Join another game';
  button.hidden = true;
  button.addEventListener('click', () => {
    // It takes 4 letters, so an old code left in it would block the new one.
    const typed = document.querySelector<HTMLInputElement>('#code');
    if (typed) typed.value = '';
    leave();
  });
  // Every game's phone page has this banner.
  document.querySelector('#conn')?.append(button);

  let timer: ReturnType<typeof setTimeout> | undefined;
  return connected => {
    if (connected) {
      clearTimeout(timer);
      timer = undefined;
      button.hidden = true;
    } else {
      // Every failed try says it's down again.
      timer ??= setTimeout(() => (button.hidden = false), OFFER_AFTER_MS);
    }
  };
}
