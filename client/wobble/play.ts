/* Player controller, for a phone or a desktop browser: join, drag words, follow the reveal. */
import type {
  Phase,
  PlayerView,
  ResultsView,
  RevealView,
  RoundView,
  Settings,
  StateMessage,
  WobbleServerMessage,
  WordResult,
  WordResultMessage,
  YouView,
} from '../../src/game/wobble/messages';
import { AVATARS, points, SCORING_MODES } from '../../src/game/wobble/shared';
import {
  $,
  $$,
  adjacent,
  avatarHTML,
  boardMetrics,
  buildBoard,
  buzz,
  confetti,
  connect,
  drawPath,
  esc,
  fitBoard,
  fmtDuration,
  fmtTime,
  lenName,
  logoHTML,
  now,
  ordinal,
  partyCodeFromUrl,
  reducedMotion,
  reflow,
  rememberCodeInUrl,
  setLetters,
  sound,
} from './common';
import { phoneControls } from '../party/matchControls';

const PLAY_PHASES: readonly (Phase | null)[] = ['countdown', 'playing', 'timesup'];

/** What this phone remembers across reloads. `pid` is its private rejoin key. */
interface Me {
  pid?: string | null;
  name?: string;
  avatar?: string;
}

/** The latest state from the game. Fields stay from earlier states until a new one replaces them. */
interface PhoneState {
  phase: Phase | null;
  players: PlayerView[];
  you: YouView | null;
  settings?: Settings;
  vip?: string | null;
  round?: RoundView;
  myWords?: string[];
  reveal?: RevealView;
  results?: ResultsView;
}

const store = {
  get(): Me {
    try {
      return (JSON.parse(localStorage.getItem('wobble.me') ?? 'null') as Me | null) || {};
    } catch {
      return {};
    }
  },
  set(v: Me): void {
    try {
      localStorage.setItem('wobble.me', JSON.stringify(v));
    } catch {
      /* storage unavailable; a reload will ask for a name again */
    }
  },
};

let me = store.get(); // { pid, name, avatar } remembered across reloads
let S: PhoneState = { phase: null, players: [], you: null };
let editing = false;
// Why this phone is back on the join screen, kept until it joins again. The game follows a kick
// with a state update, which would otherwise clear the note straight away.
let removedNote: string | undefined;
let chosen =
  me.avatar && AVATARS.includes(me.avatar)
    ? me.avatar
    : AVATARS[Math.floor(Math.random() * AVATARS.length)];

