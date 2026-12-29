/* Big screen: the lobby, the drawing with its register and corkboard, and the results. */
import QRCode from 'qrcode';
import type {
  DrawingView,
  DrawMessage,
  LogEntry,
  LogMessage,
  MatchView,
  Phase,
  PlayerView,
  ReactMessage,
  ResultsView,
  Settings,
  SquiggleServerMessage,
  StateMessage,
} from '../../src/game/squiggle/messages';
import {
  BLANK,
  LEVEL_HELP,
  LEVEL_NAMES,
  matchMinutes,
  RISING,
  ROUND_OPTIONS,
  SECONDS_OPTIONS,
} from '../../src/game/squiggle/shared';
import {
  $,
  $$,
  avatarHTML,
  blanksHTML,
  blanksLabel,
  brushSVG,
  confetti,
  connect,
  esc,
  logoHTML,
  MIN_PLAYERS,
  partyCodeFromUrl,
  reactionSVG,
  reducedMotion,
  rememberCodeInUrl,
  runClocks,
  sound,
  starSVG,
  waitingText,
} from './common';
import { LobbyPlayers } from '../party/lobbyPlayers';
import { hostControls } from '../party/matchControls';
import { LiveSketch } from '../sketch/live';
import { Gallery, paintSketch } from '../sketch/pad';
import { rememberDealt, seenMessages } from './seenWords';

/** The latest state from the game, before the first one arrives too. */
interface HostState {
  phase: Phase | null;
  players: PlayerView[];
  settings: Settings | null;
  match?: MatchView;
  results?: ResultsView;
}

