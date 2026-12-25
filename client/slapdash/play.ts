/* A player's phone: join and hold to start, then lie on the table and be two pads for everyone. */
import type {
  Cell,
  MatchView,
  PadMessage,
  Phase,
  PlayerView,
  ResultsView,
  Settings,
  SlapdashServerMessage,
  StateMessage,
} from '../../src/game/slapdash/messages';
import { LOOKS, modeInfo, MODES } from '../../src/game/slapdash/shared';
import {
  $,
  $$,
  buzz,
  confetti,
  connect,
  esc,
  listNames,
  logoHTML,
  modeIconHTML,
  now,
  ordinal,
  partyCodeFromUrl,
  rememberCodeInUrl,
  replay,
  seconds,
  sound,
  tileHTML,
} from './common';
import { goFullscreen, guardBack, watchCover } from './guard';

/** What this phone remembers across reloads. `pid` is its private rejoin key. */
interface Me {
  pid?: string | null;
  name?: string;
  look?: number;
}

/** The latest state from the game. */
interface PhoneState {
  phase: Phase | null;
  players: PlayerView[];
  you: string | null;
  settings?: Settings;
  vip?: string | null;
  match?: MatchView;
  results?: ResultsView;
}

const store = {
  get(): Me {
    try {
      return (JSON.parse(localStorage.getItem('slapdash.me') ?? 'null') as Me | null) || {};
    } catch {
      return {};
    }
  },
  set(v: Me): void {
    try {
      localStorage.setItem('slapdash.me', JSON.stringify(v));
    } catch {
      /* storage unavailable; a reload will ask for a name again */
    }
  },
};

const NOBODY: PhoneState = { phase: null, players: [], you: null };
let me = store.get();
let S: PhoneState = NOBODY;
let editing = false;
// Why this phone is back on the join screen, kept until it joins again. The game follows a kick
// with a state update, which would otherwise clear the note straight away.
let removedNote: string | undefined;

let code: string | null = partyCodeFromUrl();
// Set up before connecting, as a new connection reports them.
const cover = watchCover(() => checkAwake());
/** What the game was last told: whether this phone can be a pad. */
let awake = true;
const suggestedName = (new URLSearchParams(location.search).get('name') || '').slice(0, 16);
const net = connect('player', {
  onMessage,
  onEntered(party) {
    code = party.code;
    rememberCodeInUrl(code);
    net.send({ t: 'hello', pid: me.pid, name: me.name, look: me.look });
    awake = isAwake();
    if (!awake) net.send({ t: 'awake', on: false });
  },
  onStatus: up => {
    $('#conn').hidden = up;
    if (!up) letGo();
  },
  onError(reason, text) {
    const wasPlaying = !!S.phase;
    code = null;
    rememberCodeInUrl(null);
    S = NOBODY;
    if (reason === 'party_full') return showJoin('That game is full.');
    if (reason === 'party_unreachable') return showJoin(text);
    showJoin(
      wasPlaying
        ? 'That game has ended. Enter a new code to join another.'
        : "There's no game with that code. Check the big screen."
    );
  },
  onFatal(message) {
    $('#conn').textContent = message;
    $('#conn').hidden = false;
  },
});
if (code) net.enter(code);
else showJoin();

function showScreen(id: string): void {
  $$('.screen').forEach(el => el.classList.toggle('active', el.id === `s-${id}`));
}

const mine = (): PlayerView | undefined => S.players.find(p => p.id === S.you);
const byId = (id: string): PlayerView | undefined => S.players.find(p => p.id === id);
const isVip = (): boolean => !!S.you && S.vip === S.you;

function onMessage(m: SlapdashServerMessage): void {
  switch (m.t) {
    case 'state':
      return applyState(m);
    case 'pad':
      return onPad(m);
    case 'right':
      return onRight(m.half, m.look);
    case 'you':
      me = { pid: m.pid, name: m.name, look: m.look };
      return store.set(me);
    case 'kicked':
      me.pid = null;
      store.set(me);
      S = { ...S, you: null };
      removedNote = 'The host removed you from the game. Join again whenever you like.';
      return showJoin(removedNote);
    default:
  }
}

