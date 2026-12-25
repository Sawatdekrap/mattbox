/* Big screen: the lobby, a card for every player while the phones are on the table, the results. */
import QRCode from 'qrcode';
import type {
  MatchView,
  Phase,
  PlayerView,
  ResultsView,
  Settings,
  SlapdashServerMessage,
  Stage,
  StateMessage,
} from '../../src/game/slapdash/messages';
import { modeInfo, MODES, RUSH_SECONDS } from '../../src/game/slapdash/shared';
import {
  $,
  $$,
  confetti,
  connect,
  esc,
  heartsHTML,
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
import { playIntro } from './intro';
import type { Intro } from './intro';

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
    document.title = `Slapdash ${code}: big screen`;
    $('#joinCode').textContent = code;
    net.send({ t: 'hello' });
  },
  onStatus: up => {
    $('#conn').hidden = up;
  },
  onError(reason, message) {
    $('#endedText').textContent = reason === 'party_not_found' ? 'This game has ended.' : message;
    $('#ended').hidden = false;
  },
  onFatal(message) {
    $('#conn').textContent = message;
    $('#conn').hidden = false;
  },
});
if (code) net.enter(code);
else net.host('slapdash', new URLSearchParams(location.search).get('name') || '');

const byId = (id: string | null | undefined): PlayerView | undefined =>
  id ? S.players.find(p => p.id === id) : undefined;
const here = (): PlayerView[] => S.players.filter(p => p.connected);

function show(id: string): void {
  $$('.screen').forEach(el => el.classList.toggle('active', el.id === `h-${id}`));
}

function onMessage(m: SlapdashServerMessage): void {
  if (m.t === 'state') applyState(m);
  else if (m.t === 'score') onScore(m.id, m.score);
  else if (m.t === 'note') sound.note(m.note);
}

function applyState(s: StateMessage): void {
  const before = { phase: S.phase, stage: S.match?.stage, round: S.match?.round };
  S = s;
  net.setBetweenMatches(s.phase === 'lobby' || s.phase === 'results', s.players.length);
  clearInterval(clock);
  if (s.phase !== 'intro') stopIntro();
  if (s.phase === 'lobby') {
    show('lobby');
    renderLobby();
  } else if (s.phase === 'intro') {
    show('intro');
    renderIntro(s);
  } else if (s.phase === 'results') {
    show('results');
    renderResults(before.phase);
  } else {
    show('table');
    renderTable(before);
  }
  setThumping(s.match?.stage === 'wait' && s.phase === 'play');
}

