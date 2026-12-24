/* Big screen: the lobby, the bomb going round the ring of players, and the results. */
import QRCode from 'qrcode';
import type {
  BoomView,
  FuseServerMessage,
  MatchView,
  Phase,
  PlayerView,
  ReactMessage,
  ResultsView,
  Settings,
  StateMessage,
  TriedMessage,
  TypingMessage,
} from '../../src/game/fuse/messages';
import {
  BONUS_LETTERS,
  FUSE_OPTIONS,
  LIVES_OPTIONS,
  PROMPT_OPTIONS,
  REACTIONS,
} from '../../src/game/fuse/shared';
import {
  $,
  $$,
  avatarHTML,
  awardParts,
  BOMB_SVG,
  BURST_SVG,
  confetti,
  connect,
  esc,
  heartsHTML,
  logoHTML,
  lostHeartsHTML,
  now,
  ordinal,
  partyCodeFromUrl,
  reducedMotion,
  rememberCodeInUrl,
  replay,
  sound,
  verdictText,
  wordHTML,
} from './common';

const TIER_NAMES = ['Easy letters', 'Medium letters', 'Hard letters'];

/** The latest state from the game, before the first one arrives too. */
interface HostState {
  phase: Phase | null;
  players: PlayerView[];
  settings: Settings | null;
  match?: MatchView;
  results?: ResultsView;
}

let S: HostState = { phase: null, players: [], settings: null };
// A new game, unless the address has the code of one this screen is already hosting (a reload).
let code: string | null = partyCodeFromUrl();
const net = connect('host', {
  onMessage,
  onEntered(party) {
    code = party.code;
    rememberCodeInUrl(code);
    document.title = `Fuse ${code}: big screen`;
    $('#joinCode').textContent = code;
    $('#playCode').textContent = code;
    net.send({ t: 'hello', role: 'host' });
  },
  onStatus: up => {
    $('#conn').hidden = up;
  },
  onError(reason, message) {
    showEnded(reason === 'party_not_found' ? 'This game has ended.' : message);
  },
  onFatal(message) {
    $('#conn').textContent = message;
    $('#conn').hidden = false;
  },
});
if (code) net.enter(code);
else net.host('fuse', new URLSearchParams(location.search).get('name') || '');

function showEnded(text: string): void {
  $('#endedText').textContent = text;
  $('#ended').hidden = false;
}

const byId = (id: string | null | undefined): PlayerView | undefined =>
  id ? S.players.find(p => p.id === id) : undefined;

function show(id: string): void {
  $$('.screen').forEach(el => el.classList.toggle('active', el.id === `h-${id}`));
}

function onMessage(m: FuseServerMessage): void {
  switch (m.t) {
    case 'state':
      return applyState(m);
    case 'typing':
      return onTyping(m);
    case 'tried':
      return onTried(m);
    case 'react':
      return onReact(m);
    default:
  }
}

function applyState(s: StateMessage): void {
  const prev = { phase: S.phase, match: S.match, players: S.players };
  S = s;
  net.setBetweenMatches(s.phase === 'lobby' || s.phase === 'results', s.players.length);
  if (s.phase === 'lobby') {
    show('lobby');
    renderLobby();
  } else if (s.phase === 'results') {
    show('results');
    renderResults(prev.phase);
  } else {
    show('play');
    renderPlay(prev);
  }
  setTicking(s.phase === 'turn');
}

addEventListener('resize', () => {
  if (S.phase && S.phase !== 'lobby' && S.phase !== 'results') layoutSeats();
  if (S.phase === 'lobby') fitLobbyPlayers();
});

// ---------------------------------------------------------------- sound toggle

const soundBtn = $('#soundBtn');
function renderSound(): void {
  const running = sound.ctx?.state === 'running';
  soundBtn.classList.toggle('off', !running && !sound.muted);
  soundBtn.textContent =
    !running && !sound.muted
      ? '🔈 Click anywhere to turn on sound'
      : sound.muted
        ? '🔇 Sound off'
        : '🔊 Sound on';
}
// Whether the pill was asking for a click to start sound when this click or key press began. The
// unlock listener in common.ts starts sound on that same press, before the pill hears the click.
let pillAsking = false;
for (const ev of ['pointerdown', 'keydown']) {
  addEventListener(ev, () => (pillAsking = sound.ctx?.state !== 'running' && !sound.muted), {
    capture: true,
  });
}
soundBtn.addEventListener('click', () => {
  if (!pillAsking) sound.setMuted(!sound.muted);
  sound.unlock();
  setTimeout(renderSound, 150);
});
addEventListener('pointerdown', () => setTimeout(renderSound, 150));
addEventListener('keydown', () => setTimeout(renderSound, 150));
renderSound();