function applyState(s: StateMessage): void {
  const before = S.phase;
  S = s;
  if (s.phase !== 'ready') letGo();
  if (s.phase !== 'play') clearPads();
  if (s.phase !== 'countdown') stopCountdown();
  checkAwake();
  const you = mine();
  // Changing your name waits if a match starts: the phone's needed on the table.
  if (s.phase !== 'lobby' && s.phase !== 'results') editing = false;
  if (!you || editing) return showJoin(you ? undefined : removedNote);
  if (s.phase !== 'lobby') void keepAwake();
  if (s.phase === 'lobby') showLobby(you);
  else if (s.phase === 'intro') showLook();
  else if (s.phase === 'ready') showReady(you, before);
  else if (s.phase === 'results') showResults(you, before);
  else if (!you.inMatch) showWait(you);
  else if (s.phase === 'countdown') showCountdown();
  else showPads();
}

// ---------------------------------------------------------------- staying awake

// A phone that locks takes its pads with it, so ask for the screen to stay on, and tell the game
// straight away when the page is hidden rather than leaving icons on a dark phone.
let wakeLock: WakeLockSentinel | null = null;
async function keepAwake(): Promise<void> {
  if (wakeLock || !('wakeLock' in navigator) || document.visibilityState !== 'visible') return;
  try {
    wakeLock = await navigator.wakeLock.request('screen');
    wakeLock.addEventListener('release', () => (wakeLock = null));
  } catch {
    /* not available over plain http, or refused to save battery */
  }
}

/** Something of the browser's, like the address bar, is over the pads. Only matters in play. */
const isCovered = (): boolean => S.phase === 'play' && cover.covered;
const isAwake = (): boolean => document.visibilityState === 'visible' && !isCovered();

/** Tells the game when this phone stops being any use as a pad, and when it's back. */
function checkAwake(): void {
  $('#padCover').hidden = !isCovered();
  const on = isAwake();
  if (on === awake) return;
  awake = on;
  if (!on) letGo();
  net.send({ t: 'awake', on });
  if (on && S.phase && S.phase !== 'lobby') void keepAwake();
}
document.addEventListener('visibilitychange', checkAwake);

// ---------------------------------------------------------------- keeping the browser out of the way

addEventListener(
  'pointerdown',
  e => {
    const wasCovered = isCovered();
    cover.touched();
    if (!wasCovered) return;
    // This tap only brings the phone back. What was lit under it has moved on.
    e.preventDefault();
    e.stopPropagation();
    checkAwake();
  },
  true
);

const inMatch = (): boolean => S.phase === 'ready' || S.phase === 'countdown' || S.phase === 'play';

/** The touch that pressed the hold button. It often lifts after the button has gone. */
let startTouch: number | null = null;
addEventListener('pointerup', e => {
  if (inMatch()) guardBack();
  if (e.pointerId !== startTouch) return;
  startTouch = null;
  goFullscreen();
});
addEventListener('popstate', () => {
  rememberCodeInUrl(code);
  if (inMatch()) guardBack();
});

// ---------------------------------------------------------------- join

$('#joinLogo').innerHTML = logoHTML();

function showJoin(note?: string): void {
  showScreen('join');
  $('#codeField').hidden = !!code;
  const name = $<HTMLInputElement>('#name');
  if (document.activeElement !== name) name.value = me.name || suggestedName;
  $('#joinNote').hidden = !note;
  $('#joinNote').textContent = note || '';
}

$('#joinForm').addEventListener('submit', e => {
  e.preventDefault();
  const codeInput = $<HTMLInputElement>('#code');
  const nameInput = $<HTMLInputElement>('#name');
  const typed = codeInput.value.toUpperCase().replace(/[^A-Z]/g, '');
  if (!code && typed.length !== 4) {
    showJoin('Enter the 4-letter code from the big screen.');
    return codeInput.focus();
  }
  const name = nameInput.value.trim();
  if (!name) return nameInput.focus();
  goFullscreen();
  me = { ...me, name };
  store.set(me);
  editing = false;
  removedNote = undefined;
  nameInput.blur();
  codeInput.blur();
  // Not in a game yet: enter it, and the hello on entering joins with this name.
  if (!code) return net.enter(typed);
  if (!net.send({ t: 'join', name, look: me.look })) {
    showJoin('Not connected yet. Try again in a sec.');
  }
});