/** Puts together drawings that come whole, after this screen reloads. */
const gallery = new Gallery();
const live = new LiveSketch($<HTMLCanvasElement>('#paper'));
let S: HostState = { phase: null, players: [], settings: null };
// A new game, unless the address has the code of one this screen is already hosting (a reload).
let code: string | null = partyCodeFromUrl();
const net = connect('host', {
  onMessage,
  onEntered(party) {
    code = party.code;
    rememberCodeInUrl(code);
    document.title = `Squiggle ${code}: big screen`;
    $('#joinCode').textContent = code;
    $('#playCode').textContent = code;
    net.send({ t: 'hello', role: 'host' });
    for (const message of seenMessages()) net.send(message);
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

function showEnded(text: string): void {
  $('#endedText').textContent = text;
  $('#ended').hidden = false;
}

const byId = (id: string | null | undefined): PlayerView | undefined =>
  id ? S.players.find(p => p.id === id) : undefined;

function show(id: string): void {
  $$('.screen').forEach(el => el.classList.toggle('active', el.id === `h-${id}`));
}

const nameOf = (id: string): string => byId(id)?.name ?? 'Someone';

function onMessage(m: SquiggleServerMessage): void {
  switch (m.t) {
    case 'state':
      return applyState(m);
    case 'draw':
      return onDraw(m);
    case 'sketch': {
      const steps = gallery.receive(m);
      if (!steps) return;
      if (S.phase !== 'results') return live.load(m.id, steps);
      const whole = document.createElement('canvas');
      paintSketch(whole, steps);
      keepPrint(m.id, whole);
      return renderWall();
    }
    case 'log':
      return onLog(m);
    case 'react':
      return onReact(m);
    case 'dealt':
      return rememberDealt(m.level, m.words);
    default:
  }
}

function applyState(s: StateMessage): void {
  const prev = S;
  S = s;
  if (s.phase !== 'lobby') lobbyPlayers.letGo();
  if (s.match && s.match.id !== prev.match?.id && prev.phase !== null) prints.clear();
  const between = s.phase === 'lobby' || s.phase === 'results';
  net.setBetweenMatches(between, s.players.length);
  $('#foot').hidden = between;
  if (s.phase !== 'results') clearInterval(wallTimer);
  if (s.phase === 'lobby') {
    show('lobby');
    renderLobby();
  } else if (s.results) {
    show('results');
    renderResults(s.results, prev.phase);
  } else if (s.match) {
    show('play');
    renderPlay(s.match, s.phase, prev);
  }
}

addEventListener('resize', () => {
  if (S.phase === 'lobby') fitLobbyPlayers();
});

runClocks(
  // The word stays up for its own time, so it isn't timed on screen.
  () => (S.phase === 'reveal' ? 0 : (S.match?.endsAt ?? 0)),
  left => {
    if (left > 0 && left <= 5 && S.phase === 'draw') sound.tick();
  }
);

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
      color: { dark: '#2A0F09FF', light: '#FFFFFFFF' },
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
  const waiting = waitingText(here);
  $<HTMLButtonElement>('#startBtn').disabled = !!waiting;
  const { rounds, seconds } = S.settings ?? { rounds: 1, seconds: 60 };
  const minutes = matchMinutes(here, rounds, seconds);
  $('#startHint').textContent =
    waiting ||
    `About ${minutes} ${minutes === 1 ? 'minute' : 'minutes'}.${here < 3 ? ' Best with 3 or more.' : ''}`;
  lobbySeen = true;
}

const lobbyPlayers = new LobbyPlayers<PlayerView>($('#lobbyPlayers'), {
  draw: (look, p) => {
    look.innerHTML = `${avatarHTML(p)}<span class="nm">${esc(p.name)}</span>`;
  },
  added: () => lobbySeen && sound.pop(),
  kick: id => net.send({ t: 'kick', pid: id }),
});
function renderLobbyPlayers(): void {
  lobbyPlayers.render(S.players);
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

const chip = (v: string | number, label: string, on: boolean): string =>
  `<button type="button" class="chip" role="radio" aria-checked="${on}" data-v="${v}">${esc(label)}</button>`;

function renderSettings(): void {
  const st = S.settings;
  if (!st) return;
  const focusGroup = document.activeElement?.closest('.chips')?.id;
  $('#roundChips').innerHTML = ROUND_OPTIONS.map(v => chip(v, String(v), v === st.rounds)).join('');
  $('#secondsChips').innerHTML = SECONDS_OPTIONS.map(v =>
    chip(v, `${v} seconds`, v === st.seconds)
  ).join('');
  $('#levelChips').innerHTML = [
    ...LEVEL_NAMES.map((name, i) => [i + 1, name] as const),
    [RISING, 'Rising'] as const,
  ]
    .map(([v, name]) => chip(v, name, v === st.level))
    .join('');
  $('#levelHelp').textContent = LEVEL_HELP[st.level] ?? '';
  if (focusGroup) {
    document.querySelector<HTMLElement>(`#${focusGroup} [aria-checked="true"]`)?.focus();
  }
}

function setSetting(patch: Partial<Settings>): void {
  if (!S.settings) return;
  S.settings = { ...S.settings, ...patch };
  renderLobby();
  net.send({ t: 'settings', settings: patch });
}
const chipClick = (id: string, patch: (value: string) => Partial<Settings>): void =>
  $(id).addEventListener('click', e => {
    const b = (e.target as Element).closest<HTMLElement>('.chip');
    if (!b) return;
    setSetting(patch(b.dataset.v ?? ''));
    sound.pop();
  });
chipClick('#roundChips', v => ({ rounds: Number(v) }));
chipClick('#secondsChips', v => ({ seconds: Number(v) }));
chipClick('#levelChips', v => ({ level: Number(v) }));

// ---------------------------------------------------------------- a turn

function renderPlay(match: MatchView, phase: Phase, prev: HostState): void {
  const { turn, round, rounds, level } = match;
  const entered = phase !== prev.phase || turn.id !== prev.match?.turn.id;
  const drawer = nameOf(turn.drawer);
  live.show(turn.id);
  if (notesTurn !== turn.id) clearNotes(turn.id);
  $('#roundInfo').textContent =
    `Round ${round} of ${rounds}: ${LEVEL_NAMES[level - 1]}.${match.next ? ` Next up: ${nameOf(match.next)}.` : ''}`;

  $('#picking').hidden = phase !== 'pick';
  $('#word').hidden = phase !== 'draw';
  $('#playTitle').hidden = phase === 'draw';
  if (phase === 'pick') {
    $('#playTitle').textContent = `${drawer} is up`;
    $('#playText').textContent = 'Everyone else, get ready to guess on your phone.';
    if (entered) {
      $('#picking').innerHTML = `${avatarHTML(byId(turn.drawer) ?? {})}<p>Picking a word…</p>`;
      sound.scribble();
    }
  } else if (phase === 'draw') {
    renderBlanks(turn.blanks ?? '', entered);
    const away = byId(turn.drawer)?.connected === false;
    $('#playText').textContent = away
      ? `${drawer} has dropped out. Giving them a moment to come back.`
      : `${drawer} is drawing`;
    if (entered) sound.go();
  } else {
    const { got = 0, of = 0, word = '' } = turn;
    $('#playTitle').textContent = word;
    $('#playText').textContent = turn.dropped
      ? `${drawer} dropped out, so this one doesn't count.`
      : !got
        ? `Nobody got it. Tough one, ${drawer}.`
        : got === of
          ? 'Everyone got it!'
          : `${got} of ${of} got it`;
    if (entered) {
      keepPrint(turn.id, $<HTMLCanvasElement>('#paper'));
      sound.reveal(got > 0);
      if (got > 0 && got === of) confetti(120);
    }
  }
  renderRegister(match, phase);
}

let shownBlanks = '';
function renderBlanks(blanks: string, entered: boolean): void {
  if (blanks === shownBlanks && !entered) return;
  const hinted = !entered && blanks !== shownBlanks;
  shownBlanks = blanks;
  const box = $('#word');
  box.style.setProperty('--n', String(blanks.length));
  box.innerHTML = blanksHTML(blanks);
  box.setAttribute('aria-label', blanksLabel(blanks));
  if (hinted && blanks.includes(BLANK)) sound.hint();
}

function onDraw(m: DrawMessage): void {
  if ('step' in m) live.add(m.id, m.n, m.step);
  else if ('more' in m) live.more(m.id, m.n, m.more);
  else live.undoTo(m.id, m.undo);
}

// ---------------------------------------------------------------- the register

const rows = new Map<string, HTMLElement>();

/** Everyone by points, with whoever's drawing marked. Rows slide when the order changes. */
function renderRegister(match: MatchView, phase: Phase): void {
  const box = $('#register');
  const players = [...S.players].sort((a, b) => b.score - a.score);
  box.classList.toggle('crowd', players.length > 12);
  const before = new Map([...rows].map(([id, row]) => [id, row.offsetTop]));
  for (const [id, row] of rows) {
    if (players.some(p => p.id === id)) continue;
    row.remove();
    rows.delete(id);
  }
  players.forEach((p, i) => {
    let row = rows.get(p.id);
    if (!row) {
      row = document.createElement('div');
      row.setAttribute('role', 'listitem');
      rows.set(p.id, row);
    }
    const drawing = p.id === match.turn.drawer;
    const gain = p.gain > 0 ? `<span class="gain">+${p.gain}</span>` : '';
    const html = `${avatarHTML(p)}<b class="nm">${esc(p.name)}</b>${p.got ? starSVG() : ''}${drawing ? brushSVG() : ''}${gain}<span class="score">${p.score}</span>`;
    row.className = `row ${drawing ? 'drawing' : ''} ${p.got ? 'got' : ''} ${p.connected ? '' : 'away'}`;
    // Only when it changes, so the star doesn't pop again.
    if (row.dataset.html !== html) {
      row.dataset.html = html;
      row.innerHTML = html;
    }
    // Moving a row that's already in place would restart its animations.
    if (box.children[i] !== row) box.insertBefore(row, box.children[i] ?? null);
  });
  if (reducedMotion || phase !== 'reveal') return;
  for (const [id, row] of rows) {
    const moved = (before.get(id) ?? row.offsetTop) - row.offsetTop;
    if (!moved) continue;
    row.animate([{ transform: `translateY(${moved}px)` }, { transform: 'none' }], {
      duration: 700,
      delay: 500,
      fill: 'backwards',
      easing: 'cubic-bezier(0.34, 1.3, 0.64, 1)',
    });
  }
}

// ---------------------------------------------------------------- the corkboard

/** More than fit, so the board's always full. */
const MAX_NOTES = 24;
let notesTurn = '';
let gotSoFar = 0;

function clearNotes(turn: string): void {
  notesTurn = turn;
  gotSoFar = 0;
  $('#notes').innerHTML = '';
}

function addNote({ pid, text }: LogEntry, quiet: boolean): void {
  const player = byId(pid);
  const note = document.createElement('div');
  const got = text === undefined;
  note.className = `note ${got ? 'got' : ''}`;
  note.innerHTML = `${avatarHTML(player ?? {})}<p>${
    got
      ? `<b>${esc(player?.name ?? 'Someone')}</b> got it!`
      : `<small>${esc(player?.name ?? 'Someone')}</small>${esc(text)}`
  }</p>${got ? starSVG() : ''}`;
  const box = $('#notes');
  box.append(note);
  while (box.childElementCount > MAX_NOTES) box.firstElementChild?.remove();
  if (got) gotSoFar += 1;
  if (quiet) return;
  if (got) sound.got(gotSoFar - 1);
  else sound.pin();
}

function onLog(m: LogMessage): void {
  if (m.all || m.turn !== notesTurn) clearNotes(m.turn);
  for (const entry of m.entries) addNote(entry, m.all);
}

function onReact(m: ReactMessage): void {
  const box = $('#paper').getBoundingClientRect();
  const floater = document.createElement('div');
  floater.className = 'floater';
  floater.innerHTML = reactionSVG(m.e);
  floater.style.left = `${box.left + box.width * (0.08 + Math.random() * 0.84)}px`;
  floater.style.top = `${box.top + box.height * 0.95}px`;
  document.body.append(floater);
  setTimeout(() => floater.remove(), 1700);
}

// ---------------------------------------------------------------- results

/** Small copies of the match's drawings, for the gallery. */
const prints = new Map<string, HTMLCanvasElement>();
const PRINT_WIDTH = 360;

function keepPrint(id: string, from: HTMLCanvasElement): void {
  const print = document.createElement('canvas');
  print.width = PRINT_WIDTH;
  print.height = Math.round((PRINT_WIDTH * from.height) / from.width);
  const g = print.getContext('2d');
  if (!g) return;
  g.imageSmoothingQuality = 'high';
  g.drawImage(from, 0, 0, print.width, print.height);
  prints.set(id, print);
}

/** How many drawings go up at once. Any more take turns. */
const WALL_SIZE = 8;
const WALL_MS = 7000;
let wallPage = 0;
let wallTimer: ReturnType<typeof setInterval> | undefined;

/** The widest the drawings can be, in rem, for a page of them to fit the wall. */
function printWidth(count: number): number {
  let best = 0;
  for (let columns = 1; columns <= count; columns += 1) {
    const height = 44 / Math.ceil(count / columns) - 7;
    best = Math.max(best, Math.min(53 / columns - 2.1, height / 1.2));
  }
  return Math.min(best, 22);
}

function renderWall(): void {
  const { results } = S;
  if (!results) return;
  const { drawings, favourite } = results;
  // The favourite goes up first.
  const all = [...drawings].sort((a, b) => Number(b.id === favourite) - Number(a.id === favourite));
  const pages = Math.max(1, Math.ceil(all.length / WALL_SIZE));
  wallPage %= pages;
  const wall = $('#wall');
  wall.style.setProperty('--w', `${printWidth(Math.min(all.length, WALL_SIZE))}rem`);
  wall.replaceChildren(
    ...all
      .slice(wallPage * WALL_SIZE, (wallPage + 1) * WALL_SIZE)
      .map((drawing, i) => printCard(drawing, i, drawing.id === favourite))
  );
  if (!all.length) wall.textContent = 'No drawings this time.';
}

function printCard(drawing: DrawingView, index: number, favourite: boolean): HTMLElement {
  const card = document.createElement('figure');
  card.className = `print ${favourite ? 'favourite' : ''}`;
  card.style.animationDelay = `${0.1 + index * 0.08}s`;
  card.style.rotate = `${((index * 37) % 5) - 2}deg`;
  const print = prints.get(drawing.id);
  const picture = print ?? document.createElement('canvas');
  picture.setAttribute('role', 'img');
  picture.setAttribute('aria-label', `${drawing.word}, by ${nameOf(drawing.pid)}`);
  const caption = document.createElement('figcaption');
  caption.innerHTML = `<b>${esc(drawing.word)}</b><span>${esc(nameOf(drawing.pid))}</span>`;
  card.append(picture, caption);
  if (favourite) {
    const ribbon = document.createElement('span');
    ribbon.className = 'ribbon';
    ribbon.textContent = "Room's favourite";
    card.append(ribbon);
  }
  return card;
}

function renderResults(results: ResultsView, prevPhase: Phase | null): void {
  controls.showResults(S.players.filter(p => p.connected).length, MIN_PLAYERS);
  if (prevPhase === 'results') return;
  const { ranking, drawings } = results;
  const winners = ranking.filter(r => r.place === 1 && r.score > 0);
  $('#resTitle').textContent = !winners.length
    ? 'Nobody scored. Rematch?'
    : winners.length === 1
      ? `${nameOf(winners[0].pid)} wins!`
      : `${winners.length} winners!`;
  // Second, first, third, as on a podium.
  $('#podium').innerHTML = [1, 0, 2]
    .filter(i => ranking[i])
    .map(i => {
      const { pid, place, score } = ranking[i];
      return `<div class="step p${place}">${avatarHTML(byId(pid) ?? {})}<b class="nm">${esc(nameOf(pid))}</b><div class="block"><b>${place}</b><span>${score}</span></div></div>`;
    })
    .join('');
  const rest = $('#rest');
  rest.innerHTML = ranking
    .slice(3)
    .map(
      r =>
        `<div class="row"><span class="place">${r.place}</span>${avatarHTML(byId(r.pid) ?? {})}<b class="nm">${esc(nameOf(r.pid))}</b><span class="score">${r.score}</span></div>`
    )
    .join('');
  rest.classList.toggle('crowd', ranking.length > 11);
  wallPage = 0;
  renderWall();
  clearInterval(wallTimer);
  if (drawings.length > WALL_SIZE) {
    wallTimer = setInterval(() => {
      wallPage += 1;
      renderWall();
    }, WALL_MS);
  }
  if (prevPhase) {
    sound.fanfare();
    if (winners.length) confetti(200);
  }
}

const controls = hostControls(net, {
  betweenMatches: () => S.phase === 'lobby' || S.phase === 'results',
});
$('#skipBtn').addEventListener('click', () => net.send({ t: 'skip' }));

// Last, once everything above is ready for the game's messages.
if (code) net.enter(code);
else net.host('squiggle', new URLSearchParams(location.search).get('name') || '');