addEventListener('resize', () => {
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

/** A heartbeat under Elimination's wait. It's steady, so it never gives the moment away. */
let thumper: ReturnType<typeof setInterval> | undefined;
function setThumping(on: boolean): void {
  if (on && thumper === undefined) thumper = setInterval(() => sound.thump(), 900);
  if (!on) {
    clearInterval(thumper);
    thumper = undefined;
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
      color: { dark: '#1C0F08FF', light: '#FFFFFFFF' },
    }).then(svg => {
      if (qrFor === url) {
        $<HTMLImageElement>('#qr').src =
          `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
      }
    });
  }
  renderLobbyPlayers();
  renderSettings();
  lobbySeen = true;
}

const lpEls = new Map<string, HTMLButtonElement>();
function renderLobbyPlayers(): void {
  const box = $('#lobbyPlayers');
  for (const [id, el] of lpEls) {
    if (byId(id)) continue;
    el.remove();
    lpEls.delete(id);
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
      `${tileHTML(p.look)}<span class="nm">${esc(p.name)}</span>` +
      (p.wins ? `<span class="wins">${p.wins} ${p.wins === 1 ? 'win' : 'wins'}</span>` : '') +
      '<span class="kick">Remove</span>';
  }
  $('#lobbyEmpty').hidden = S.players.length > 0;
  fitLobbyPlayers();
  $('#playerCount').textContent = S.players.length ? `${here().length} here` : '';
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

function renderSettings(): void {
  const st = S.settings;
  if (!st) return;
  const focusGroup = document.activeElement?.closest('[role="radiogroup"]')?.id;
  $('#modes').innerHTML = MODES.map(
    m =>
      `<button type="button" class="mode" role="radio" aria-checked="${m.id === st.mode}" data-v="${m.id}">` +
      `<b>${modeIconHTML(m.id)}${esc(m.label)}</b><span>${esc(m.blurb)}</span></button>`
  ).join('');
  $('#lengthRow').classList.toggle('off', st.mode !== 'rush');
  $('#lengthChips').innerHTML = RUSH_SECONDS.map(
    s =>
      `<button type="button" class="chip" role="radio" aria-checked="${s === st.rushSeconds}" data-v="${s}">${s} seconds</button>`
  ).join('');
  if (focusGroup) {
    document.querySelector<HTMLElement>(`#${focusGroup} [aria-checked="true"]`)?.focus();
  }
  const count = here().length;
  const missing = modeInfo(st.mode).minPlayers - count;
  $<HTMLButtonElement>('#startBtn').disabled = missing > 0;
  $('#startHint').textContent =
    count === 0
      ? 'Waiting for someone to join'
      : missing > 0
        ? `Waiting for ${missing} more ${missing === 1 ? 'player' : 'players'}`
        : 'or press Enter';
}

function setSetting(patch: Partial<Settings>): void {
  if (!S.settings) return;
  S.settings = { ...S.settings, ...patch };
  renderSettings();
  net.send({ t: 'settings', settings: patch });
  sound.pop();
}
$('#modes').addEventListener('click', e => {
  const picked = (e.target as Element).closest<HTMLElement>('.mode')?.dataset.v;
  const mode = MODES.find(m => m.id === picked);
  if (mode) setSetting({ mode: mode.id });
});
$('#lengthChips').addEventListener('click', e => {
  const picked = (e.target as Element).closest<HTMLElement>('.chip')?.dataset.v;
  if (picked) setSetting({ rushSeconds: Number(picked) });
});
$('#startBtn').addEventListener('click', () => net.send({ t: 'start' }));

// ---------------------------------------------------------------- the intro

let intro: Intro | null = null;

function renderIntro(s: StateMessage): void {
  if (s.introAt === undefined || intro?.startsAt === s.introAt) return;
  stopIntro();
  intro = playIntro(
    s.settings.mode,
    s.introAt,
    here().map(p => p.look)
  );
}

function stopIntro(): void {
  intro?.destroy();
  intro = null;
}

$('#skipBtn').addEventListener('click', () => net.send({ t: 'skip' }));
$('#introBack').addEventListener('click', () => net.send({ t: 'lobby' }));

// ---------------------------------------------------------------- the table

const cardEls = new Map<string, HTMLElement>();
let clock: ReturnType<typeof setInterval> | undefined;

interface Before {
  phase: Phase | null;
  stage?: Stage;
  round?: number;
}

function renderTable(before: Before): void {
  const st = S.settings;
  if (!st) return;
  const entered = before.phase !== S.phase || before.stage !== S.match?.stage;
  const mode = modeInfo(S.match?.mode ?? st.mode);
  $('#modeName').innerHTML = `${modeIconHTML(mode.id)}${esc(mode.label)}`;
  const lives = $('#lives');
  lives.hidden = S.match?.mode !== 'echo' || S.phase !== 'play';
  if (S.match) lives.innerHTML = heartsHTML(S.match.lives);
  if (!$('#stopBtn').classList.contains('armed')) {
    $('#stopBtn').textContent = S.phase === 'ready' ? 'Back to the lobby' : 'Stop match';
  }
  const waiting = S.players.filter(p => !p.inMatch).length;
  $('#footText').innerHTML =
    S.phase === 'ready'
      ? `Join with code <b>${esc(code)}</b>`
      : `Join for the next match with code <b>${esc(code)}</b>${waiting ? ` · ${waiting} waiting` : ''}`;
  renderCards();
  if (S.phase === 'ready') {
    const all = here();
    const held = all.filter(p => p.holding).length;
    headline('Back to your phones', '', entered);
    if (before.phase === 'intro') sound.good();
    $('#sub').textContent =
      held === all.length && held > 0
        ? 'Keep holding…'
        : `Lay every phone flat, and hold down the button on each one. ${held} of ${all.length} held.`;
  } else if (S.match && S.phase === 'countdown') {
    $('#sub').textContent = mode.how;
    runCountdown(S.match);
  } else if (S.match) {
    renderStage(S.match, entered, before);
  }
}

function headline(html: string, cls = '', pop = false): void {
  const el = $('#headline');
  el.className = `headline ${cls}`;
  if (el.innerHTML !== html) el.innerHTML = html;
  if (pop) replay(el, 'pop');
}

const nameHTML = (p: PlayerView | undefined): string =>
  p ? `${tileHTML(p.look)}<span class="nm">${esc(p.name)}</span>` : '';

function runCountdown(match: MatchView): void {
  let shown = 0;
  const step = (): void => {
    const left = Math.ceil((match.startsAt - now()) / 1000);
    if (left < 1 || left === shown) return;
    shown = left;
    headline(String(left), '', true);
    sound.count();
  };
  step();
  clock = setInterval(step, 60);
}

/** What the headline and the line under it say at each point of each mode. */
function renderStage(match: MatchView, entered: boolean, before: Before): void {
  const sub = $('#sub');
  const who = byId(match.turn);
  const started = before.phase === 'countdown';
  if (started) sound.go();
  switch (match.stage) {
    case 'go': {
      sub.textContent = modeInfo(match.mode).how;
      runClock(match);
      break;
    }
    case 'intro':
    case 'show': {
      headline('Watch the phones', '', entered && match.stage === 'intro');
      sub.textContent = `${match.length} hops. Remember who and where.`;
      break;
    }
    case 'repeat': {
      headline(match.done === 0 ? 'Play it back' : "Who's next?", '', entered);
      sub.textContent = `${match.done} of ${match.length} tapped`;
      break;
    }
    case 'pass': {
      headline('Got it!', 'good', entered);
      sub.textContent = `All ${match.length} hops. The next run is one longer.`;
      // After the last tap's own note.
      if (entered) sound.good(0.25);
      break;
    }
    case 'miss': {
      headline('Missed it', 'bad', entered);
      sub.textContent =
        (who ? `That one was ${who.name}. ` : '') +
        (match.lives === 0
          ? 'That was your last life.'
          : `${match.lives} ${match.lives === 1 ? 'life' : 'lives'} left.`);
      if (entered) sound.wrong();
      break;
    }
    case 'wait': {
      headline('Wait for it…', '', entered);
      sub.textContent = `Round ${match.round}. Eyes on the table.`;
      break;
    }
    case 'flash': {
      headline('Now!', 'good', entered);
      sub.textContent = 'Find your icon and tap it';
      if (entered) sound.flash();
      break;
    }
    case 'out': {
      const out = match.justOut.map(byId).filter(p => p !== undefined);
      headline(
        out.length === 0
          ? 'Dead heat!'
          : out.length === 1
            ? `${nameHTML(out[0])} is out`
            : `${out.length} players are out`,
        out.length ? 'bad' : '',
        entered
      );
      sub.textContent =
        out.length === 0
          ? 'Nobody goes out. Again!'
          : out.some(p => p.tapMs === null)
            ? 'Not tapped in time'
            : `Slowest, at ${seconds(out[0].tapMs ?? 0)}`;
      if (entered && out.length) sound.lose();
      break;
    }
    case 'nobody': {
      headline('Nobody tapped', '', entered);
      sub.textContent = 'One more go.';
      break;
    }
    case 'paused': {
      headline('Hang on', '', entered);
      sub.textContent = 'Some phones have gone to sleep. Wake them up to carry on.';
      break;
    }
  }
}

let lastTick = -1;
function runClock(match: MatchView): void {
  const step = (): void => {
    const left = Math.max(0, Math.ceil(((match.endsAt ?? 0) - now()) / 1000));
    headline(String(left), left <= 10 ? 'hurry' : '');
    if (left !== lastTick && left <= 10 && left > 0) sound.tick();
    lastTick = left;
  };
  step();
  clock = setInterval(step, 100);
}

function renderCards(): void {
  const box = $('#cards');
  const players = S.phase === 'ready' ? here() : S.players.filter(p => p.inMatch);
  const ids = new Set(players.map(p => p.id));
  for (const [id, el] of cardEls) {
    if (ids.has(id)) continue;
    el.remove();
    cardEls.delete(id);
  }
  for (const p of players) {
    let el = cardEls.get(p.id);
    if (!el) {
      el = document.createElement('div');
      el.innerHTML = `${tileHTML(p.look)}<span class="nm"></span><span class="val"></span>`;
      cardEls.set(p.id, el);
    }
    box.appendChild(el);
    $('.nm', el).textContent = p.name;
    renderCard(p, el);
  }
  // As few rows as keep the cards a good size: 24 players make 3 rows of 8.
  const n = players.length;
  const cols = n <= 5 ? n : n <= 12 ? Math.ceil(n / 2) : Math.ceil(n / 3);
  box.style.setProperty('--cols', String(Math.max(1, cols)));
  box.style.setProperty('--k', n <= 5 ? '1' : n <= 12 ? '0.78' : '0.54');
}

function renderCard(p: PlayerView, el: HTMLElement): void {
  const { match } = S;
  const state = ['card'];
  let value = '';
  let word = false;
  if (S.phase === 'ready') {
    if (p.holding) state.push('held');
    value = p.holding ? 'Held' : 'Not yet';
    word = true;
  } else if (match) {
    if (!p.connected) state.push('away');
    if (p.out) state.push('out');
    if (match.justOut.includes(p.id) || (match.stage === 'miss' && match.turn === p.id)) {
      state.push('just');
    }
    if (match.mode === 'elimination') {
      value = p.tapMs !== null ? seconds(p.tapMs) : p.out ? 'Out' : '';
      word = p.tapMs === null;
    } else if (match.mode === 'echo') {
      // The team scores together, so the cards only show whose hop was missed.
      value = '';
    } else {
      value = String(p.score);
    }
  }
  el.className = state.join(' ');
  const val = $('.val', el);
  val.textContent = value;
  val.classList.toggle('word', word);
}

function onScore(id: string, score: number): void {
  const p = byId(id);
  const el = cardEls.get(id);
  if (!p) return;
  p.score = score;
  if (!el || S.phase !== 'play') return;
  $('.val', el).textContent = String(score);
  replay(el, 'bump');
}

// ---------------------------------------------------------------- results

function scoreText(r: ResultsView, score: number): string {
  if (r.mode === 'rush') return `${score} ${score === 1 ? 'tap' : 'taps'}`;
  if (r.mode === 'echo') return score ? `${score} hops` : 'No runs';
  return score ? `Fastest ${seconds(score)}` : 'No taps';
}

function renderResults(before: Phase | null): void {
  const r = S.results;
  if (!r) return;
  const winners = r.winners.map(byId).filter(p => p !== undefined);
  const team = r.together ? r.standings.map(s => byId(s.id)).filter(p => p !== undefined) : [];
  const shown = r.together ? team : winners;
  const best = r.standings[0]?.score ?? 0;
  const title = r.together
    ? r.mode === 'echo' && best
      ? `Longest run: ${best} hops`
      : scoreText(r, best)
    : winners.length === 0
      ? 'No winner this time. Rematch?'
      : winners.length > 4
        ? `${winners.length} players share it!`
        : winners.length > 1
          ? `${listNames(winners.map(p => p.name))} share it!`
          : `${winners[0].name} wins!`;
  $('#winner').innerHTML =
    `<div class="tiles ${shown.length > 3 ? 'many' : ''}">${shown.map(p => tileHTML(p.look)).join('')}</div>` +
    `<h2 class="res-title">${esc(title)}</h2>`;
  $('#resList').innerHTML = r.together
    ? ''
    : r.standings
        .map(s => {
          const p = byId(s.id);
          if (!p) return '';
          return (
            `<li class="${r.winners.includes(s.id) ? 'top' : ''}">` +
            `<span class="rl-place">${ordinal(s.place)}</span>${tileHTML(p.look)}` +
            `<span class="rl-name">${esc(p.name)}</span><span>${scoreText(r, s.score)}</span></li>`
          );
        })
        .join('');
  $('#resList').classList.toggle('many', r.standings.length > 8);
  $('.res-main').classList.toggle('crowd', !r.together && r.standings.length > 8);
  $('#resMode').innerHTML = `${modeIconHTML(r.mode)}${esc(modeInfo(r.mode).label)}`;
  const missing = modeInfo(S.settings?.mode ?? r.mode).minPlayers - here().length;
  $<HTMLButtonElement>('#againBtn').disabled = missing > 0;
  if (before && before !== 'results') {
    sound.fanfare();
    if (r.together ? team.length > 1 && best : winners.length) confetti(200);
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

// Ends the whole game for everyone: every phone goes back to the join screen, and this page is
// told party_not_found, which shows the ended screen.
$$('.end-game').forEach(btn =>
  twoClicks(btn, 'End game', 'Click again to end the game', () => net.end())
);
// Nothing's lost by going back before play starts, so only stopping a match needs confirming.
let stopArmed: ReturnType<typeof setTimeout> | undefined;
$('#stopBtn').addEventListener('click', () => {
  const btn = $('#stopBtn');
  if (S.phase !== 'ready' && !btn.classList.contains('armed')) {
    btn.classList.add('armed');
    btn.textContent = 'Click again to stop';
    stopArmed = setTimeout(() => {
      btn.classList.remove('armed');
      btn.textContent = 'Stop match';
    }, 3000);
    return;
  }
  clearTimeout(stopArmed);
  btn.classList.remove('armed');
  net.send({ t: 'lobby' });
});

// ---------------------------------------------------------------- keyboard

addEventListener('keydown', e => {
  if (e.target instanceof Element && e.target.closest('button, input')) return;
  // A held key mustn't start a match and then skip straight past its intro.
  if (e.key !== 'Enter' || e.repeat) return;
  if (S.phase === 'lobby' || S.phase === 'results') net.send({ t: 'start' });
  else if (S.phase === 'intro') net.send({ t: 'skip' });
});