$('#editMe').addEventListener('click', () => {
  editing = true;
  showJoin();
});

// ---------------------------------------------------------------- lobby

function showLobby(you: PlayerView): void {
  if (!S.settings) return;
  showScreen('lobby');
  $('#lobbyTile').innerHTML = tileHTML(you.look);
  $('#lobbyName').textContent = you.name;
  $('#lookName').textContent = `You're the ${LOOKS[you.look].name}`;
  const here = S.players.filter(p => p.connected).length;
  const others = here - 1;
  $('#lobbyStatus').textContent =
    others < 1
      ? 'Nobody else yet, so tell your friends to scan the code.'
      : `You're in with ${others} other ${others === 1 ? 'player' : 'players'}.`;
  const mode = modeInfo(S.settings.mode);
  $('#lobbyMode').innerHTML = `<b>${modeIconHTML(mode.id)}${esc(mode.label)}</b>${esc(mode.blurb)}`;
  $('#vipBox').hidden = !isVip();
  if (!isVip()) return;
  $('#modePicks').innerHTML = MODES.map(
    m =>
      `<button type="button" class="pick" role="radio" aria-checked="${m.id === mode.id}" data-v="${m.id}">${modeIconHTML(m.id)}${esc(m.label)}</button>`
  ).join('');
  const missing = mode.minPlayers - here;
  const start = $<HTMLButtonElement>('#vipStart');
  start.disabled = missing > 0;
  start.textContent =
    missing > 0 ? `Waiting for ${missing} more ${missing === 1 ? 'player' : 'players'}` : 'Start';
}

$('#modePicks').addEventListener('click', e => {
  const mode = MODES.find(
    m => m.id === (e.target as Element).closest<HTMLElement>('.pick')?.dataset.v
  );
  if (!mode) return;
  net.send({ t: 'settings', settings: { mode: mode.id } });
  sound.pop();
});
$('#vipStart').addEventListener('click', () => net.send({ t: 'start' }));
$('#vipAgain').addEventListener('click', () => settled() && net.send({ t: 'start' }));
$('#vipLobby').addEventListener('click', () => settled() && net.send({ t: 'lobby' }));
$('#skipIntro').addEventListener('click', () => net.send({ t: 'skip' }));
$('#readyBack').addEventListener('click', () => net.send({ t: 'lobby' }));

function showWait(you: PlayerView): void {
  showScreen('wait');
  $('#waitTile').innerHTML = tileHTML(you.look);
}

/** The big screen is showing how to play. */
function showLook(): void {
  if (!S.settings) return;
  showScreen('look');
  $('#lookTv').innerHTML = modeIconHTML(S.settings.mode);
  $('#skipIntro').hidden = !isVip();
}

// ---------------------------------------------------------------- hold to start

const holdBtn = $<HTMLButtonElement>('#holdBtn');
/** The touch holding the button, or 'key' for a keyboard or switch control. */
let holder: number | 'key' | null = null;

function setHold(by: number | 'key' | null): void {
  if ((holder === null) === (by === null)) return;
  holder = by;
  const on = holder !== null;
  net.send({ t: 'hold', on });
  renderHold();
  if (on) {
    sound.pop();
    buzz(20);
  }
}
const letGo = (): void => setHold(null);

function renderHold(): void {
  const on = holder !== null;
  holdBtn.classList.toggle('down', on);
  holdBtn.setAttribute('aria-pressed', String(on));
  $('#holdText').textContent = on ? 'Keep holding' : 'Hold to start';
}

holdBtn.addEventListener('pointerdown', e => {
  // Capture, so a thumb that slides off the button still counts.
  holdBtn.setPointerCapture(e.pointerId);
  startTouch = e.pointerId;
  setHold(e.pointerId);
});
for (const type of ['pointerup', 'pointercancel', 'lostpointercapture'] as const) {
  holdBtn.addEventListener(type, e => {
    if (e.pointerId === holder) letGo();
  });
}
holdBtn.addEventListener('keydown', e => {
  if (e.key === ' ' || e.key === 'Enter') setHold('key');
});
holdBtn.addEventListener('keyup', () => holder === 'key' && letGo());
holdBtn.addEventListener('blur', () => holder === 'key' && letGo());
// A long press would otherwise bring up iOS's magnifier or Android's menu, and drop the hold.
addEventListener('contextmenu', e => {
  if (S.phase) e.preventDefault();
});
for (const el of [holdBtn, $('#s-pads')]) {
  el.addEventListener('touchstart', e => e.preventDefault(), { passive: false });
}

