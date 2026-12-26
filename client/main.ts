import '@fontsource/baloo-2/latin-600.css';
import '@fontsource/baloo-2/latin-800.css';
import '@fontsource/bagel-fat-one/latin-400.css';
import './landing.css';
import {
  CLOSE_SERVER_FULL,
  normalizePartyCode,
  PARTY_CODE_LENGTH,
  PARTY_KINDS,
} from '../src/game/protocol';
import type { PartyKind, PartyKindInfo, ServerMessage } from '../src/game/protocol';
import { GAME_CARDS } from './games';
import { scatterDrift } from './decor';
import { createJackInTheBox } from './jackInTheBox';
import { LandingAudio } from './landingAudio';
import { NET_MODE } from './party/mode';
import { netLog } from './party/netLog';
import { addReportButton } from './party/netReport';
import { peerOpener } from './party/peer';
import { CLOSE_NOT_FOUND, closeText, webSocketOpener } from './party/socket';

/**
 * Mattbox's landing page. The big screen picks a game by turning through them (arrows, arrow keys,
 * a swipe or the scroll wheel), and Start makes this tab that game's big screen. Each turn shuts the
 * jack-in-the-box and winds it; once a game has stayed picked for OPEN_AFTER_MS, the box springs
 * open with that game's jack. A phone types a code and goes to that game's player page. There's no
 * list of running games: you join by code, or by the big screen's QR code, which skips this page.
 *
 * Round the edges: How to play (with the Wi-Fi rules), sound on or off, and full screen.
 */

/** How long a game has to stay picked before its box springs open. */
const OPEN_AFTER_MS = 1000;
const PICK_KEY = 'mattbox:game';

// The page starts hidden (see the <style> in index.html) so it doesn't paint before its fonts.
const FONT_WAIT_MS = 1500;
void Promise.race([
  Promise.all(
    ['600 1em "Baloo 2"', '800 1em "Baloo 2"', '1em "Bagel Fat One"'].map(font =>
      document.fonts.load(font)
    )
  ).catch(() => {
    // A font that won't load just leaves its fallback.
  }),
  new Promise(resolve => setTimeout(resolve, FONT_WAIT_MS)),
]).then(() => document.documentElement.classList.add('ready'));

scatterDrift(element('drift'));
addReportButton('.join');

// ---------------------------------------------------------------- sound

const sound = new LandingAudio();
const soundButton = element<HTMLButtonElement>('sound-button');
const soundLabel = element<HTMLElement>('sound-label');

function renderSound(): void {
  const waiting = !sound.running && !sound.muted;
  const label = waiting ? 'Click for sound' : sound.muted ? 'Muted' : 'Sound on';
  soundLabel.textContent = label;
  // Phones show only the icon, so the words go in the button's name too.
  soundButton.setAttribute('aria-label', label);
  soundButton.classList.toggle('waiting', waiting);
  soundButton.classList.toggle('muted', sound.muted);
  soundButton.setAttribute('aria-pressed', String(!sound.muted && sound.running));
}
soundButton.addEventListener('click', () => {
  if (sound.running) sound.setMuted(!sound.muted);
  sound.unlock();
  setTimeout(renderSound, 150);
});
// Browsers only start sound from a tap, click or key, so the first one anywhere turns it on.
const wake = (event: Event) => {
  if (event.target === soundButton || soundButton.contains(event.target as Node)) return;
  sound.unlock();
  setTimeout(renderSound, 150);
};
addEventListener('pointerdown', wake);
addEventListener('keydown', wake);
renderSound();

// ---------------------------------------------------------------- picking a game

const KINDS = Object.keys(PARTY_KINDS) as PartyKind[];
const slot = element<HTMLDivElement>('slot');
const info = element<HTMLElement>('info');
const gameName = element<HTMLElement>('game-name');
const gameBlurb = element<HTMLElement>('game-blurb');
const gamePlayers = element<HTMLElement>('game-players');
const start = element<HTMLButtonElement>('start');
const dots = element<HTMLElement>('dots');
const help = element<HTMLDialogElement>('help');

let picked = savedPick();
const box = createJackInTheBox();
slot.append(box.element);
let openTimer: ReturnType<typeof setTimeout> | undefined;

// A dot for each game, to show how many there are and which one's picked, and to jump to one.
const dotButtons = KINDS.map((kind, index) => {
  const dot = document.createElement('button');
  dot.type = 'button';
  dot.className = 'dot';
  dot.setAttribute('aria-label', PARTY_KINDS[kind].label);
  dot.addEventListener('click', () => {
    if (index !== picked) pick(index, index > picked ? 1 : -1);
  });
  dots.append(dot);
  return dot;
});

show(0);

