/* Big screen: lobby, live round, the word-by-word reveal and the podium. */
import QRCode from 'qrcode';
import type {
  FoundMessage,
  Phase,
  PlayerView,
  ResultsView,
  RevealView,
  RoundView,
  Scoring,
  Settings,
  StateMessage,
  WobbleServerMessage,
} from '../../src/game/wobble/messages';
import { points, SCORING_MODES } from '../../src/game/wobble/shared';
import {
  $,
  $$,
  avatarHTML,
  buildBoard,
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

const TIMES: [number, string][] = [
  [30, '30 sec'],
  [60, '1 min'],
  [120, '2 min'],
  [180, '3 min'],
  [300, '5 min'],
  [600, '10 min'],
];
const LENS = [2, 3, 4, 5, 6];
const PLAY: readonly (Phase | null)[] = ['countdown', 'playing', 'timesup'];

/** The latest state from the game, before the first one arrives too. */
interface HostState {
  phase: Phase | null;
  players: PlayerView[];
  settings: Settings | null;
  round?: RoundView;
  reveal?: RevealView;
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
    document.title = `Wobble ${code}: big screen`;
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
else net.host('wobble', new URLSearchParams(location.search).get('name') || '');

function showEnded(text: string): void {
  $('#endedText').textContent = text;
  $('#ended').hidden = false;
}

const rem = (): number => parseFloat(getComputedStyle(document.documentElement).fontSize);
const byId = (): Record<string, PlayerView | undefined> =>
  Object.fromEntries(S.players.map(p => [p.id, p]));

function show(id: string): void {
  $$('.screen').forEach(el => el.classList.toggle('active', el.id === `h-${id}`));
}

function onMessage(m: WobbleServerMessage): void {
  switch (m.t) {
    case 'state':
      return applyState(m);
    case 'found':
      return onFound(m);
    case 'reveal':
      return onRevealStep(m, false);
    case 'revealCtl':
      return onRevealCtl(m);
    default:
  }
}

function applyState(s: StateMessage): void {
  const prev = S.phase;
  S = s;
  net.setBetweenMatches(s.phase === 'lobby' || s.phase === 'results', s.players.length);
  if (s.phase === 'lobby') {
    show('lobby');
    renderLobby();
  } else if (PLAY.includes(s.phase)) {
    show('play');
    renderPlay(prev);
  } else if (s.phase === 'reveal') {
    show('reveal');
    renderReveal();
  } else if (s.phase === 'results') {
    show('results');
    renderResults(prev);
  }
}

addEventListener('resize', () => {
  if (PLAY.includes(S.phase)) layoutPlay();
  if (S.phase === 'reveal') layoutReveal();
  if (S.phase === 'results') layoutMissed();
  if (S.phase === 'lobby') fitLobbyPlayers();
  liveRace.relayout();
  scoreRace.relayout();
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
// unlock listener in common.ts starts sound on that same press, before the pill hears the click, so
// the pill can't tell from the sound's state alone whether to start it or to mute it.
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
      color: { dark: '#16207AFF', light: '#FFFFFFFF' },
    }).then(svg => {
      if (qrFor === url) {
        $<HTMLImageElement>('#qr').src =
          `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
      }
    });
  }
  renderLobbyPlayers();
  renderSettings();
  const ready = S.players.some(p => p.connected);
  $<HTMLButtonElement>('#startBtn').disabled = !ready;
  $('#startHint').textContent = ready ? 'or press Enter' : 'Waiting for someone to join';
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
  box.classList.toggle('many', S.players.length > 10);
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
  const sizeRange = $<HTMLInputElement>('#sizeRange');
  $('#sizeVal').textContent = `${st.size}×${st.size}`;
  if (document.activeElement !== sizeRange) sizeRange.value = String(st.size);
  const known = TIMES.some(([v]) => v === st.duration);
  $('#timeChips').innerHTML =
    TIMES.map(([v, l]) => chip(v, l, v === st.duration)).join('') +
    (known ? '' : chip(st.duration, fmtDuration(st.duration), true));
  $('#lenChips').innerHTML = LENS.map(v => chip(v, `${v} letters`, v === st.minLen)).join('');
  $('#scoreChips').innerHTML = SCORING_MODES.map(mode =>
    chip(mode.id, mode.label, mode.id === st.scoring)
  ).join('');
  $('#scoreHelp').textContent = (
    SCORING_MODES.find(mode => mode.id === st.scoring) || SCORING_MODES[0]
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
chipClick('#timeChips', v => ({ duration: Number(v) }));
chipClick('#lenChips', v => ({ minLen: Number(v) }));
chipClick('#scoreChips', v => ({ scoring: v as Scoring }));
$$('[data-size]').forEach(b =>
  b.addEventListener('click', () => {
    if (!S.settings) return;
    setSetting({ size: Math.max(3, Math.min(10, S.settings.size + Number(b.dataset.size))) });
    sound.blip(S.settings.size - 3);
  })
);
$<HTMLInputElement>('#sizeRange').addEventListener('input', e =>
  setSetting({ size: Number((e.target as HTMLInputElement).value) })
);

$('#startBtn').addEventListener('click', () => net.send({ t: 'start' }));

// ---------------------------------------------------------------- race list

interface RaceItem {
  id: string;
  name: string;
  avatar: string;
  color: string;
  connected: boolean;
  value: number;
  /** Join order, which breaks ties. */
  order: number;
}

interface Race {
  reset(): void;
  /** Lays the rows out again for the box's size now, after a resize. */
  relayout(): void;
  update(items: RaceItem[], lit?: Set<string>): void;
}

function Race(el: HTMLElement): Race {
  const rows = new Map<string, HTMLElement>();
  const last = new Map<string, number>();
  let shown: { items: RaceItem[]; lit: Set<string> } = { items: [], lit: new Set() };

  // Rows fill the box's height, down to a size whose text still reads from the sofa. Past that the
  // list splits into two columns if the box is wide enough. The text scales with the rows (--k).
  function layout(count: number) {
    const r = rem();
    const full = 3.6 * r;
    const height = el.clientHeight;
    let cols = 1;
    let rowH = Math.min(full, height / Math.max(1, count));
    let k = rowH / (2.6 * r);
    if (k < 0.6 && count > 1 && el.clientWidth / 2 >= 11 * r) {
      cols = 2;
      rowH = Math.min(full, height / Math.ceil(count / 2));
      k = Math.min(0.85, rowH / (2.6 * r));
    }
    return { cols, rowH, k: Math.max(0.4, Math.min(1, k)), perCol: Math.ceil(count / cols) };
  }

  function update(items: RaceItem[], lit = new Set<string>()): void {
    shown = { items, lit };
    const sorted = [...items].sort((a, b) => b.value - a.value || a.order - b.order);
    const max = Math.max(1, ...items.map(i => i.value));
    const { cols, rowH, k, perCol } = layout(items.length);
    el.style.setProperty('--h', `${rowH}px`);
    el.style.setProperty('--k', k.toFixed(3));
    el.classList.toggle('two', cols === 2);
    const ids = new Set(items.map(i => i.id));
    for (const [id, row] of rows) {
      if (!ids.has(id)) {
        row.remove();
        rows.delete(id);
      }
    }
    sorted.forEach((it, idx) => {
      let row = rows.get(it.id);
      if (!row) {
        row = document.createElement('div');
        row.className = 'row';
        row.innerHTML =
          '<span class="avatar"><span></span></span><span class="nm"></span><span class="val"></span>';
        el.appendChild(row);
        rows.set(it.id, row);
      }
      row.style.setProperty('--c', it.color);
      $('.avatar', row).style.setProperty('--c', it.color);
      $('.avatar span', row).textContent = it.avatar;
      $('.nm', row).textContent = it.name;
      $('.val', row).textContent = String(it.value);
      const col = Math.floor(idx / perCol);
      row.style.transform = `translate(calc(${col} * (100% + 0.8rem)), ${(idx % perCol) * rowH}px)`;
      row.style.setProperty('--fill', (it.value / max).toFixed(3));
      row.classList.toggle('away', it.connected === false);
      row.classList.toggle('lit', lit.has(it.id));
      const before = last.get(it.id);
      if (before !== undefined && it.value > before) {
        row.classList.remove('hit');
        reflow(row);
        row.classList.add('hit');
      }
      last.set(it.id, it.value);
    });
  }

  return {
    reset() {
      el.innerHTML = '';
      rows.clear();
      last.clear();
      shown = { items: [], lit: new Set() };
    },
    relayout() {
      if (shown.items.length && el.clientHeight) update(shown.items, shown.lit);
    },
    update,
  };
}
const liveRace = Race($('#liveRace'));
const scoreRace = Race($('#scoreRace'));

// ---------------------------------------------------------------- play

const hBoard = $('#hBoard');
const P = {
  /** The round on the board, by its start time. */
  key: null as number | null,
  n: 0,
  dice: [] as HTMLElement[],
  tiles: null as string[] | null,
  lastCount: 0,
  ticking: false,
  clockTxt: '',
};

function layoutPlay(): void {
  const stage = $('#playStage');
  if (P.n) fitBoard(hBoard, P.n, stage.clientWidth, stage.clientHeight, 150);
}

let overlayTimer: ReturnType<typeof setTimeout> | undefined;
function overlay(text: string, ms?: number, cls = ''): void {
  const el = $('#hOverlay');
  clearTimeout(overlayTimer);
  el.innerHTML = `<div class="big ${cls}">${esc(text)}</div>`;
  if (ms) {
    overlayTimer = setTimeout(() => {
      el.firstElementChild?.classList.add('out');
      overlayTimer = setTimeout(() => (el.innerHTML = ''), 350);
    }, ms);
  }
}

function renderPlay(prev: Phase | null): void {
  const r = S.round;
  if (!r) return;
  if (P.key !== r.startsAt) {
    P.key = r.startsAt;
    P.n = r.size;
    P.tiles = null;
    P.lastCount = 0;
    P.dice = buildBoard(hBoard, r.size, null);
    hBoard.classList.remove('slump', 'rattle');
    $('#hOverlay').innerHTML = '';
    $('#hype').innerHTML = '';
    liveRace.reset();
    resetEndBtn();
    requestAnimationFrame(layoutPlay);
  }
  if (S.phase === 'countdown') {
    if (!reducedMotion) hBoard.classList.add('rattle');
    if (prev !== 'countdown') sound.rattle(Math.max(0.4, (r.startsAt - now()) / 1000 - 0.15));
  } else {
    hBoard.classList.remove('rattle');
    if (!P.tiles && r.tiles) {
      P.tiles = r.tiles;
      setLetters(P.dice, r.tiles, prev === 'countdown');
      if (prev === 'countdown') {
        overlay('Go!', 700);
        sound.go();
      }
    }
  }
  if (S.phase === 'timesup' && prev === 'playing') {
    hBoard.classList.add('slump');
    overlay("Time's up!", 0, 'words');
    sound.buzzer();
  }
  $('#endBtn').hidden = S.phase !== 'playing';
  updateLiveRace();
  if (!P.ticking) {
    P.ticking = true;
    requestAnimationFrame(tickPlay);
  }
}

function tickPlay(): void {
  const r = S.round;
  if (!PLAY.includes(S.phase) || !r) {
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
  $('#hTimeFill').style.transform = `scaleX(${left / total})`;
  const txt = fmtTime(left);
  if (txt !== P.clockTxt) {
    P.clockTxt = txt;
    $('#hClock').textContent = txt;
    const sec = Math.ceil(left / 1000);
    if (S.phase === 'playing' && sec > 0 && sec <= 10) sound.tick(sec <= 5);
  }
  $('#h-play').classList.toggle('hurry', S.phase === 'playing' && left <= 10_000);
  requestAnimationFrame(tickPlay);
}

function updateLiveRace(): void {
  liveRace.update(
    S.players
      .filter(p => p.played || p.connected)
      .map((p, order) => ({ ...p, order, value: p.count }))
  );
}

function onFound(m: FoundMessage): void {
  const p = S.players.find(x => x.id === m.pid);
  if (!p || !PLAY.includes(S.phase) || !S.round) return;
  p.count = m.count;
  p.played = true;
  updateLiveRace();
  if (m.len >= Math.max(6, S.round.minLen + 3)) {
    const hype = $('#hype');
    const el = document.createElement('div');
    el.className = 'toast';
    el.innerHTML = `${avatarHTML(p)}<span>${esc(p.name)} found a ${m.len}-letter word${m.len >= 8 ? '!!' : '!'}</span>`;
    hype.appendChild(el);
    while (hype.children.length > 3) hype.children[0].remove();
    setTimeout(() => {
      el.classList.add('out');
      setTimeout(() => el.remove(), 400);
    }, 3500);
    sound.ding(m.len);
  } else {
    sound.tone(900 + Math.random() * 300, 0.05, { vol: 0.08 });
  }
}

let endArmed: ReturnType<typeof setTimeout> | null = null;
const endBtn = $('#endBtn');
function resetEndBtn(): void {
  if (endArmed) clearTimeout(endArmed);
  endArmed = null;
  endBtn.classList.remove('armed');
  endBtn.textContent = 'End round now';
}
endBtn.addEventListener('click', () => {
  if (endArmed) {
    resetEndBtn();
    net.send({ t: 'end' });
    return;
  }
  endArmed = setTimeout(resetEndBtn, 3000);
  endBtn.classList.add('armed');
  endBtn.textContent = 'Click again to end';
});

// ---------------------------------------------------------------- reveal

const rBoard = $('#rBoard');
const R = {
  /** The round on the board, by its start time. */
  key: null as number | null,
  n: 0,
  dice: [] as HTMLElement[],
  lastIndex: null as number | null,
};

function layoutReveal(): void {
  const wrap = $('#rvBoardWrap');
  if (R.n) fitBoard(rBoard, R.n, wrap.clientWidth, wrap.clientHeight, 110);
}

function renderReveal(): void {
  const r = S.round;
  const rv = S.reveal;
  if (!r) return;
  if (R.key !== r.startsAt) {
    R.key = r.startsAt;
    R.n = r.size;
    R.lastIndex = null;
    R.dice = buildBoard(rBoard, r.size, r.tiles);
    scoreRace.reset();
    $('#rvFinders').innerHTML = '';
    $('#rvNote').textContent = '';
    $('#rvStage').innerHTML =
      rv && rv.words === 0
        ? '<div class="group-splash"><p class="g-big">No words this time</p><p class="g-sub">Nobody found a single one. Go again?</p></div>'
        : '<div class="group-splash"><p class="g-big">Let\'s see what you found</p></div>';
    layoutReveal();
    if (!reducedMotion) sound.whoosh();
  }
  if (!rv) return;
  onRevealCtl(rv);
  if (rv.step && rv.index !== R.lastIndex) onRevealStep({ ...rv, duration: 900 }, true);
  else updateScores(rv.scores || {});
  updateProgress(rv);
}

function updateScores(scores: Record<string, number>, lit = new Set<string>()): void {
  scoreRace.update(
    S.players.flatMap((p, order) => {
      const value = scores[p.id] as number | undefined;
      return value === undefined ? [] : [{ ...p, order, value }];
    }),
    lit
  );
}

function updateProgress(m: RevealView): void {
  $('#rvProgress').style.width = `${(m.wordIndex / Math.max(1, m.words)) * 100}%`;
  $('#rvCount').textContent = m.words ? `Word ${m.wordIndex} of ${m.words}` : '';
}

function clearBoard(): void {
  R.dice.forEach(d => d.classList.remove('lit'));
  rBoard.classList.remove('dim');
  drawPath(rBoard, R.n, []);
  reflow(rBoard);
}

/** Shows a step of the reveal, which lasts `duration` ms (from the game, or a guess on a reload). */
function onRevealStep(m: RevealView & { duration?: number }, fromState: boolean): void {
  if (S.phase !== 'reveal' || !m.step) return;
  R.lastIndex = m.index;
  S.reveal = { ...S.reveal, ...m };
  const step = m.step;
  const dur = m.duration || 900;
  const stage = $('#rvStage');
  const finders = $('#rvFinders');
  const note = $('#rvNote');
  const pace = Math.min(1, dur / 1200); // squash animations when the reveal runs fast
  updateProgress(m);

  if (step.kind === 'group') {
    clearBoard();
    stage.innerHTML = `<div class="group-splash"><p class="g-big">${lenName(step.len)}</p><p class="g-sub">${step.count} found</p></div>`;
    finders.innerHTML = '';
    note.textContent = '';
    updateScores(m.scores);
    if (!fromState) sound.whoosh();
    return;
  }

  const letters = [...step.word.toUpperCase()];
  const t = Math.floor(Math.min(7 * rem(), $('#rvCenter').clientWidth / (letters.length * 1.12)));
  stage.style.setProperty('--anim', `${(0.35 * pace).toFixed(3)}s`);
  stage.innerHTML =
    `<div class="rv-stage-inner"><div class="rv-word${step.cancelled ? ' cancelled' : ''}">` +
    letters
      .map(
        (ch, k) =>
          `<span class="die" style="--t:${t}px;--r:${(Math.random() * 24 - 12).toFixed(0)}deg;animation-delay:${(k * 0.045 * pace).toFixed(3)}s"><span>${ch}</span></span>`
      )
      .join('') +
    `</div>${step.cancelled ? '<div class="stamp">Shared!</div>' : ''}</div>`;

  const players = byId();
  finders.innerHTML = step.finders
    .map((id, k) => {
      const p = players[id];
      if (!p) return '';
      return (
        `<div class="finder${step.each === 0 ? ' zero' : ''}" style="--c:${p.color};animation-delay:${((0.15 + k * 0.08) * pace).toFixed(3)}s">` +
        `${avatarHTML(p)}<span>${esc(p.name)}</span><span class="pts">+${step.each}</span></div>`
      );
    })
    .join('');

  const playing = Object.keys(m.scores || {}).length;
  note.textContent = step.cancelled
    ? `${step.finders.length} players found it, so nobody scores`
    : step.doubled
      ? 'Solo find, double points'
      : step.finders.length > 1 && step.finders.length === playing
        ? 'Everyone got this one'
        : step.finders.length === 1 && playing > 1
          ? 'Only one player spotted this'
          : '';

  clearBoard();
  rBoard.classList.add('dim');
  const per = Math.min(0.08, ((dur / 1000) * 0.4) / step.path.length);
  step.path.forEach((i, k) => {
    const d = R.dice[i];
    if (!d) return;
    d.style.setProperty('--ld', `${(k * per).toFixed(3)}s`);
    d.classList.add('lit');
  });
  drawPath(rBoard, R.n, step.path, 'var(--sun)', { animate: Math.min(450, dur * 0.4) });
  updateScores(m.scores, new Set(step.finders));

  if (!fromState) {
    sound.pop();
    const dings = dur < 450 ? 1 : Math.min(4, step.finders.length);
    for (let k = 0; k < dings; k++) {
      setTimeout(
        () => (step.cancelled ? sound.bad() : sound.ding(step.len)),
        (120 + k * 90) * pace
      );
    }
  }
}

function onRevealCtl(m: { speed: number; paused: boolean }): void {
  if (S.reveal) Object.assign(S.reveal, { speed: m.speed, paused: m.paused });
  $('#pauseBtn').textContent = m.paused ? 'Resume' : 'Pause';
  $('#speedBtn').textContent = `Speed ${m.speed}×`;
}

const togglePause = (): void => {
  net.send({ t: 'reveal', action: S.reveal && S.reveal.paused ? 'resume' : 'pause' });
};
const cycleSpeed = (): void => {
  const cur = (S.reveal && S.reveal.speed) || 1;
  net.send({ t: 'reveal', action: 'speed', speed: cur === 1 ? 2 : cur === 2 ? 4 : 1 });
};
const skip = (): void => {
  net.send({ t: 'reveal', action: 'skip' });
};
$('#pauseBtn').addEventListener('click', togglePause);
$('#speedBtn').addEventListener('click', cycleSpeed);
$('#skipBtn').addEventListener('click', skip);

// ---------------------------------------------------------------- results

const mBoard = $('#mBoard');
const M = {
  /** The round on the board, by its start time. */
  key: null as number | null,
  n: 0,
  dice: [] as HTMLElement[],
  timer: undefined as ReturnType<typeof setTimeout> | undefined,
  idx: 0,
  celebrated: null as number | null,
};

function layoutMissed(): void {
  const box = $('.missed-board');
  if (M.n) fitBoard(mBoard, M.n, box.clientWidth, box.clientHeight, 70);
}

function renderResults(prev: Phase | null): void {
  const res = S.results;
  const r = S.round;
  if (!res || !r) return;
  const players = byId();
  const st = res.standings.filter(s => players[s.id]);

  const winners = st.filter(s => s.rank === 1);
  $('#resTitle').textContent = !st.length
    ? 'Nobody played this round'
    : st[0].score === 0
      ? 'Nobody scored. Rematch?'
      : winners.length > 1
        ? "It's a tie!"
        : `${players[st[0].id]?.name} wins!`;

  const pod = (s: (typeof st)[number] | undefined, pos: number): string => {
    const p = s && players[s.id];
    if (!s || !p) return '';
    return (
      `<div class="pod r${pos}">${s.rank === 1 ? '<div class="crown">👑</div>' : ''}${avatarHTML(p)}` +
      `<div class="nm">${esc(p.name)}</div><div class="sc">${s.score} pts from ${s.count} ${s.count === 1 ? 'word' : 'words'}</div>` +
      `<div class="block">${s.rank}</div></div>`
    );
  };
  $('#podium').innerHTML = pod(st[1], 2) + pod(st[0], 1) + pod(st[2], 3);
  $('#resRest').innerHTML = st
    .slice(3)
    .map(s => {
      const p = players[s.id];
      if (!p) return '';
      return `<li><span class="rk">${ordinal(s.rank)}</span>${avatarHTML(p)}<span>${esc(p.name)}</span><b>${s.score}</b></li>`;
    })
    .join('');

  let stat = `Together you found <b>${res.found}</b> of the <b>${res.possible}</b> words hiding on this board.`;
  if (res.longest) {
    const who = res.longest.finders.flatMap(id => {
      const p = players[id];
      return p ? [esc(p.name)] : [];
    });
    const credit =
      who.length > 3
        ? `${who.length} of you`
        : who.length > 1
          ? `${who.slice(0, -1).join(', ')} and ${who[who.length - 1]}`
          : who[0];
    stat += ` Longest find: <b>${esc(res.longest.word.toUpperCase())}</b> by ${credit}.`;
  }
  $('#resStat').innerHTML = stat;

  if (M.key !== r.startsAt) {
    M.key = r.startsAt;
    M.n = r.size;
    M.dice = buildBoard(mBoard, r.size, r.tiles);
    M.idx = 0;
    requestAnimationFrame(() => {
      layoutMissed();
      cycleMissed();
    });
  }
  const none = !res.missed.length;
  $('#missedBox h3').textContent = none
    ? 'You found every word on the board. Unbelievable.'
    : 'The ones that got away';
  $('.missed-board').hidden = none;
  $('#missedWord').hidden = none;

  if (M.celebrated !== r.startsAt && prev === 'reveal' && st.length && st[0].score > 0) {
    M.celebrated = r.startsAt;
    confetti(220);
    sound.fanfare();
  }
}

function cycleMissed(): void {
  clearTimeout(M.timer);
  if (S.phase !== 'results' || !S.results || !S.results.missed.length) return;
  const list = S.results.missed;
  const m = list[M.idx++ % list.length];
  M.dice.forEach(d => d.classList.remove('lit'));
  mBoard.classList.add('dim');
  reflow(mBoard);
  m.path.forEach(i => M.dice[i]?.classList.add('lit'));
  drawPath(mBoard, M.n, m.path, 'var(--sun)', { animate: 500 });
  const pts = points(m.word.length);
  $('#missedWord').innerHTML =
    `${esc(m.word.toUpperCase())}<span>worth ${pts} ${pts === 1 ? 'point' : 'points'}</span>`;
  M.timer = setTimeout(cycleMissed, 2800);
}

$('#againBtn').addEventListener('click', () => net.send({ t: 'start' }));
$('#lobbyBtn').addEventListener('click', () => net.send({ t: 'lobby' }));

// Ends the whole game for everyone: the server sends every phone back to the join screen and
// answers this page with party_not_found, which shows the ended screen. Click twice, like endBtn.
$$('.end-game').forEach(btn => {
  let armed: ReturnType<typeof setTimeout> | null = null;
  const reset = () => {
    if (armed) clearTimeout(armed);
    armed = null;
    btn.classList.remove('armed');
    btn.textContent = 'End game';
  };
  btn.addEventListener('click', () => {
    if (armed) {
      reset();
      net.end();
      return;
    }
    armed = setTimeout(reset, 3000);
    btn.classList.add('armed');
    btn.textContent = 'Click again to end the game';
  });
});

// ---------------------------------------------------------------- keyboard

addEventListener('keydown', e => {
  if (e.target instanceof Element && e.target.closest('button, input')) return;
  const k = e.key.toLowerCase();
  if ((S.phase === 'lobby' || S.phase === 'results') && k === 'enter') net.send({ t: 'start' });
  if (S.phase === 'reveal') {
    if (k === ' ') {
      e.preventDefault();
      togglePause();
    } else if (k === 'f') cycleSpeed();
    else if (k === 's') skip();
  }
});