// The game to join: from the QR code's link, or typed in on the join screen.
let code: string | null = partyCodeFromUrl();
// A name passed in the link (?name=), a suggestion for players who haven't played before.
const suggestedName = (new URLSearchParams(location.search).get('name') || '').slice(0, 16);
const net = connect('player', {
  onMessage,
  onEntered(party) {
    code = party.code;
    rememberCodeInUrl(code);
    $('#lobbyCode').textContent = code;
    net.send({ t: 'hello', role: 'player', pid: me.pid, name: me.name, avatar: me.avatar });
  },
  onStatus: up => {
    $('#conn').hidden = up;
  },
  onError(reason, text) {
    const wasPlaying = !!S.phase;
    code = null;
    rememberCodeInUrl(null);
    S = { phase: null, players: [], you: null };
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

function onMessage(m: WobbleServerMessage): void {
  switch (m.t) {
    case 'state':
      return applyState(m);
    case 'you':
      me = { pid: m.pid, name: m.name, avatar: m.avatar };
      return store.set(me);
    case 'word':
      return onWordResult(m);
    case 'reveal':
      return onReveal(m, false);
    case 'kicked':
      me.pid = null;
      store.set(me);
      S.you = null;
      removedNote = 'The host removed you from the game. Join again whenever you like.';
      return showJoin(removedNote);
    default:
  }
}

function applyState(s: StateMessage): void {
  const prev = S.phase;
  S = { ...S, ...s, you: s.you || null };
  if (!S.you || editing) return showJoin(S.you ? undefined : removedNote);
  if (s.phase === 'lobby') showLobby();
  else if (PLAY_PHASES.includes(s.phase)) showPlay(prev);
  else if (s.phase === 'reveal') onReveal(s.reveal, true);
  else if (s.phase === 'results') showResults(prev);
}

// ---------------------------------------------------------------- join

$('#joinLogo').innerHTML = logoHTML();

function renderAvatars(): void {
  $('#avatars').innerHTML = AVATARS.map(
    a =>
      `<button type="button" role="radio" aria-checked="${a === chosen}" aria-label="${a}">${a}</button>`
  ).join('');
}
$('#avatars').addEventListener('click', e => {
  const b = (e.target as Element).closest('button');
  if (!b) return;
  chosen = b.textContent || chosen;
  renderAvatars();
  sound.pop();
});

function showJoin(note?: string): void {
  showScreen('join');
  $('#codeField').hidden = !!code;
  const name = $<HTMLInputElement>('#name');
  if (document.activeElement !== name) name.value = me.name || suggestedName;
  renderAvatars();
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
  sound.unlock();
  me = { ...me, name, avatar: chosen };
  store.set(me);
  editing = false;
  removedNote = undefined;
  nameInput.blur();
  codeInput.blur();
  // Not in a game yet: enter it, and the hello on entering joins with this name.
  if (!code) return net.enter(typed);
  if (!net.send({ t: 'join', name, avatar: chosen })) {
    showJoin('Not connected yet. Try again in a sec.');
  }
});

$('#editMe').addEventListener('click', () => {
  editing = true;
  showJoin();
});

// ---------------------------------------------------------------- lobby

function rulesHTML(st: Settings): string {
  return [
    `${st.size}×${st.size} board`,
    fmtDuration(st.duration),
    `Words of ${st.minLen}+ letters`,
    SCORING_MODES.find(mode => mode.id === st.scoring)?.rule ?? '',
  ]
    .map(r => `<li>${esc(r)}</li>`)
    .join('');
}

function showLobby(): void {
  const you = S.you;
  if (!you || !S.settings) return;
  showScreen('lobby');
  $('#lobbyAvatar').innerHTML = avatarHTML(you);
  $('#lobbyName').textContent = you.name;
  $('#lobbyRules').innerHTML = rulesHTML(S.settings);
  $('#lobbyPlayers').innerHTML = S.players
    .map(p =>
      avatarHTML(p, p.connected ? '' : 'away').replace(
        '<span class',
        `<span title="${esc(p.name)}" class`
      )
    )
    .join('');
  const others = S.players.filter(p => p.id !== you.id && p.connected).length;
  $('#lobbyStatus').textContent =
    others === 0
      ? "You're in. Nobody else yet, so tell your friends to scan the code."
      : `You're in with ${others} other ${others === 1 ? 'player' : 'players'}.`;
  $('#vipBox').hidden = S.vip !== you.id;
}

$('#vipStart').addEventListener('click', () => net.send({ t: 'start' }));
const showControls = phoneControls(net);

// ---------------------------------------------------------------- play

const board = $('#board');
const wrap = $('#boardWrap');
const playScreen = $('#s-play');
const curWord = $('#curWord');
const curMsg = $('#curMsg');
const foundEl = $('#found');

interface Point {
  x: number;
  y: number;
}

interface PlayView {
  /** The round on the board, by its start time. */
  key: number | null;
  n: number;
  /** Tile size in px. */
  t: number;
  tiles: string[] | null;
  dice: HTMLElement[];
  /** Word -> points. */
  words: Map<string, number>;
  score: number;
  live: boolean;
  drag: { id: number; path: number[]; last: Point } | null;
  pinch: { d0: number; s0: number; lx: number; ly: number } | null;
  /** Words sent and waiting for a verdict, by seq. */
  pending: Map<number, { path: number[]; word: string }>;
  seq: number;
  zoomable: boolean;
  wordsOpen: boolean;
  lastCount: number;
  clockTxt: string;
  ticking: boolean;
  /** The board's unscaled size. */
  bw: number;
  bh: number;
}

const P: PlayView = {
  key: null,
  n: 0,
  t: 40,
  tiles: null,
  dice: [],
  words: new Map(),
  score: 0,
  live: false,
  drag: null,
  pinch: null,
  pending: new Map(),
  seq: 0,
  zoomable: false,
  wordsOpen: false,
  lastCount: 0,
  clockTxt: '',
  ticking: false,
  bw: 0,
  bh: 0,
};
const view = { s: 1, x: 0, y: 0 };
const pointers = new Map<number, Point>();
// A desktop browser: drag words with the mouse and zoom big boards with the scroll wheel.
const mouseFirst = matchMedia('(hover: hover) and (pointer: fine)').matches;

function inkFor(hex: string): string {
  const v = parseInt(hex.slice(1), 16);
  const lum = (0.299 * (v >> 16) + 0.587 * ((v >> 8) & 255) + 0.114 * (v & 255)) / 255;
  return lum > 0.72 ? '#1d1b3a' : '#fff';
}

function showPlay(prev: Phase | null): void {
  const r = S.round;
  const you = S.you;
  if (!r || !you) return;
  showScreen('play');
  board.style.setProperty('--pc', you.color);
  board.style.setProperty('--pc-ink', inkFor(you.color));
  $('#hudAvatar').innerHTML = avatarHTML(you);

  if (P.key !== r.startsAt) {
    P.key = r.startsAt;
    P.n = r.size;
    P.tiles = null;
    P.words = new Map();
    P.score = 0;
    P.lastCount = 0;
    P.drag = null;
    P.pending.clear();
    view.s = 1;
    P.dice = buildBoard(board, r.size, null);
    board.classList.remove('slump', 'rattle');
    $('#overlay').innerHTML = '';
    setBubble('', '');
    setWordsOpen(false);
    requestAnimationFrame(layout);
  }
  // After a reconnect the server tells us what we already found.
  for (const w of S.myWords || []) {
    if (!P.words.has(w)) P.words.set(w, points(w.length));
  }
  P.score = [...P.words.values()].reduce((a, b) => a + b, 0);
  renderFound();
  updateHud(false);

  if (S.phase === 'countdown') {
    P.live = false;
    if (!reducedMotion) board.classList.add('rattle');
  } else {
    board.classList.remove('rattle');
    if (!P.tiles && r.tiles) {
      P.tiles = r.tiles;
      setLetters(P.dice, r.tiles, prev === 'countdown');
      if (prev === 'countdown') {
        overlay('Go!', 650);
        sound.go();
        buzz(40);
      }
    }
  }
  if (S.phase === 'playing') {
    P.live = true;
    wrap.classList.remove('locked');
    void keepAwake();
  }
  if (S.phase === 'timesup') {
    P.live = false;
    cancelDrag();
    wrap.classList.add('locked');
    if (prev === 'playing') {
      board.classList.add('slump');
      overlay("Time's up!", 0, 'words');
      sound.buzzer();
      buzz([80, 60, 80]);
    }
  }
  if (!P.ticking) {
    P.ticking = true;
    requestAnimationFrame(tick);
  }
}

function tick(): void {
  const r = S.round;
  if (!PLAY_PHASES.includes(S.phase) || !r) {
    P.ticking = false;
    return;
  }
  const time = now();
  if (S.phase === 'countdown') {
    const n = Math.ceil((r.startsAt - time) / 1000);
    if (n !== P.lastCount && n > 0 && n <= 3) {
      P.lastCount = n;
      overlay(String(n));
      sound.count();
    }
  }
  const total = r.duration * 1000;
  const left =
    S.phase === 'countdown' ? total : S.phase === 'timesup' ? 0 : Math.max(0, r.endsAt - time);
  $('#timeFill').style.transform = `scaleX(${left / total})`;
  const txt = fmtTime(left);
  if (txt !== P.clockTxt) {
    P.clockTxt = txt;
    $('#hudClock').textContent = txt;
  }
  playScreen.classList.toggle('hurry', S.phase === 'playing' && left <= 10_000);
  requestAnimationFrame(tick);
}

let overlayTimer: ReturnType<typeof setTimeout> | undefined;
function overlay(text: string, ms?: number, cls = ''): void {
  const el = $('#overlay');
  clearTimeout(overlayTimer);
  el.innerHTML = `<div class="big ${cls}">${esc(text)}</div>`;
  if (ms) {
    overlayTimer = setTimeout(() => {
      el.firstElementChild?.classList.add('out');
      overlayTimer = setTimeout(() => (el.innerHTML = ''), 350);
    }, ms);
  }
}

let wakeLock: WakeLockSentinel | null = null;
async function keepAwake(): Promise<void> {
  try {
    if (!wakeLock && 'wakeLock' in navigator) {
      wakeLock = await navigator.wakeLock.request('screen');
      wakeLock.addEventListener('release', () => (wakeLock = null));
    }
  } catch {
    /* not available over plain http on most phones */
  }
}

// ------------------------------------------------ board layout & zoom

function layout(): void {
  if (!P.n) return;
  const w = wrap.clientWidth;
  const h = wrap.clientHeight;
  if (!w || !h) return;
  P.t = fitBoard(board, P.n, w - 2, h - 2, 92);
  P.zoomable = P.n >= 7 && P.t < 44;
  $('#hint').textContent = P.zoomable ? (mouseFirst ? 'Scroll to zoom' : 'Pinch to zoom') : '';
  P.bw = board.offsetWidth;
  P.bh = board.offsetHeight;
  clampView();
  applyView();
}
// Re-fit whenever the board's space changes, not just on window resize.
new ResizeObserver(() => requestAnimationFrame(layout)).observe(wrap);

function clampView(): void {
  const w = wrap.clientWidth;
  const h = wrap.clientHeight;
  const maxS = Math.max(1, 60 / P.t);
  view.s = Math.min(maxS, Math.max(1, view.s));
  const bw = P.bw * view.s;
  const bh = P.bh * view.s;
  view.x = bw <= w ? (w - bw) / 2 : Math.min(0, Math.max(w - bw, view.x));
  view.y = bh <= h ? (h - bh) / 2 : Math.min(0, Math.max(h - bh, view.y));
}

function applyView(): void {
  board.style.transform = `translate(${view.x}px, ${view.y}px) scale(${view.s})`;
  const zoomed = view.s > 1.01;
  $('#zoomReset').hidden = !zoomed;
  $('#hint').hidden = zoomed;
}

$('#zoomReset').addEventListener('click', () => {
  view.s = 1;
  clampView();
  applyView();
});

// Scroll to zoom in and out around the mouse, the desktop version of a pinch.
wrap.addEventListener(
  'wheel',
  e => {
    if (!P.zoomable) return;
    e.preventDefault();
    const r = wrap.getBoundingClientRect();
    const lx = (e.clientX - r.left - view.x) / view.s;
    const ly = (e.clientY - r.top - view.y) / view.s;
    const delta = e.deltaMode === 1 ? e.deltaY * 16 : e.deltaY;
    view.s *= Math.exp(-delta * 0.0025);
    clampView();
    view.x = e.clientX - r.left - lx * view.s;
    view.y = e.clientY - r.top - ly * view.s;
    clampView();
    applyView();
  },
  { passive: false }
);

function startPinch(): void {
  const [a, b] = [...pointers.values()];
  const r = wrap.getBoundingClientRect();
  P.pinch = {
    d0: Math.hypot(a.x - b.x, a.y - b.y) || 1,
    s0: view.s,
    lx: ((a.x + b.x) / 2 - r.left - view.x) / view.s,
    ly: ((a.y + b.y) / 2 - r.top - view.y) / view.s,
  };
}

function updatePinch(): void {
  const pts = [...pointers.values()];
  const pz = P.pinch;
  if (pts.length < 2 || !pz) return;
  const [a, b] = pts;
  const r = wrap.getBoundingClientRect();
  view.s = pz.s0 * (Math.hypot(a.x - b.x, a.y - b.y) / pz.d0);
  clampView();
  view.x = (a.x + b.x) / 2 - r.left - pz.lx * view.s;
  view.y = (a.y + b.y) / 2 - r.top - pz.ly * view.s;
  clampView();
  applyView();
}

// ------------------------------------------------ dragging words

function localPoint(cx: number, cy: number): Point {
  const r = wrap.getBoundingClientRect();
  return { x: (cx - r.left - view.x) / view.s, y: (cy - r.top - view.y) / view.s };
}

// Die under a board-local point. While dragging we only grab a die near its
// centre, so cutting diagonally past a corner doesn't snag the neighbours.
function hit(x: number, y: number, loose: boolean): number {
  const n = P.n;
  const t = P.t;
  const { gap, pad } = boardMetrics(n);
  const step = t * (1 + gap);
  const p0 = t * pad;
  const c = Math.floor((x - p0 + (t * gap) / 2) / step);
  const r = Math.floor((y - p0 + (t * gap) / 2) / step);
  if (c < 0 || r < 0 || c >= n || r >= n) return -1;
  const d = Math.hypot(x - (p0 + c * step + t / 2), y - (p0 + r * step + t / 2));
  return d <= t * (loose ? 0.75 : 0.52) ? r * n + c : -1;
}

const wordOf = (path: readonly number[]): string =>
  path
    .map(i => P.tiles?.[i] ?? '')
    .join('')
    .toLowerCase();

wrap.addEventListener('pointerdown', e => {
  // Only the main mouse button draws words; right-click and middle-click do nothing.
  if (e.pointerType === 'mouse' && e.button !== 0) return;
  e.preventDefault();
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  try {
    wrap.setPointerCapture(e.pointerId);
  } catch {
    /* already captured */
  }
  if (pointers.size >= 2) {
    if (P.zoomable && (!P.drag || P.drag.path.length <= 2)) {
      cancelDrag();
      startPinch();
    }
    return;
  }
  if (!P.live || !P.tiles) return;
  const lp = localPoint(e.clientX, e.clientY);
  const i = hit(lp.x, lp.y, true);
  if (i < 0) return;
  P.drag = { id: e.pointerId, path: [i], last: lp };
  sound.blip(0);
  buzz(6);
  renderSelection();
});

wrap.addEventListener('pointermove', e => {
  if (!pointers.has(e.pointerId)) return;
  pointers.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (P.pinch) return updatePinch();
  const d = P.drag;
  if (!d || d.id !== e.pointerId || !P.live) return;
  const lp = localPoint(e.clientX, e.clientY);
  // Walk the segment since the last event so a fast swipe can't skip a die.
  const steps = Math.max(1, Math.ceil(Math.hypot(lp.x - d.last.x, lp.y - d.last.y) / (P.t * 0.2)));
  for (let k = 1; k <= steps; k++) {
    const i = hit(
      d.last.x + ((lp.x - d.last.x) * k) / steps,
      d.last.y + ((lp.y - d.last.y) * k) / steps,
      false
    );
    if (i >= 0) extend(i);
  }
  d.last = lp;
});

function release(e: PointerEvent): void {
  pointers.delete(e.pointerId);
  if (P.pinch) {
    if (pointers.size < 2) P.pinch = null;
    return;
  }
  const d = P.drag;
  if (!d || d.id !== e.pointerId) return;
  P.drag = null;
  submit(d.path);
}
wrap.addEventListener('pointerup', release);
wrap.addEventListener('pointercancel', release);
wrap.addEventListener('contextmenu', e => e.preventDefault());
document.addEventListener('gesturestart', e => e.preventDefault());

function extend(i: number): void {
  if (!P.drag) return;
  const path = P.drag.path;
  const last = path[path.length - 1];
  if (i === last) return;
  if (path.length >= 2 && i === path[path.length - 2]) {
    path.pop(); // slid back: undo the last die
    sound.blip(path.length - 1);
    return renderSelection();
  }
  if (path.includes(i) || !adjacent(last, i, P.n)) return;
  path.push(i);
  sound.blip(path.length - 1);
  buzz(5);
  renderSelection();
}

function renderSelection(): void {
  const path = P.drag ? P.drag.path : [];
  const on = new Set(path);
  P.dice.forEach((d, i) => d.classList.toggle('on', on.has(i)));
  drawPath(board, P.n, path, S.you?.color);
  setBubble(path.length ? wordOf(path).toUpperCase() : '', '');
}

function cancelDrag(): void {
  P.drag = null;
  P.dice.forEach(d => d.classList.remove('on'));
  drawPath(board, P.n, []);
  setBubble('', '');
}

function submit(path: number[]): void {
  cancelDrag();
  if (path.length < 2) return setBubble('', '');
  const word = wordOf(path);
  if (S.round && word.length < S.round.minLen) return feedback(path, 'short', word);
  if (P.words.has(word)) return feedback(path, 'dupe', word);
  const seq = ++P.seq;
  P.pending.set(seq, { path, word });
  setBubble(word.toUpperCase(), '');
  if (!net.send({ t: 'word', seq, path })) {
    P.pending.delete(seq);
    feedback(path, 'offline', word);
  }
}

function onWordResult(m: WordResultMessage): void {
  if (m.seq === null) return;
  const p = P.pending.get(m.seq);
  if (!p) return;
  P.pending.delete(m.seq);
  if (m.result === 'ok' && m.word && m.pts !== undefined && !P.words.has(m.word)) {
    P.words.set(m.word, m.pts);
    P.score += m.pts;
    if (P.words.size === 1) foundEl.innerHTML = '';
    addChip(m.word, m.pts);
    updateHud(true);
  }
  feedback(p.path, m.result, m.word || p.word, m.pts);
}

type Verdict = 'good' | 'bad' | 'meh';

function feedback(
  path: number[],
  result: WordResult | 'offline',
  word: string,
  pts?: number
): void {
  const minLen = S.round ? S.round.minLen : 3;
  const table: Record<WordResult | 'offline', [Verdict, string]> = {
    ok: ['good', `+${pts} ${pts === 1 ? 'point' : 'points'}`],
    invalid: ['bad', 'Not in the dictionary'],
    short: ['bad', `Words need ${minLen}+ letters`],
    dupe: ['meh', 'You already found that one'],
    late: ['bad', "Time's up"],
    bad: ['bad', "Those dice don't connect"],
    offline: ['bad', 'Not connected. Try again in a sec.'],
  };
  const [cls, msg] = table[result] || table.bad;
  path.forEach((i, k) => {
    const d = P.dice[i];
    if (!d) return;
    d.classList.remove('good', 'bad', 'meh');
    reflow(d);
    d.style.animationDelay = cls === 'good' ? `${k * 35}ms` : '0ms';
    d.classList.add(cls);
    setTimeout(() => d.classList.remove(cls), 650 + k * 35);
  });
  setBubble(word.toUpperCase(), msg, cls);
  if (cls === 'good') {
    sound.good(word.length);
    buzz([12, 40, 12]);
    if (word.length >= 7) {
      const r = wrap.getBoundingClientRect();
      confetti(70, { x: r.left + r.width / 2, y: r.top + r.height / 3 });
    }
  } else if (cls === 'bad') {
    sound.bad();
    buzz(70);
  } else {
    sound.meh();
    buzz(20);
  }
  hideBubbleSoon(cls === 'good' ? 700 : 1100, cls === 'good');
}

let bubbleTimer: ReturnType<typeof setTimeout> | undefined;
function setBubble(text: string, msg: string, cls = ''): void {
  clearTimeout(bubbleTimer);
  curWord.className = `cur-word${text ? ' show' : ''}${cls ? ` ${cls}` : ''}`;
  curWord.textContent = text;
  curMsg.textContent = msg;
}
function hideBubbleSoon(ms: number, fly: boolean): void {
  bubbleTimer = setTimeout(() => {
    if (P.drag) return;
    curWord.classList.add(fly ? 'fly' : 'gone');
    if (!fly) curWord.classList.remove('show');
    curMsg.textContent = '';
  }, ms);
}

function addChip(word: string, pts: number): void {
  const el = document.createElement('span');
  el.className = `w${word.length >= 6 ? ' long' : ''}`;
  el.innerHTML = `${esc(word)}<i>${pts}</i>`;
  foundEl.prepend(el);
}

function renderFound(): void {
  foundEl.innerHTML = '';
  if (!P.words.size) {
    foundEl.innerHTML =
      '<span class="empty">No words yet. Drag across the dice to find some.</span>';
    return;
  }
  for (const [w, pts] of P.words) addChip(w, pts);
  $$('.w', foundEl).forEach(el => (el.style.animation = 'none'));
}

function setWordsOpen(open: boolean): void {
  P.wordsOpen = open;
  $('#foundSheet').classList.toggle('open', open);
  $('#wordsBtn').setAttribute('aria-expanded', String(open));
  $('#wordsBtnLabel').textContent = open ? 'Hide words' : 'My words';
}
$('#wordsBtn').addEventListener('click', () => {
  setWordsOpen(!P.wordsOpen);
  sound.pop();
});

function updateHud(bump: boolean): void {
  const score = $('#hudScore');
  const count = $('#hudCount');
  const btnCount = $('#wordsBtnCount');
  score.textContent = String(P.score);
  count.textContent = String(P.words.size);
  btnCount.textContent = String(P.words.size);
  $('#hudCountUnit').textContent = P.words.size === 1 ? 'word' : 'words';
  if (bump) {
    [score, count, btnCount].forEach(el => {
      el.classList.remove('bump');
      reflow(el);
      el.classList.add('bump');
    });
  }
}

// ---------------------------------------------------------------- reveal

let shownIndex: number | null = null;
function onReveal(m: RevealView | undefined, fromState: boolean): void {
  const you = S.you;
  if (!m || !you) return;
  showScreen('reveal');
  const repeat = fromState && m.index === shownIndex;
  shownIndex = m.index;
  const scores = m.scores || {};
  const mine = scores[you.id] || 0;
  const ahead = Object.values(scores).filter(v => v > mine).length;
  $('#rvAvatar').innerHTML = avatarHTML(you);
  $('#rvScore').textContent = String(mine);
  $('#rvRank').textContent = you.id in scores ? `${ordinal(ahead + 1)} place` : '';

  if (repeat) return;
  const group = $('#rvGroup');
  const wordEl = $('#rvWord');
  const verdict = $('#rvVerdict');
  const step = m.step;
  if (!step) {
    group.textContent = 'Counting up…';
    wordEl.innerHTML = '';
    verdict.textContent = '';
    return;
  }
  if (step.kind === 'group') {
    group.textContent = lenName(step.len);
    wordEl.innerHTML = '';
    verdict.className = 'rv-verdict no';
    verdict.textContent = `${step.count} found between you`;
    return;
  }
  group.textContent = '';
  wordEl.innerHTML = [...step.word.toUpperCase()]
    .map(
      (ch, k) => `<span class="die" style="animation-delay:${k * 30}ms"><span>${ch}</span></span>`
    )
    .join('');
  const byId: Record<string, PlayerView | undefined> = Object.fromEntries(
    S.players.map(p => [p.id, p])
  );
  if (step.finders.includes(you.id)) {
    const others = step.finders.length - 1;
    if (step.cancelled) {
      verdict.className = 'rv-verdict cancel';
      verdict.textContent = `Shared with ${others} ${others === 1 ? 'other' : 'others'}, so no points`;
    } else {
      verdict.className = 'rv-verdict yes';
      verdict.textContent = `You got it! +${step.each}${step.doubled ? ' (solo double)' : ''}`;
    }
    if (!fromState) {
      buzz(step.cancelled ? 30 : [20, 40, 20]);
      sound.ding(step.len);
    }
  } else {
    verdict.className = 'rv-verdict no';
    verdict.innerHTML =
      'Found by ' +
      step.finders
        .map(id => byId[id])
        .filter(p => p !== undefined)
        .map(p => avatarHTML(p))
        .join('');
  }
}

// ---------------------------------------------------------------- results

let celebrated: number | null = null;
function showResults(prevPhase: Phase | null): void {
  const you = S.you;
  if (!you) return;
  showScreen('results');
  const res = S.results;
  const st = res && res.standings.find(s => s.id === you.id);
  $('#resAvatar').innerHTML = avatarHTML(you);
  if (!res || !st) {
    $('#resPlace').textContent = 'Next round is yours';
    $('#resScore').textContent = 'You joined after this round started.';
    $('#resBest').textContent = '';
  } else {
    const tied = res.standings.filter(s => s.rank === st.rank).length > 1;
    $('#resPlace').textContent =
      st.score === 0
        ? 'No points this time'
        : st.rank === 1
          ? tied
            ? 'Joint winner!'
            : 'You won!'
          : `${tied ? 'Joint ' : ''}${ordinal(st.rank)} place`;
    $('#resScore').textContent =
      `${st.score} ${st.score === 1 ? 'point' : 'points'} from ${st.count} ${st.count === 1 ? 'word' : 'words'}`;
    $('#resBest').innerHTML = st.best ? `Your longest word: <b>${esc(st.best)}</b>` : '';
    const roundKey = S.round?.startsAt ?? null;
    if (st.rank === 1 && st.score > 0 && celebrated !== roundKey) {
      celebrated = roundKey;
      confetti(140);
      sound.fanfare();
      buzz([30, 60, 30, 60, 90]);
    }
  }
  showControls({
    vip: S.vip === you.id,
    entered: prevPhase !== 'results',
    here: S.players.filter(p => p.connected).length,
  });
}