element('prev').addEventListener('click', () => turn(-1));
element('next').addEventListener('click', () => turn(1));
start.addEventListener('click', startPicked);
// Clicking a closed box springs it now.
let swiped = false;
slot.addEventListener('click', () => {
  if (swiped) {
    swiped = false;
    return;
  }
  clearTimeout(openTimer);
  springOpen();
});

document.addEventListener('keydown', event => {
  if (event.target instanceof HTMLInputElement || help.open) return;
  if (event.altKey || event.ctrlKey || event.metaKey) return;
  if (event.key === 'ArrowLeft') turn(-1);
  else if (event.key === 'ArrowRight') turn(1);
  else if (event.key === 'Enter' && !(event.target instanceof HTMLButtonElement)) startPicked();
  else return;
  event.preventDefault();
});

// A swipe across the box turns it too.
let swipeFrom: number | null = null;
slot.addEventListener('pointerdown', event => {
  swipeFrom = event.clientX;
});
slot.addEventListener('pointerup', event => {
  if (swipeFrom === null) return;
  const dx = event.clientX - swipeFrom;
  swipeFrom = null;
  swiped = Math.abs(dx) > 40;
  if (swiped) turn(dx < 0 ? 1 : -1);
});
slot.addEventListener('pointercancel', () => {
  swipeFrom = null;
});

// So does the scroll wheel or a trackpad: one turn per flick.
const WHEEL_STEP = 40;
const WHEEL_QUIET_MS = 220;
let wheelTotal = 0;
let wheelTurned = false;
let wheelQuiet: ReturnType<typeof setTimeout> | undefined;
window.addEventListener(
  'wheel',
  event => {
    event.preventDefault();
    if (help.open) return;
    clearTimeout(wheelQuiet);
    wheelQuiet = setTimeout(() => {
      wheelTotal = 0;
      wheelTurned = false;
    }, WHEEL_QUIET_MS);
    if (wheelTurned) return;
    wheelTotal += Math.abs(event.deltaX) > Math.abs(event.deltaY) ? event.deltaX : event.deltaY;
    if (Math.abs(wheelTotal) < WHEEL_STEP) return;
    wheelTurned = true;
    turn(wheelTotal > 0 ? 1 : -1);
  },
  { passive: false }
);

function turn(direction: 1 | -1): void {
  pick((picked + direction + KINDS.length) % KINDS.length, direction);
}

function pick(index: number, direction: 1 | -1): void {
  picked = index;
  try {
    localStorage.setItem(PICK_KEY, KINDS[picked]);
  } catch {
    // Storage unavailable (private window): the pick just isn't remembered.
  }
  show(direction);
}

/** Shows the picked game: shuts and winds the box with its jack inside, and swaps the words. */
function show(direction: -1 | 0 | 1): void {
  const kind = KINDS[picked];
  clearTimeout(openTimer);
  if (box.wind(kind)) sound.slam();
  sound.startWhirr();
  openTimer = setTimeout(springOpen, OPEN_AFTER_MS);
  dotButtons.forEach((dot, index) => {
    dot.classList.toggle('on', index === picked);
    dot.setAttribute('aria-current', String(index === picked));
  });

  const { label, minPlayers = 1, maxPlayers }: PartyKindInfo = PARTY_KINDS[kind];
  info.className = `info ${kind}`;
  gameName.textContent = label;
  gameBlurb.textContent = GAME_CARDS[kind].blurb;
  gamePlayers.textContent = `${minPlayers}–${maxPlayers}`;
  gamePlayers.setAttribute('aria-label', `${minPlayers} to ${maxPlayers} players`);
  start.textContent = `Start ${label}`;
  if (direction !== 0) {
    void info.offsetWidth; // Restart the pop.
    info.classList.add('swap');
  }
}

function springOpen(): void {
  sound.stopWhirr();
  if (box.open()) sound.pop();
}

function startPicked(): void {
  openPage(`${PARTY_KINDS[KINDS[picked]].path}host.html`, {});
}

function savedPick(): number {
  try {
    const index = KINDS.indexOf(localStorage.getItem(PICK_KEY) as PartyKind);
    return Math.max(index, 0);
  } catch {
    return 0;
  }
}

// ---------------------------------------------------------------- how to play

element('help-button').addEventListener('click', () => help.showModal());
// A click on the dim backdrop (the dialog itself, outside its content) closes it.
help.addEventListener('click', event => {
  if (event.target === help) help.close();
});
element('help-wifi').textContent =
  NET_MODE === 'p2p'
    ? "Phones connect straight to this screen. It works best with everyone on the same Wi-Fi as it. Friends elsewhere can often join with the code too, but some networks won't let them through."
    : "Phones connect through this game's server, so everyone needs to be able to reach it: usually the same Wi-Fi as this screen.";