function showReady(you: PlayerView, before: Phase | null): void {
  showScreen('ready');
  if (before === 'intro') {
    sound.pop();
    buzz([40, 60, 40]);
  }
  $('#holdTile').innerHTML = tileHTML(you.look);
  renderHold();
  // A reconnect forgets the hold, but the thumb may still be there.
  if (holder !== null && !you.holding) net.send({ t: 'hold', on: true });
  const here = S.players.filter(p => p.connected);
  const held = here.filter(p => p.holding).length;
  $('#holdCount').textContent =
    held === here.length ? 'Here we go…' : `${held} of ${here.length} phones held`;
  $('#readyBack').hidden = !isVip();
}

let countdownTimer: ReturnType<typeof setTimeout> | undefined;
let countShown = 0;
function stopCountdown(): void {
  clearTimeout(countdownTimer);
  countShown = 0;
}
function showCountdown(): void {
  const { match } = S;
  if (!match) return;
  showScreen('count');
  $('#countHow').textContent = modeInfo(match.mode).how;
  clearTimeout(countdownTimer);
  const left = Math.ceil((match.startsAt - now()) / 1000);
  if (left > 0 && left !== countShown) {
    countShown = left;
    $('#countNum').textContent = String(left);
    replay($('#countNum'), 'pop');
    buzz(15);
  }
  countdownTimer = setTimeout(showCountdown, 60);
}

// ---------------------------------------------------------------- the pads

interface Pad {
  el: HTMLElement;
  cell: Cell | null;
  /** When what's lit reached the screen. Taps are timed from here. */
  litAt: number;
}
const pads: Pad[] = $$('.pad').map(el => ({ el, cell: null, litAt: 0 }));
let press: PadMessage['press'] = false;
/** Lightings already tapped, so an update sent before the game heard doesn't bring one back. */
let tapped = new Set<number>();

const CROSS_LINES = 'M20 20 L80 80 M80 20 L20 80';
/** Edged in ink, so it shows on a red tile too. */
const CROSS = `<svg class="cross" viewBox="0 0 100 100"><path class="edge" d="${CROSS_LINES}"/><path d="${CROSS_LINES}"/></svg>`;

function clearPads(): void {
  press = false;
  tapped = new Set();
  for (const pad of pads) {
    pad.cell = null;
    pad.el.replaceChildren();
  }
}

function showPads(): void {
  showScreen('pads');
  const note = $('#padNote');
  note.hidden = S.match?.stage !== 'paused';
  note.textContent = 'Waiting for the other phones to come back';
}

function onPad(m: PadMessage): void {
  press = m.press;
  $('#pads').classList.toggle('whole', m.whole);
  const missed = m.cells.some(
    (cell, half) => cell?.kind === 'miss' && cell.n !== pads[half].cell?.n
  );
  pads.forEach((pad, half) => {
    const sent = m.cells[half];
    const cell = sent && !tapped.has(sent.n) ? sent : null;
    if (cell?.n === pad.cell?.n) return;
    pad.cell = cell;
    draw(pad);
  });
  if (missed) buzz([60, 40, 60]);
}

function draw(pad: Pad): void {
  const { cell, el } = pad;
  if (!cell) {
    el.querySelectorAll('.tile, .cross, .out-name').forEach(part => part.remove());
    return;
  }
  if (cell.kind === 'miss') {
    el.innerHTML = CROSS;
  } else if (cell.kind === 'out') {
    const name = S.players.find(p => p.look === cell.look)?.name;
    el.innerHTML =
      tileHTML(cell.look, cell.look, 'in') +
      CROSS +
      (name ? `<b class="out-name">${esc(name)} is out</b>` : '');
  } else {
    el.innerHTML = tileHTML(cell.look, cell.kind === 'fake' ? cell.tint : cell.look, 'in');
  }
  pad.litAt = performance.now();
  requestAnimationFrame(() => {
    if (pad.cell === cell) pad.litAt = performance.now();
  });
}