/** The bomb's tick-tock while it's in someone's hands. It never gives the fuse away. */
let ticker: ReturnType<typeof setInterval> | null = null;
let tickCount = 0;
function setTicking(on: boolean): void {
  if (on && !ticker) {
    ticker = setInterval(() => {
      tickCount += 1;
      sound.tick(tickCount % 2 === 0);
      if (tickCount % 5 === 0) sound.fizz();
    }, 480);
  } else if (!on && ticker) {
    clearInterval(ticker);
    ticker = null;
  }
}

// ---------------------------------------------------------------- lobby

$('#logo').innerHTML = logoHTML();

// The player page sits next to this one. The QR code includes the game's code; the address shown
// for typing doesn't, and the player page asks for the code instead.
function joinUrl(withCode: boolean): string {
  const url = new URL('./', location.href);
  if (withCode && code) url.searchParams.set('code', code);
  return url.toString();
}

let qrFor: string | null = null;
let lobbySeen = false;
function renderLobby(): void {
  $('#joinUrl').textContent = joinUrl(false)
    .replace(/^https?:\/\//, '')
    .replace(/\/$/, '');
  const url = joinUrl(true);
  if (qrFor !== url) {
    qrFor = url;
    void QRCode.toString(url, {
      type: 'svg',
      margin: 1,
      errorCorrectionLevel: 'M',
      color: { dark: '#1A0B22FF', light: '#FFFFFFFF' },
    }).then(svg => {
      if (qrFor === url) {
        $<HTMLImageElement>('#qr').src =
          `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
      }
    });
  }
  renderLobbyPlayers();
  renderSettings();
  const here = S.players.filter(p => p.connected).length;
  $<HTMLButtonElement>('#startBtn').disabled = here === 0;
  $('#startHint').textContent =
    here === 0
      ? 'Waiting for someone to join'
      : here === 1
        ? 'One player plays solo, until the bomb gets them. Or press Enter.'
        : 'or press Enter';
  lobbySeen = true;
}

const lpEls = new Map<string, HTMLButtonElement>();
function renderLobbyPlayers(): void {
  const box = $('#lobbyPlayers');
  const ids = new Set(S.players.map(p => p.id));
  for (const [id, el] of lpEls) {
    if (!ids.has(id)) {
      el.remove();
      lpEls.delete(id);
    }
  }
  for (const p of S.players) {
    let el = lpEls.get(p.id);
    if (!el) {
      el = document.createElement('button');
      el.type = 'button';
      el.className = 'lp';
      el.dataset.id = p.id;
      box.appendChild(el);
      lpEls.set(p.id, el);
      if (lobbySeen) sound.pop();
    }
    el.classList.toggle('away', !p.connected);
    el.setAttribute('aria-label', `${p.name}${p.connected ? '' : ', away'}. Click to remove.`);
    el.innerHTML =
      `${avatarHTML(p)}<span class="nm">${esc(p.name)}</span>` +
      (p.wins ? `<span class="wins">${p.wins} ${p.wins === 1 ? 'win' : 'wins'}</span>` : '') +
      '<span class="kick">Remove</span>';
  }
  $('#lobbyEmpty').hidden = S.players.length > 0;
  fitLobbyPlayers();
  const here = S.players.filter(p => p.connected).length;
  $('#playerCount').textContent = S.players.length ? `${here} here` : '';
}
// A big crowd gets smaller tiles, so nobody's cut off the bottom.
function fitLobbyPlayers(): void {
  const box = $('#lobbyPlayers');
  box.classList.remove('crowd');
  if (box.scrollHeight > box.clientHeight + 1) box.classList.add('crowd');
}

$('#lobbyPlayers').addEventListener('click', e => {
  const el = (e.target as Element).closest<HTMLElement>('.lp');
  if (el?.dataset.id) net.send({ t: 'kick', pid: el.dataset.id });
});

const chip = (v: string | number, label: string, on: boolean): string =>
  `<button type="button" class="chip" role="radio" aria-checked="${on}" data-v="${v}">${esc(label)}</button>`;

function renderSettings(): void {
  const st = S.settings;
  if (!st) return;
  const focusGroup = document.activeElement?.closest('.chips')?.id;
  $('#livesChips').innerHTML = LIVES_OPTIONS.map(v =>
    chip(v, v === 1 ? '1 life' : `${v} lives`, v === st.lives)
  ).join('');
  $('#fuseChips').innerHTML = FUSE_OPTIONS.map(o => chip(o.id, o.label, o.id === st.fuse)).join('');
  const fuse = FUSE_OPTIONS.find(o => o.id === st.fuse) ?? FUSE_OPTIONS[1];
  $('#fuseHelp').textContent =
    `The bomb goes off after ${fuse.min} to ${fuse.max} seconds, but nobody knows when. ` +
    `Every word adds a little time, and everyone gets at least ${fuse.turn} seconds with it.`;
  $('#promptChips').innerHTML = PROMPT_OPTIONS.map(o =>
    chip(o.id, o.label, o.id === st.prompts)
  ).join('');
  $('#promptHelp').textContent = (
    PROMPT_OPTIONS.find(o => o.id === st.prompts) ?? PROMPT_OPTIONS[0]
  ).help;
  if (focusGroup) {
    document.querySelector<HTMLElement>(`#${focusGroup} [aria-checked="true"]`)?.focus();
  }
}

function setSetting(patch: Partial<Settings>): void {
  if (!S.settings) return;
  S.settings = { ...S.settings, ...patch };
  renderSettings();
  net.send({ t: 'settings', settings: patch });
}
const chipClick = (id: string, patch: (value: string) => Partial<Settings>): void =>
  $(id).addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('.chip');
    if (!b) return;
    setSetting(patch(b.dataset.v ?? ''));
    sound.pop();
  });
chipClick('#livesChips', v => ({ lives: Number(v) }));
chipClick('#fuseChips', v => ({ fuse: v as Settings['fuse'] }));
chipClick('#promptChips', v => ({ prompts: v as Settings['prompts'] }));

$('#startBtn').addEventListener('click', () => net.send({ t: 'start' }));

// ---------------------------------------------------------------- the ring of seats

const arena = $('#arena');
const seatsBox = $('#seats');
const seatEls = new Map<string, HTMLElement>();
/** Where each seat's centre is, in arena pixels. */
const seatPos = new Map<string, { x: number; y: number }>();

const seated = (): PlayerView[] => S.players.filter(p => p.inMatch);

function renderSeats(prevPlayers: PlayerView[]): void {
  const players = seated();
  const ids = new Set(players.map(p => p.id));
  for (const [id, el] of seatEls) {
    if (!ids.has(id)) {
      el.remove();
      seatEls.delete(id);
    }
  }
  const match = S.match;
  const maxLives = match?.maxLives ?? 3;
  const before = new Map(prevPlayers.map(p => [p.id, p]));
  for (const p of players) {
    let el = seatEls.get(p.id);
    if (!el) {
      el = document.createElement('div');
      el.className = 'seat';
      el.innerHTML =
        '<div class="seat-av"></div><div class="seat-nm"></div><div class="seat-hearts"></div>' +
        '<div class="seat-bonus"><i></i></div><div class="seat-tag"></div>';
      seatsBox.appendChild(el);
      seatEls.set(p.id, el);
    }
    const out = p.lives <= 0;
    const holder = match?.holder === p.id && S.phase === 'turn';
    el.classList.toggle('holder', holder);
    el.classList.toggle('next', match?.next === p.id);
    el.classList.toggle('out', out);
    el.classList.toggle('away', !p.connected);
    el.style.setProperty('--c', p.color);
    $('.seat-av', el).innerHTML = avatarHTML(p);
    $('.seat-nm', el).textContent = p.name;
    const hearts = $('.seat-hearts', el);
    hearts.innerHTML = heartsHTML(p.lives, Math.max(maxLives, p.lives));
    const was = before.get(p.id);
    if (was && was.lives > p.lives) {
      hearts.querySelectorAll('.heart')[p.lives]?.classList.add('break');
    } else if (was && was.lives < p.lives) {
      hearts.querySelectorAll('.heart')[p.lives - 1]?.classList.add('gain');
    }
    $<HTMLElement>('.seat-bonus i', el).style.width =
      `${(100 * p.letters.length) / BONUS_LETTERS.length}%`;
    $('.seat-tag', el).textContent = out ? 'Out!' : !p.connected ? 'Away' : '';
  }
  const many = players.length;
  arena.style.setProperty(
    '--seat',
    many > 18 ? '0.66' : many > 12 ? '0.8' : many > 8 ? '0.9' : '1'
  );
  layoutSeats();
}

/** Seats go round an ellipse, clockwise from the top, in the order the bomb travels. */
function layoutSeats(): void {
  const players = seated();
  const w = arena.clientWidth;
  const h = arena.clientHeight;
  const cx = w / 2;
  const cy = h * 0.52;
  const rx = w * 0.42;
  const ry = h * 0.39;
  seatPos.clear();
  players.forEach((p, i) => {
    const a = -Math.PI / 2 + (2 * Math.PI * i) / Math.max(1, players.length);
    const x = cx + rx * Math.cos(a);
    const y = cy + ry * Math.sin(a);
    seatPos.set(p.id, { x, y });
    const el = seatEls.get(p.id);
    // `translate`, not `transform`, so the seat's own animations (a shake when hit) don't move it.
    if (el) el.style.translate = `${x.toFixed(1)}px ${y.toFixed(1)}px`;
  });
  aimPointer();
}

// The pointer always turns clockwise, the way the bomb goes round.
let pointerTurn = 0;
function aimPointer(): void {
  const pointer = $('#pointer');
  const match = S.match;
  const target =
    S.phase === 'boom' ? match?.boom?.victim : S.phase === 'turn' ? match?.holder : null;
  const at = target ? seatPos.get(target) : undefined;
  pointer.classList.toggle('hidden', !at);
  if (!at) return;
  const core = $('#bomb').getBoundingClientRect();
  const box = arena.getBoundingClientRect();
  const cx = core.left + core.width / 2 - box.left;
  const cy = core.top + core.height / 2 - box.top;
  const angle = (Math.atan2(at.y - cy, at.x - cx) * 180) / Math.PI;
  const current = ((pointerTurn % 360) + 360) % 360;
  let delta = (((angle - current) % 360) + 360) % 360;
  if (delta > 359.5) delta = 0;
  pointerTurn += delta;
  pointer.style.transform = `rotate(${pointerTurn.toFixed(1)}deg)`;

  // Stop the arrow short of the seat's card (an ellipse about 11 by 9 rem, scaled by --seat), so it
  // never covers it, however squashed the ring is.
  const unit = parseFloat(getComputedStyle(document.documentElement).fontSize);
  const scale = parseFloat(arena.style.getPropertyValue('--seat')) || 1;
  const a = Math.atan2(at.y - cy, at.x - cx);
  const hw = 6.2 * unit * scale;
  const hh = 5.4 * unit * scale;
  const card = 1 / Math.hypot(Math.cos(a) / hw, Math.sin(a) / hh);
  const reach = Math.hypot(at.x - cx, at.y - cy) - card - 2.6 * unit;
  pointer.style.setProperty('--reach', `${Math.min(10.2 * unit, Math.max(0, reach)).toFixed(1)}px`);
}

// ---------------------------------------------------------------- play

$('.bomb-wrap').innerHTML = BOMB_SVG;
$('#burst').innerHTML = BURST_SVG;

let countdownTimer: ReturnType<typeof setTimeout> | null = null;
let typedHold: ReturnType<typeof setTimeout> | null = null;
let verdictTimer: ReturnType<typeof setTimeout> | null = null;

function overlay(text: string, ms?: number, cls = ''): void {
  const el = $('#overlay');
  el.className = `overlay show ${cls}`;
  el.innerHTML = text;
  replay(el, 'show');
  if (ms) setTimeout(() => el.classList.remove('show'), ms);
}
const clearOverlay = (): void => {
  $('#overlay').className = 'overlay';
};

function setVerdict(text: string, cls = '', ms = 0): void {
  const el = $('#verdict');
  el.textContent = text;
  el.className = `verdict ${cls}`;
  if (verdictTimer) clearTimeout(verdictTimer);
  verdictTimer = ms ? setTimeout(() => setVerdict(''), ms) : null;
}

function showTyped(text: string, cls = ''): void {
  if (typedHold) return;
  const el = $('#typed');
  const prompt = S.match?.prompt ?? '';
  el.innerHTML = text ? wordHTML(text, prompt) : '<span class="caret"></span>';
  el.className = `typed ${cls}`;
  const len = Math.max(6, text.length);
  el.style.setProperty('--len', String(len));
}

function renderPlay(prev: { phase: Phase | null; match?: MatchView; players: PlayerView[] }): void {
  const match = S.match;
  if (!match) return;
  renderSeats(prev.phase && prev.phase !== 'lobby' ? prev.players : S.players);
  $('#tierPill').textContent = TIER_NAMES[match.tier];
  $('#playedPill').textContent = `${match.played} ${match.played === 1 ? 'word' : 'words'}`;
  const waiting = S.players.filter(p => !p.inMatch).length;
  $('#waiting').textContent = waiting ? ` · ${waiting} waiting` : '';

  const bomb = $('#bomb');
  const prompt = $('#prompt');
  const holder = byId(match.holder);

  if (S.phase === 'countdown') {
    bomb.classList.remove('boom', 'live');
    prompt.textContent = '';
    $('#whose').textContent = 'Get ready…';
    showTyped('');
    clearOverlay();
    runCountdown(match.startsAt);
    return;
  }
  if (countdownTimer) {
    clearTimeout(countdownTimer);
    countdownTimer = null;
  }

  if (S.phase === 'turn') {
    clearOverlay();
    bomb.classList.remove('boom');
    bomb.classList.add('live');
    const promptText = match.prompt.toUpperCase();
    if (prompt.textContent !== promptText) {
      prompt.textContent = promptText;
      replay(prompt, 'pop');
    }
    const newTurn = prev.match?.turn !== match.turn;
    if (newTurn) {
      if (prev.phase === 'turn' || prev.phase === 'boom') sound.whoosh();
      if (prev.phase === 'countdown') sound.go();
      showTyped(match.typing);
      replay(bomb, 'nudge');
    }
    $('#whose').innerHTML = holder ? `<b>${esc(holder.name)}</b> has the bomb` : '';
    if (newTurn && prev.phase !== 'turn') setVerdict('');
    return;
  }

  if (S.phase === 'boom' && match.boom) renderBoom(match.boom, prev);
}

/**
 * The scene after a boom, one step at a time as the game calls them: the bang, the life lost, what
 * it could have been, and the word played for the victim to send the bomb on.
 */
function renderBoom(boom: BoomView, prev: { phase: Phase | null; match?: MatchView }): void {
  const bomb = $('#bomb');
  const typed = $('#typed');
  const victim = byId(boom.victim);
  const name = victim ? `<b>${esc(victim.name)}</b>` : 'Someone';
  const entered = prev.phase !== 'boom' || prev.match?.boom?.step !== boom.step;
  if (typedHold) clearTimeout(typedHold);
  typedHold = null;
  bomb.classList.remove('live');
  if (entered) setVerdict('');

  if (boom.step === 'boom') {
    $('#whose').innerHTML = `It went off on ${name}`;
    typed.className = 'typed';
    typed.innerHTML = '';
    if (entered) {
      replay(bomb, 'boom');
      if (!reducedMotion) replay(arena, 'quake');
      sound.boom();
      overlay(`<span class="ov-boom">Boom!</span>`, 0, 'boom');
    }
    return;
  }

  $('#whose').innerHTML = boom.out ? `${name} is out` : `${name} loses a life`;

  if (boom.step === 'life') {
    typed.className = 'typed';
    typed.innerHTML = '';
    if (entered && victim) {
      const seat = seatEls.get(boom.victim);
      if (seat) replay(seat, 'hit');
      sound.lose(boom.out);
      overlay(
        `<span class="ov-life">${avatarHTML(victim)}` +
          `<span class="ov-hearts">${lostHeartsHTML(victim.lives, S.match?.maxLives ?? 3)}</span></span>` +
          `<span class="ov-sub ${boom.out ? 'out' : ''}">${boom.out ? `${name} is out!` : `${name} loses a life`}</span>`,
        0,
        'life'
      );
    }
    return;
  }

  clearOverlay();
  if (boom.step === 'examples') {
    typed.className = 'typed examples';
    typed.innerHTML = boom.examples.length
      ? `<span class="ex-lead">It could have been</span>` +
        boom.examples.map(w => `<span class="ex">${wordHTML(w, boom.prompt)}</span>`).join('')
      : '';
    return;
  }

  // The word played for the victim, as if they'd typed it, and the bomb moves on.
  const word = boom.played ?? '';
  $('#whose').innerHTML = `Played for ${name}`;
  typed.className = 'typed good';
  typed.innerHTML = wordHTML(word, boom.prompt);
  typed.style.setProperty('--len', String(Math.max(6, word.length)));
  setVerdict('The bomb moves on', 'soft');
  if (entered) {
    seatToast(boom.victim, word.toUpperCase(), 'consolation');
    sound.good(word.length);
  }
}

function runCountdown(startsAt: number): void {
  if (countdownTimer) clearTimeout(countdownTimer);
  let last = -1;
  const step = (): void => {
    const left = Math.ceil((startsAt - now()) / 1000);
    if (left > 0 && left !== last) {
      last = left;
      overlay(`<span class="ov-count">${left}</span>`, 0, 'count');
      sound.count();
    }
    if (left > 0) countdownTimer = setTimeout(step, 80);
  };
  step();
}

function onTyping(m: TypingMessage): void {
  if (S.phase !== 'turn' || m.turn !== S.match?.turn) return;
  S.match.typing = m.text;
  showTyped(m.text);
}

function onTried(m: TriedMessage): void {
  const p = byId(m.pid);
  if (m.result === 'ok') {
    if (m.typed) {
      setVerdict(`Fixed a slip: ${m.typed.toUpperCase()} → ${m.word.toUpperCase()}`, 'soft', 1800);
    }
    // Hold the good word a moment before the next player's (empty) word replaces it.
    if (typedHold) clearTimeout(typedHold);
    typedHold = null;
    showTyped(m.word, 'good');
    // A fixed slip stays up a little longer, so the room can read the word it counted as.
    typedHold = setTimeout(
      () => {
        typedHold = null;
        if (S.phase === 'turn') showTyped(S.match?.typing ?? '');
      },
      m.typed ? 1400 : 650
    );
    sound.good(m.word.length);
    if (m.life) {
      setTimeout(() => sound.life(), 250);
      seatToast(m.pid, '+1 life!', 'life');
    } else {
      seatToast(m.pid, m.word.toUpperCase(), 'word');
    }
    if (m.word.length >= 12 && p) setVerdict(`What a word, ${p.name}!`, 'wow', 1800);
    return;
  }
  showTyped(m.word, 'bad');
  sound.bad();
  setVerdict(verdictText(m.result, S.match?.prompt ?? ''), 'bad', 1400);
}

/** A little label that floats up from a seat. */
function seatToast(pid: string, text: string, cls: string): void {
  const at = seatPos.get(pid);
  if (!at) return;
  const el = document.createElement('div');
  el.className = `toast ${cls}`;
  el.textContent = text;
  el.style.left = `${at.x}px`;
  el.style.top = `${at.y}px`;
  arena.appendChild(el);
  setTimeout(() => el.remove(), 1800);
}

function onReact(m: ReactMessage): void {
  const at = seatPos.get(m.pid);
  const emoji = REACTIONS[m.e];
  if (!emoji) return;
  const el = document.createElement('div');
  el.className = 'react';
  el.textContent = emoji;
  if (at) {
    el.style.left = `${at.x + (Math.random() - 0.5) * 40}px`;
    el.style.top = `${at.y - 20}px`;
  } else {
    // A player who isn't seated: from the bottom edge.
    el.style.left = `${20 + Math.random() * 60}%`;
    el.style.top = '92%';
  }
  arena.appendChild(el);
  setTimeout(() => el.remove(), 1700);
}

// ---------------------------------------------------------------- results

function renderResults(prevPhase: Phase | null): void {
  const r = S.results;
  if (!r) return;
  const first = r.standings[0];
  const winner = first && !r.solo && byId(first.id);
  const solo = r.solo ? byId(first?.id) : undefined;
  $('#winner').innerHTML = winner
    ? `<div class="crown" aria-hidden="true">👑</div>${avatarHTML(winner, 'big')}` +
      `<h2 class="res-title">${esc(winner.name)} wins!</h2>`
    : solo
      ? `${avatarHTML(solo, 'big')}<h2 class="res-title">${r.played} ${r.played === 1 ? 'word' : 'words'} before the bang</h2>`
      : `<h2 class="res-title">Nobody's left standing</h2>`;
  $('#resList').innerHTML = r.standings
    .map(s => {
      const p = byId(s.id);
      if (!p) return '';
      const longest = s.longest
        ? `<span class="rl-long">${esc(s.longest.toUpperCase())}</span>`
        : '';
      const earned = s.earned ? `<span class="rl-earned">+${s.earned} ♥</span>` : '';
      return (
        `<li class="${s.place === 1 && !r.solo ? 'top' : ''}">` +
        `<span class="rl-place">${ordinal(s.place)}</span>${avatarHTML(p)}` +
        `<span class="rl-name">${esc(p.name)}</span>` +
        `<span class="rl-words">${s.words} ${s.words === 1 ? 'word' : 'words'}</span>${longest}${earned}</li>`
      );
    })
    .join('');
  $('#resList').classList.toggle('many', r.standings.length > 10);
  $('#resStat').textContent = `${r.played} ${r.played === 1 ? 'word' : 'words'} played`;
  // The longest word, then the match's highlights.
  // Solo, they're all the one player's, so they go without the name.
  const card = (title: string, big: string, detail: string, pid: string): string => {
    const who = byId(pid);
    const by = r.solo || !who ? '' : `by ${who.name}`;
    const line = [detail, by].filter(Boolean).join(', ');
    return who
      ? `<div class="res-card"><h3>${esc(title)}</h3><p class="rl-word">${big}</p>` +
          `<p>${esc(line)}</p></div>`
      : '';
  };
  const longest = r.longest;
  $('#resCards').innerHTML =
    (longest ? card('Longest word', esc(longest.word.toUpperCase()), '', longest.pid) : '') +
    r.awards
      .map(award => {
        const { title, big, detail } = awardParts(award);
        return card(title, big, detail, award.pid);
      })
      .join('');
  if (prevPhase && prevPhase !== 'results') {
    sound.fanfare();
    if (winner) confetti(200);
  }
}

$('#againBtn').addEventListener('click', () => net.send({ t: 'start' }));
$('#lobbyBtn').addEventListener('click', () => net.send({ t: 'lobby' }));

/** Destructive buttons take two clicks within 3 seconds. */
function twoClicks(btn: HTMLElement, label: string, armedLabel: string, act: () => void): void {
  let armed: ReturnType<typeof setTimeout> | null = null;
  const reset = (): void => {
    if (armed) clearTimeout(armed);
    armed = null;
    btn.classList.remove('armed');
    btn.textContent = label;
  };
  btn.addEventListener('click', () => {
    if (armed) {
      reset();
      act();
      return;
    }
    armed = setTimeout(reset, 3000);
    btn.classList.add('armed');
    btn.textContent = armedLabel;
  });
}

// Ends the whole game for everyone: the server sends every phone back to the join screen and
// answers this page with party_not_found, which shows the ended screen.
$$('.end-game').forEach(btn =>
  twoClicks(btn, 'End game', 'Click again to end the game', () => net.end())
);
twoClicks($('#stopBtn'), 'Stop match', 'Click again to stop', () => net.send({ t: 'lobby' }));

// ---------------------------------------------------------------- keyboard

addEventListener('keydown', e => {
  if (e.target instanceof Element && e.target.closest('button, input')) return;
  if ((S.phase === 'lobby' || S.phase === 'results') && e.key === 'Enter') {
    net.send({ t: 'start' });
  }
});