element('help-trouble').textContent =
  "Can't join? Some guest, hotel and office Wi-Fi stops devices talking to each other. Turn on a phone's hotspot and put this computer and everyone's phones on it instead.";

// ---------------------------------------------------------------- full screen

const fullscreenButton = element<HTMLButtonElement>('fullscreen-button');
// iPhones can't put a page in full screen, so the button only shows where it works.
fullscreenButton.hidden = !document.fullscreenEnabled;
fullscreenButton.addEventListener('click', () => {
  const done = document.fullscreenElement
    ? document.exitFullscreen()
    : document.documentElement.requestFullscreen();
  done.catch(() => {
    // Refused (an iframe, a browser setting): the button just does nothing.
  });
});
document.addEventListener('fullscreenchange', () => {
  const on = document.fullscreenElement !== null;
  fullscreenButton.classList.toggle('on', on);
  fullscreenButton.setAttribute('aria-label', on ? 'Leave full screen' : 'Full screen');
});

// ---------------------------------------------------------------- joining by code

const joinForm = element<HTMLFormElement>('join-form');
const joinCode = element<HTMLInputElement>('join-code');
const joinButton = element<HTMLButtonElement>('join-button');
const joinStatus = element<HTMLElement>('join-status');

joinCode.addEventListener('input', () => {
  joinCode.value = normalizePartyCode(joinCode.value).slice(0, PARTY_CODE_LENGTH);
  if (joinStatus.classList.contains('bad')) setStatus('');
});

let finding = false;
joinForm.addEventListener('submit', event => {
  event.preventDefault();
  if (finding) return;
  const code = normalizePartyCode(joinCode.value);
  if (code.length !== PARTY_CODE_LENGTH) {
    fail('Type the 4-letter code from the big screen.');
    return;
  }
  setFinding(true);
  setStatus('Finding that game…');
  netLog.info(`looking for game ${code}`);
  findGame(code).then(
    kind => {
      netLog.info(`${code} is a ${kind} game`);
      openPage(PARTY_KINDS[kind].path, { code });
    },
    (error: Error) => {
      netLog.problem(`couldn't join ${code}: ${error.message}`);
      setFinding(false);
      fail(error.message);
    }
  );
});

// Coming back with the browser's Back button can restore the page as it was left: mid-search.
window.addEventListener('pageshow', event => {
  if (!event.persisted) return;
  setFinding(false);
  setStatus('');
});

function setFinding(on: boolean): void {
  finding = on;
  joinButton.disabled = on;
  joinCode.readOnly = on;
}

function setStatus(text: string, bad = false): void {
  joinStatus.textContent = text;
  joinStatus.classList.toggle('bad', bad);
}

function fail(text: string): void {
  setStatus(text, true);
  joinForm.classList.remove('shake');
  void joinForm.offsetWidth; // Restart the shake.
  joinForm.classList.add('shake');
  navigator.vibrate?.(120);
  joinCode.focus();
}

/** Asks the game with this code which kind it is: its big screen peer to peer, or the server. */
function findGame(code: string): Promise<PartyKind> {
  const p2p = NET_MODE === 'p2p';
  const opener = p2p ? peerOpener() : webSocketOpener(new URL('./', globalThis.location.href));
  const target = opener.target(code) ?? code;
  return new Promise((resolve, reject) => {
    const socket = opener.open(target, {
      open: () => {},
      message: text => {
        const message = JSON.parse(text) as ServerMessage;
        if (message.type !== 'games') return;
        socket.close();
        const party = message.parties.find(each => each.code === code);
        if (party) resolve(party.kind);
        else
          reject(
            new Error(
              p2p
                ? 'That game has ended. Check the code on the big screen.'
                : "There's no game with that code. Check the big screen."
            )
          );
      },
      close: closeCode => {
        netLog.problem(`${code}: ${closeText(closeCode)}`);
        reject(
          new Error(
            closeCode === CLOSE_NOT_FOUND
              ? "There's no game with that code. Check the big screen."
              : closeCode === CLOSE_SERVER_FULL
                ? 'The game server is full. Try again in a minute.'
                : p2p
                  ? "Can't reach that game's big screen. Join the same Wi-Fi as the big screen and try again."
                  : "Can't reach the game server. Check your connection and try again."
          )
        );
      },
    });
  });
}

// ---------------------------------------------------------------- helpers

function openPage(path: string, params: Record<string, string>): void {
  const url = new URL(path, globalThis.location.href);
  for (const [key, value] of Object.entries(params)) if (value) url.searchParams.set(key, value);
  globalThis.location.assign(url);
}

function element<T extends HTMLElement>(id: string): T {
  const found = document.querySelector<T>(`#${id}`);
  if (!found) throw new Error(`#${id} is missing from index.html`);
  return found;
}