/** Adds an effect to a pad and takes it away again. */
function effect(pad: Pad, html: string, ms: number): void {
  const holder = document.createElement('template');
  holder.innerHTML = html;
  const el = holder.content.firstElementChild;
  if (!el) return;
  pad.el.append(el);
  setTimeout(() => el.remove(), ms);
}

$('#pads').addEventListener('pointerdown', e => {
  const index = pads.findIndex(pad => pad.el === e.target);
  const pad = pads[index];
  if (!pad || S.phase !== 'play') return;
  e.preventDefault();
  const { cell } = pad;
  const ms = Math.max(0, performance.now() - pad.litAt);
  if (press) {
    // Echo: the pad lights under the finger. The big screen plays its note, or a buzzer.
    net.send({ t: 'tap', half: index, n: cell?.n ?? 0, ms });
    effect(pad, tileHTML(null, null, 'in'), 220);
    buzz(12);
    return;
  }
  if (!cell || S.match?.mode === 'echo') return;
  if (cell.kind === 'fake') {
    replay(pad.el, 'shake');
    sound.bad();
    buzz([20, 40, 20]);
    return;
  }
  if (cell.kind !== 'icon' || cell.look === null) return;
  // Dark at once, without waiting for the game: it can only agree.
  net.send({ t: 'tap', half: index, n: cell.n, ms });
  tapped.add(cell.n);
  pad.cell = null;
  draw(pad);
  effect(pad, `<i class="splat" style="--c:${LOOKS[cell.look].color}"></i>`, 340);
  sound.slap(cell.look);
  buzz(15);
});

/** Echo: the right phone, so it shows whose icon was there. */
function onRight(half: 0 | 1, look: number): void {
  effect(pads[half], tileHTML(look, look, 'in'), 420);
}

// ---------------------------------------------------------------- results

function scoreText(r: ResultsView, score: number): string {
  if (r.mode === 'rush') return `${score} ${score === 1 ? 'tap' : 'taps'}`;
  if (r.mode === 'echo') return score ? `Longest run: ${score} hops` : 'No runs this time';
  return score ? `Fastest tap: ${seconds(score)}` : 'No taps this time';
}

/** The buttons come up under hands that are still slapping, so they wait a moment. */
const SETTLE_MS = 1500;
let resultsAt = 0;
const settled = (): boolean => performance.now() - resultsAt > SETTLE_MS;

function showResults(you: PlayerView, before: Phase | null): void {
  const r = S.results;
  if (!r) return;
  showScreen('results');
  const winners = r.winners.map(byId).filter(p => p !== undefined);
  const mineRow = r.standings.find(s => s.id === you.id);
  if (before !== 'results') resultsAt = performance.now();
  // Every phone fills with the winner, or winners: they're all still on the table.
  const takeover = !r.together && winners.length > 0;
  $('#s-results').classList.toggle('takeover', takeover);
  const tiles = $('#resTiles');
  const shown = takeover ? winners : [you];
  const html = shown.map(p => tileHTML(p.look)).join('');
  // Left alone when nothing changed, so a later update doesn't replay the entrance.
  if (before !== 'results' || tiles.childElementCount !== shown.length) tiles.innerHTML = html;
  tiles.style.setProperty('--cols', String(shown.length < 4 ? 1 : shown.length < 9 ? 2 : 4));
  const won = r.winners.includes(you.id) && !r.together;
  $('#resTitle').textContent = r.together
    ? r.standings.length > 1
      ? 'Nice teamwork'
      : 'Nice going'
    : winners.length === 0
      ? 'No winner this time'
      : winners.length > 3
        ? `${winners.length} players share it!`
        : winners.length > 1
          ? `${listNames(winners.map(p => p.name))} share it!`
          : `${winners[0].name} wins!`;
  $('#resMine').textContent = !mineRow
    ? "You're in for the next match"
    : r.together || won
      ? scoreText(r, mineRow.score)
      : `${you.name}: ${ordinal(mineRow.place)}. ${scoreText(r, mineRow.score)}`;
  $('#resVip').hidden = !isVip();
  $('#resWait').hidden = isVip();
  if (before !== 'results' && before !== null && won) {
    confetti(90);
    buzz([80, 60, 80, 60, 160]);
  }
}
