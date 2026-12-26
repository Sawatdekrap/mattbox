import './netReport.css';
import { NET_MODE } from './mode';
import { BUILD_NAME, netLog, networkText } from './netLog';
import { SIGNALING, supportsWebRtc } from './peer';

/**
 * The "Connection log" button, and the dialog it opens with the log to copy. For players to send to
 * whoever is fixing the game, so it's quiet, and only on the game picker, join and lobby screens:
 * it goes inside each of those, and so never shows during a match.
 */

function about(): Record<string, string> {
  const server =
    NET_MODE === 'server'
      ? 'game server'
      : `peer to peer, signalling ${SIGNALING.host ?? 'PeerJS public server'}`;
  return {
    Made: `${new Date().toISOString()} (${Intl.DateTimeFormat().resolvedOptions().timeZone})`,
    Page: location.pathname,
    Build: BUILD_NAME,
    Mode: server,
    Network: networkText(),
    Browser: navigator.userAgent,
    Screen: `${innerWidth}x${innerHeight} at ${devicePixelRatio}x, touch points ${navigator.maxTouchPoints}`,
    Supports: `WebRTC ${supportsWebRtc() ? 'yes' : 'NO'}, secure page ${isSecureContext ? 'yes' : 'no'}`,
  };
}

/** Copies the box's text. Plain http pages have no clipboard API, so those use the old way. */
async function copy(box: HTMLTextAreaElement): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(box.value);
    return true;
  } catch {
    box.focus();
    box.setSelectionRange(0, box.value.length);
    return document.execCommand('copy');
  }
}

function openReport(button: HTMLElement): void {
  const dialog = document.createElement('dialog');
  dialog.className = 'net-report';
  dialog.setAttribute('aria-labelledby', 'netReportTitle');
  dialog.innerHTML = `
    <h2 id="netReportTitle">Connection log</h2>
    <p>Trouble connecting? Copy this and send it to whoever runs the game. It covers recent games in
      this browser too, and leaves out names and IP addresses.</p>
    <p class="net-report-last"></p>
    <textarea readonly spellcheck="false" aria-label="Connection log"></textarea>
    <div class="net-report-buttons">
      <button class="net-report-copy" type="button" autofocus>Copy log</button>
      <button class="net-report-close" type="button">Close</button>
    </div>`;
  const find = <T extends HTMLElement>(selector: string) => dialog.querySelector<T>(selector)!;

  const last = netLog.lastProblem();
  find('.net-report-last').textContent = last
    ? `Last problem, ${new Date(last[0]).toLocaleString()}: ${last[1]}`
    : 'No problems on record.';
  const box = find<HTMLTextAreaElement>('textarea');
  box.value = netLog.report(about());

  const copyButton = find('.net-report-copy');
  copyButton.addEventListener('click', () => {
    void copy(box).then(done => {
      copyButton.textContent = done ? 'Copied' : 'Select the text and copy it';
    });
  });
  find('.net-report-close').addEventListener('click', () => dialog.close());
  dialog.addEventListener('click', event => {
    if (event.target === dialog) dialog.close();
  });
  // The pages have their own keys and scrolling, such as Enter to start a match.
  dialog.addEventListener('keydown', event => event.stopPropagation());
  dialog.addEventListener('wheel', event => event.stopPropagation());

  // A match that starts takes this screen away, and the log with it.
  const watcher = new MutationObserver(() => {
    if (button.getClientRects().length === 0) dialog.close();
  });
  for (let parent = button.parentElement; parent; parent = parent.parentElement) {
    watcher.observe(parent, { attributes: true, attributeFilter: ['class', 'hidden'] });
  }
  dialog.addEventListener('close', () => {
    watcher.disconnect();
    dialog.remove();
  });
  document.body.append(dialog);
  dialog.showModal();
  box.setSelectionRange(0, 0);
  box.scrollTop = 0;
}

/** Adds the button to each of these places that this page has. */
export function addReportButton(places: string): void {
  for (const place of document.querySelectorAll(places)) {
    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'net-report-btn';
    button.textContent = 'Connection log';
    button.addEventListener('click', () => openReport(button));
    place.append(button);
  }
}
