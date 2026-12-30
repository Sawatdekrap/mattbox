/* Gauntlet's big screen: the lobby and QR code, each minigame's intro, live progress, results, music. */
import QRCode from 'qrcode';
import { countPlan } from '../../src/game/gauntlet/count';
import { ballSlotAfter, cupsPlan } from '../../src/game/gauntlet/cups';
import {
  formatScore,
  formatThreshold,
  instructionFor,
  LIVES,
  MINIGAME_IDS,
  MINIGAMES,
  splitPlan,
  splitShare,
} from '../../src/game/gauntlet/minigames';
import type {
  Detail,
  EventKind,
  MinigameId,
  Point,
  SplitPlan,
} from '../../src/game/gauntlet/minigames';
import { tracePlan } from '../../src/game/gauntlet/trace';
import type { TracePlan } from '../../src/game/gauntlet/trace';
import { tutorialMs, tutorialSteps } from '../../src/game/gauntlet/tutorials';
import { music } from './audio';
import type { AudioMode, Mood } from './audio';
import {
  $,
  avatar,
  confetti,
  connect,
  el,
  fitFont,
  hearts,
  icon,
  namesReadable,
  now,
  overflows,
  partyCodeFromUrl,
  placeOf,
  rememberCodeInUrl,
  replay,
  showScreen,
  skipVotes,
  sound,
  svg,
  svgEl,
} from './common';
import { LobbyPlayers } from '../party/lobbyPlayers';
import { hostControls } from '../party/matchControls';
import type { Phase, PlayerView, ResultRowView, ResultsView, RoundView, StateView } from './common';
import { bigText, burst, centerOf, flash, floatText, shake, shockwave } from './fx';
import { cutPath, longLine, toPath } from './games/split';
import { hand, phone } from './tutorial/art';
import './tutorial/tutorial.css';

let state: StateView | null = null;
let code: string | null = partyCodeFromUrl();
/** Live numbers from phones during play, by player id. */
const live = new Map<string, { value: number | null; final: boolean }>();
/** How many medals each player has won this round, by player id. */
const medals = new Map<string, number>();

const net = connect('host', {
  onMessage(message) {
    switch (message.t) {
      case 'state': {
        applyState(message as unknown as StateView);
        break;
      }
      case 'progress': {
        onProgress(message);
        break;
      }
      case 'event': {
        onEvent(message);
        // No default
        break;
      }
    }
  },
  onEntered(party) {
    code = party.code;
    rememberCodeInUrl(code);
    document.title = `Gauntlet ${code}: big screen`;
    $('#joinCode').textContent = code;
    $('#cornerCode').textContent = code;
    net.send({ t: 'hello' });
    const saved = savedGames();
    if (saved) net.send({ t: 'games', games: saved });
    if (savedTutorials() === false) net.send({ t: 'tutorials', on: false });
  },
  onStatus(connected) {
    $('#conn').hidden = connected;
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
else net.host('gauntlet', new URLSearchParams(location.search).get('name') ?? '');

function showEnded(text: string): void {
  $('#endedText').textContent = text;
  $('#ended').hidden = false;
}

// ---------------------------------------------------------------- controls

const controls = hostControls(net, {
  betweenMatches: () => state?.phase === 'lobby' || state?.phase === 'winner',
  onStart: () => sound.unlock(),
});

// Browsers only start sound after a click or key press, so the big screen asks for one.
const MODES: AudioMode[] = ['all', 'sfx', 'off'];
const MODE_LABELS: Record<AudioMode, string> = {
  all: 'Music + sound',
  sfx: 'Sound only',
  off: 'Muted',
};
const soundButton = $('#soundBtn');
const soundGate = $('#soundGate');
const renderSound = () => {
  const waiting = !sound.running && sound.mode !== 'off';
  soundButton.textContent = waiting ? 'Click for sound' : MODE_LABELS[sound.mode];
  soundButton.classList.toggle('off', waiting || sound.mode === 'off');
  soundGate.hidden = !waiting;
};
soundButton.addEventListener('click', () => {
  if (sound.running) sound.setMode(MODES[(MODES.indexOf(sound.mode) + 1) % MODES.length]);
  sound.unlock();
  setTimeout(renderSound, 150);
});
const wake = (event: Event) => {
  if (event.target === soundButton) return;
  sound.unlock();
  setTimeout(renderSound, 150);
};
addEventListener('pointerdown', wake);
addEventListener('keydown', wake);
setInterval(renderSound, 1000);
renderSound();

const MOODS: Record<Phase, Mood> = {
  lobby: 'lobby',
  announce: 'lobby',
  tutorial: 'lobby',
  intro: 'intro',
  play: 'play',
  results: 'results',
  winner: 'winner',
};

// ---------------------------------------------------------------- state

function applyState(next: StateView): void {
  const previous = state;
  state = next;
  net.setBetweenMatches(next.phase === 'lobby' || next.phase === 'winner', next.players.length);
  const changed = previous?.phase !== next.phase || previous.round?.n !== next.round?.n;
  document.body.dataset.phase = next.phase;
  if (next.phase !== 'lobby') lobbyPlayers.letGo();
  if (changed) music.set(MOODS[next.phase], next.round?.n ?? 0);
  switch (next.phase) {
    case 'lobby': {
      showScreen('h-lobby');
      renderLobby();
      break;
    }
    case 'announce': {
      showScreen('h-intro');
      renderIntro(next.round!, changed);
      break;
    }
    case 'tutorial': {
      showScreen('h-tutorial');
      renderTutorial(next.round!, changed);
      break;
    }
    case 'intro': {
      if (changed) {
        live.clear();
        medals.clear();
      }
      showScreen('h-intro');
      renderIntro(next.round!, changed);
      break;
    }
    case 'play': {
      if (changed) {
        for (const id of next.round!.finished ?? [])
          live.set(id, { value: live.get(id)?.value ?? null, final: true });
      }
      showScreen('h-play');
      renderPlay(next.round!, changed);
      break;
    }
    case 'results': {
      showScreen('h-results');
      if (changed) renderResults();
      break;
    }
    case 'winner': {
      showScreen('h-winner');
      if (changed) renderWinner();
      controls.showResults(next.players.filter(p => p.connected).length);
      break;
    }
  }
}

// ---------------------------------------------------------------- lobby

function joinUrl(withCode: boolean): string {
  const url = new URL('./', location.href);
  if (withCode && code) url.searchParams.set('code', code);
  return url.toString();
}

let qrFor: string | null = null;
const seenInLobby = new Set<string>();
const lobbyPlayers = new LobbyPlayers<PlayerView>($('#lobbyPlayers'), {
  draw: (look, player) => look.replaceChildren(avatar(player), el('span', 'nm', player.name)),
  added(tile, player) {
    if (seenInLobby.has(player.id)) return;
    seenInLobby.add(player.id);
    tile.classList.add('pop-in');
    sound.blip(seenInLobby.size % 8);
    requestAnimationFrame(() => {
      const [x, y] = centerOf(tile);
      burst(x, y, { count: 14, colors: [player.color, '#fff8ec', '#ffd23f'], spread: 110 });
    });
  },
  kick: id => net.send({ t: 'kick', pid: id }),
  resized: () => fitLobby(),
});

function renderLobby(): void {
  const s = state!;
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
      color: { dark: '#15122BFF', light: '#FFFFFFFF' },
    }).then(markup => {
      if (qrFor === url)
        $<HTMLImageElement>('#qr').src =
          `data:image/svg+xml;charset=utf-8,${encodeURIComponent(markup)}`;
    });
  }
  lobbyPlayers.render(s.players);
  renderPicks();
  $('#tutorialsBtn').setAttribute('aria-checked', String(s.tutorials));
  $('#lobbyEmpty').hidden = s.players.length > 0;
  $('#playerCount').textContent = s.players.length > 0 ? String(s.players.length) : '';
  renderStart();
  fitLobby();
}

/** The Start button, and what it's waiting for: a player, and at least one minigame. */
function renderStart(): void {
  const { players } = state!;
  const here = players.some(p => p.connected);
  const picked = pickedGames().length > 0;
  $<HTMLButtonElement>('#startBtn').disabled = !here || !picked;
  let hint = 'or press Enter';
  if (!here) hint = 'Waiting for someone to join';
  else if (!picked) hint = 'Pick at least one minigame';
  else if (players.length === 1) hint = 'Solo: play until you run out of lives. Or press Enter.';
  $('#startHint').textContent = hint;
}

/**
 * Keeps the whole lobby on screen, Start button included, however many join: past a crowd the
 * rules make way, then the minigames show fewer rows (they scroll), then the player chips shrink.
 */
function fitLobby(): void {
  const main = $('.lobby-main');
  const box = $('#lobbyPlayers');
  main.classList.remove('crowded');
  box.style.fontSize = '';
  if (overflows(box) || overflows(main)) main.classList.add('crowded');
  fitFont(box, 0.5);
}

// ---------------------------------------------------------------- picking minigames

const GAMES_KEY = 'gauntlet.games';

/** The minigames this big screen picked last time, so a new party starts with the same ones. */
function savedGames(): MinigameId[] | null {
  try {
    const saved = JSON.parse(localStorage.getItem(GAMES_KEY) ?? 'null') as unknown;
    const known = Array.isArray(saved) ? MINIGAME_IDS.filter(id => saved.includes(id)) : [];
    return known.length > 0 ? known : null;
  } catch {
    return null;
  }
}

/**
 * The picks made here that the server hasn't confirmed yet, so quick taps build on each other
 * instead of each undoing the last.
 */
let pendingGames: MinigameId[] | null = null;

/** The minigames picked, counting taps the server hasn't confirmed yet. */
function pickedGames(): MinigameId[] {
  const confirmed = state!.games;
  if (
    pendingGames &&
    (state!.phase !== 'lobby' || pendingGames.join(',') === confirmed.join(','))
  ) {
    pendingGames = null;
  }
  return pendingGames ?? confirmed;
}

function pickGames(games: MinigameId[]): void {
  pendingGames = games;
  renderPicks();
  renderStart();
  try {
    // Picking none is only a step towards picking some, so a new party doesn't start that way.
    if (games.length > 0) localStorage.setItem(GAMES_KEY, JSON.stringify(games));
  } catch {
    // Storage unavailable; the pick just isn't remembered.
  }
  net.send({ t: 'games', games });
}

$('#allGames').addEventListener('click', event => {
  const all = pickedGames().length === MINIGAME_IDS.length;
  sound.blip(all ? -4 : 10);
  pickGames(all ? [] : [...MINIGAME_IDS]);
  // After a mouse click, Enter should start the match, not press this again.
  if (event.detail > 0) $('#allGames').blur();
});

/** A tile for each minigame. Tap to pick or drop it. */
function renderPicks(): void {
  const games = pickedGames();
  const picked = new Set(games);
  $('#gameCount').textContent = `${picked.size} of ${MINIGAME_IDS.length}`;
  $('#allGames').textContent = picked.size === MINIGAME_IDS.length ? 'Deselect all' : 'Select all';
  $('#gamePicks').replaceChildren(
    ...MINIGAME_IDS.map(id => {
      const on = picked.has(id);
      const tile = el(
        'button',
        `pick${on ? ' on' : ''}`,
        icon(id),
        el('span', '', MINIGAMES[id].title)
      );
      tile.type = 'button';
      tile.setAttribute('aria-pressed', String(on));
      tile.addEventListener('click', () => {
        const current = pickedGames();
        const next = on ? current.filter(game => game !== id) : [...current, id];
        if (on) sound.blip(-4);
        else sound.blip(8);
        replay(tile, 'bump');
        pickGames(MINIGAME_IDS.filter(game => next.includes(game)));
      });
      return tile;
    })
  );
}

// ---------------------------------------------------------------- tutorials

const TUTORIALS_KEY = 'gauntlet.tutorials';

/** Whether this big screen had tutorials on last time. Null if it has never said. */
function savedTutorials(): boolean | null {
  try {
    const saved = localStorage.getItem(TUTORIALS_KEY);
    return saved === null ? null : saved === 'on';
  } catch {
    return null;
  }
}

$('#tutorialsBtn').addEventListener('click', () => {
  const on = !state?.tutorials;
  sound.blip(on ? 8 : -4);
  try {
    localStorage.setItem(TUTORIALS_KEY, on ? 'on' : 'off');
  } catch {
    // Storage unavailable; the choice just isn't remembered.
  }
  net.send({ t: 'tutorials', on });
});

$('#tutShow').append(phone(), el('div', 'tut-hand', hand()));

/** The tutorial runs on the phones, so all there is here is a sign to look at them. */
function renderTutorial(round: RoundView, fresh: boolean): void {
  $('#tutGame').textContent = MINIGAMES[round.game].title;
  renderSkipVotes(fresh);
  if (!fresh || round.tutorialAt === null) return;
  sound.whoosh();
  replay($('.tut-look'), 'slam');
  const { n, tutorialAt } = round;
  const length = tutorialMs(tutorialSteps(round.game));
  const fill = $('#tutFill');
  const frame = () => {
    const left = Math.max(0, Math.min(1, 1 - (now() - tutorialAt) / length));
    fill.style.transform = `scaleX(${left})`;
    if (left > 0 && state?.phase === 'tutorial' && state.round?.n === n)
      requestAnimationFrame(frame);
  };
  frame();
}

/** Who has voted to skip the tutorial. Empty until someone does, but its space is kept. */
function renderSkipVotes(fresh: boolean): void {
  const { voters, voted } = skipVotes(state!);
  const box = $('#tutVotes');
  const before = new Set(
    fresh ? [] : [...box.querySelectorAll<HTMLElement>('.avatar')].map(face => face.dataset.id)
  );
  const faces = voted.map(player => {
    const face = avatar(player);
    face.dataset.id = player.id;
    if (!before.has(player.id)) face.classList.add('pop-in');
    return face;
  });
  if (faces.length === 0) {
    box.replaceChildren();
    return;
  }
  box.replaceChildren(
    el('p', '', 'Votes to skip: ', el('b', '', `${voted.length} of ${voters.length}`)),
    el('div', 'tut-voters', ...faces)
  );
  if (voted.some(player => !before.has(player.id))) sound.tick();
}

// ---------------------------------------------------------------- the match's players

/** The players in the match, the ones still in first. */
function contenders(): PlayerView[] {
  return state!.players
    .filter(p => p.inMatch)
    .sort((a, b) => Number(b.lives > 0) - Number(a.lives > 0));
}

function renderRoster(box: HTMLElement, round: RoundView | null): void {
  const players = contenders();
  box.classList.toggle('dense', players.length > 12);
  box.replaceChildren(
    ...players.map(player => {
      const out = player.lives <= 0;
      const status = el('span', 'st');
      const card = el(
        'div',
        `pc${out ? ' out' : ''}${player.connected ? '' : ' away'}`,
        avatar(player),
        el('span', 'nm', player.name),
        hearts(player.lives, LIVES),
        status
      );
      card.dataset.id = player.id;
      if (round) showMedals(card);
      // Players who are out still play, for a way back in.
      if (round) setStatus(card, round);
      else if (out) status.textContent = 'Out';
      return card;
    })
  );
  fitFont(box, 0.5);
}

/** Fits the intro's title, rules and countdown into the space the roster leaves. */
function fitIntro(): void {
  fitFont($('#introRoster'), 0.5);
  fitFont($('.intro-main'), 0.5);
}

/** Minigames whose running count is worth showing on the big screen. The others just tick when done. */
const COUNTED = new Set<MinigameId>([
  'tiles',
  'moles',
  'candy',
  'maths',
  'balloon',
  'packing',
  'chess',
  'darts',
  'redlight',
  'keeper',
  'birds',
  'pizza',
]);

function setStatus(card: HTMLElement, round: RoundView): void {
  const status = card.querySelector('.st');
  if (!status) return;
  const progress = live.get(card.dataset.id ?? '');
  const showsCount = COUNTED.has(round.game);
  card.classList.toggle('done', Boolean(progress?.final));
  if (progress?.final && !showsCount) status.textContent = '✓';
  else if (showsCount && progress?.value !== null && progress?.value !== undefined)
    status.textContent = String(progress.value);
  else status.textContent = '';
}

function onProgress(message: Record<string, unknown>): void {
  const id = String(message.id);
  const before = live.get(id);
  const value = typeof message.live === 'number' ? message.live : null;
  live.set(id, { value, final: message.final === true });
  const round = state?.round;
  if (!round || state?.phase !== 'play') return;
  const card = document.querySelector<HTMLElement>(`#playRoster .pc[data-id="${CSS.escape(id)}"]`);
  if (!card) return;
  setStatus(card, round);
  if (message.final === true && !before?.final) {
    animateSoon(card, 'finish');
    sound.blip(7);
  } else if (value !== before?.value) {
    animateSoon(card.querySelector('.st')!, 'bump');
  }
}

// ---------------------------------------------------------------- milestones from phones

const MEDAL = `<svg viewBox="0 0 24 24" aria-hidden="true">
  <path class="ribbon" d="M6.5 1.5 H11 L13 9 H9 Z M17.5 1.5 H13 L11 9 H15 Z"/>
  <circle class="gold" cx="12" cy="15.2" r="7.3"/>
  <path class="star" d="M12 10.7 L13.4 13.6 L16.5 14 L14.2 16.2 L14.8 19.3 L12 17.8 L9.2 19.3 L9.8 16.2 L7.5 14 L10.6 13.6 Z"/>
</svg>`;
const CROSS = `<svg viewBox="0 0 24 24" aria-hidden="true">
  <path class="edge" d="M5 5 L19 19 M19 5 L5 19"/><path d="M5 5 L19 19 M19 5 L5 19"/>
</svg>`;
const CROSS_MS = 900;

/** Shows a player's medals on their card: one drawn, and how many if there are more. */
function showMedals(card: HTMLElement): HTMLElement | null {
  const count = medals.get(card.dataset.id ?? '') ?? 0;
  if (!count) return null;
  let medal = card.querySelector<HTMLElement>('.medal');
  if (!medal) {
    medal = el('span', 'medal', svg(MEDAL), el('b'));
    card.append(medal);
  }
  medal.querySelector('b')!.textContent = count > 1 ? `×${count}` : '';
  return medal;
}

/** Stamps a cross over a player's badge for a moment. */
function stampCross(card: HTMLElement): void {
  card.querySelector('.cross')?.remove();
  const cross = el('span', 'cross stamp', svg(CROSS));
  card.append(cross);
  setTimeout(() => cross.remove(), CROSS_MS);
}

/** Animations a card or something on it can be playing. */
const CARD_MOVES = ['finish', 'cheer', 'hit', 'bump', 'stamp'];
const moves = new Map<Element, string>();
const floats = new Map<HTMLElement, { text: string; tone: string }>();
let movesFrame = 0;

/**
 * Plays an animation on a card, or something on it, from the start on the next frame. With 24 phones
 * sending scores, starting each as it came made the browser lay the page out again every time.
 */
function animateSoon(target: Element, className: string): void {
  // No frames come while the page is hidden, so they'd all play at once on coming back.
  if (document.hidden) return;
  moves.set(target, className);
  movesFrame ||= requestAnimationFrame(playMoves);
}

function playMoves(): void {
  movesFrame = 0;
  for (const target of moves.keys()) target.classList.remove(...CARD_MOVES);
  // Measuring lays the page out, once for all of them, which lets the animations start again.
  void document.body.offsetWidth;
  const places = [...floats]
    .filter(([card]) => card.isConnected)
    .map(([card, float]) => ({ ...float, at: centerOf(card), up: card.offsetHeight / 2 }));
  for (const [target, className] of moves) target.classList.add(className);
  for (const { text, tone, at, up } of places) floatText(at[0], at[1] - up, text, tone);
  moves.clear();
  floats.clear();
}

interface EventFx {
  text: (value: number | null) => string;
  tone: 'good' | 'bad' | 'cool';
  play: (value: number | null) => void;
  /** What's stamped on the player's card: a medal, which stays for the round, or a cross. */
  stamp?: 'medal' | 'cross';
}

const EVENT_FX: Record<EventKind, EventFx> = {
  streak: {
    text: value => `${value ?? 10} tiles!`,
    tone: 'good',
    play: value => sound.streak(Math.min(6, 2 + Math.floor((value ?? 10) / 10))),
    stamp: 'medal',
  },
  freeze: { text: () => 'Frozen!', tone: 'cool', stamp: 'cross', play: () => sound.freeze() },
  decoy: { text: () => 'Wrong whack!', tone: 'bad', stamp: 'cross', play: () => sound.bad() },
  bomb: { text: () => 'Boom! −2', tone: 'bad', stamp: 'cross', play: () => sound.boom() },
  half: { text: () => 'Half full', tone: 'cool', play: () => sound.plink(5) },
  full: { text: () => '100!', tone: 'good', play: () => sound.chord(), stamp: 'medal' },
  spill: { text: () => 'Spill! +1s', tone: 'bad', stamp: 'cross', play: () => sound.spill() },
  exact: { text: () => 'Exact!', tone: 'good', play: () => sound.chord(), stamp: 'medal' },
  combo: {
    text: value => `${value ?? 5} in a row!`,
    tone: 'good',
    play: value => sound.streak(Math.min(6, 2 + Math.floor((value ?? 5) / 5))),
    stamp: 'medal',
  },
  flinch: { text: () => 'Flinched!', tone: 'bad', stamp: 'cross', play: () => sound.bad() },
  bang: {
    text: value => (value === null ? 'Bang!' : `Bang! ${(value / 1000).toFixed(2)}s`),
    tone: 'cool',
    play: () => sound.crack(),
    stamp: 'medal',
  },
  found: { text: () => 'Found it!', tone: 'good', stamp: 'medal', play: () => sound.good() },
  inflate: {
    text: value => `${value ?? 25} pumps!`,
    tone: 'good',
    play: value => sound.streak(Math.min(6, 2 + Math.floor((value ?? 25) / 25))),
    stamp: 'medal',
  },
  stall: { text: () => 'Stalled!', tone: 'bad', stamp: 'cross', play: () => sound.bad() },
  packed: {
    text: value => `Crate ${value ?? ''} packed!`,
    tone: 'good',
    play: () => sound.chord(),
    stamp: 'medal',
  },
  board: {
    text: value => `Board ${value ?? ''} cleared!`,
    tone: 'good',
    play: () => sound.chord(),
    stamp: 'medal',
  },
  clash: { text: () => 'Clang!', tone: 'bad', stamp: 'cross', play: () => sound.clank() },
  wheel: {
    text: value => `Wheel ${value ?? ''} full!`,
    tone: 'good',
    play: () => sound.chord(),
    stamp: 'medal',
  },
  caught: { text: () => 'Caught!', tone: 'bad', stamp: 'cross', play: () => sound.boom() },
  saves: {
    text: value => `${value ?? 5} saves in a row!`,
    tone: 'good',
    play: value => sound.streak(Math.min(6, 2 + Math.floor((value ?? 5) / 5))),
    stamp: 'medal',
  },
  goal: { text: () => 'Goal!', tone: 'bad', stamp: 'cross', play: () => sound.thud() },
  snap: {
    text: value => `Bird ${value ?? ''} snapped!`,
    tone: 'good',
    play: () => sound.click(),
    stamp: 'medal',
  },
  served: {
    text: value => `Pizza ${value ?? ''} served!`,
    tone: 'good',
    play: () => sound.chord(),
    stamp: 'medal',
  },
  binned: { text: () => 'Binned!', tone: 'bad', stamp: 'cross', play: () => sound.bad() },
};

/** With a room full of phones, milestones can pile up: play at most one sound this often. */
const EVENT_SOUND_GAP_MS = 110;
let lastEventSound = 0;

function onEvent(message: Record<string, unknown>): void {
  if (state?.phase !== 'play') return;
  const fx = EVENT_FX[message.kind as EventKind] as EventFx | undefined;
  const card = document.querySelector<HTMLElement>(
    `#playRoster .pc[data-id="${CSS.escape(String(message.id))}"]`
  );
  if (!fx || !card) return;
  const value = typeof message.value === 'number' ? message.value : null;
  if (fx.stamp === 'medal') {
    medals.set(card.dataset.id!, (medals.get(card.dataset.id!) ?? 0) + 1);
    animateSoon(showMedals(card)!, 'stamp');
  } else if (fx.stamp === 'cross') {
    stampCross(card);
  }
  animateSoon(card, fx.stamp === 'cross' ? 'hit' : 'cheer');
  if (!document.hidden) floats.set(card, { text: fx.text(value), tone: fx.tone });
  const time = performance.now();
  if (time - lastEventSound >= EVENT_SOUND_GAP_MS) {
    lastEventSound = time;
    fx.play(value);
  }
}

// ---------------------------------------------------------------- intro and play

let introTimer = 0;

/** The start screen: once to announce a tutorial, and again with a countdown to play. */
function renderIntro(round: RoundView, fresh: boolean): void {
  const info = MINIGAMES[round.game];
  $('#introRound').textContent = `Round ${round.n}`;
  $('#introIcon').replaceChildren(icon(round.game));
  $('#introTitle').textContent = info.title;
  $('#introText').textContent = instructionFor(round.game, round.level);
  const announcing = state!.phase === 'announce';
  $('#introBar').textContent = announcing
    ? 'Tutorial coming up on your phone!'
    : `To survive: ${formatThreshold(round.game, round.threshold)}`;
  $('#introHard').hidden = round.level < 5;
  renderRoster($('#introRoster'), null);
  fitFont($('.intro-main'), 0.5);
  if (!fresh) return;
  for (const selector of ['#introIcon', '#introTitle', '#introText', '#introBar'])
    replay($(selector), 'enter');
  replay($('#introTitle'), 'slam');
  sound.whoosh();
  setTimeout(() => {
    sound.slam();
    shake('big');
    const [x, y] = centerOf($('#introTitle'));
    shockwave(x, y, '#ffd23f', 700);
    burst(x, y, { count: 40, spread: 420, size: 16 });
  }, 220);
  clearInterval(introTimer);
  let lastShown = -1;
  const count = $('#introCount');
  count.textContent = '';
  if (announcing) return;
  introTimer = setInterval(() => {
    const left = Math.ceil((round.startsAt - now()) / 1000);
    if (left !== lastShown && left <= 3 && left > 0) {
      count.textContent = String(left);
      replay(count, 'slam');
      sound.tick();
      sound.thud();
    }
    lastShown = left;
    if (left <= 0) clearInterval(introTimer);
  }, 50) as unknown as number;
}

let playFrame = 0;

function renderPlay(round: RoundView, fresh: boolean): void {
  clearInterval(introTimer);
  $('#playTitle').textContent = MINIGAMES[round.game].title;
  $('#playBar').textContent = formatThreshold(round.game, round.threshold);
  $('#playIcon').replaceChildren(icon(round.game));
  renderRoster($('#playRoster'), round);
  if (!fresh) return;
  sound.go();
  bigText('GO!');
  flash('#fff8ec', 0.35);
  shake('small');
  cancelAnimationFrame(playFrame);
  const clock = $('#playClock');
  const fill = $('#playFill');
  let lastSecond = -1;
  const frame = () => {
    const leftMs = Math.max(0, round.endsAt - now());
    const second = Math.ceil(leftMs / 1000);
    clock.textContent = String(second);
    fill.style.transform = `scaleX(${leftMs / (round.endsAt - round.startsAt)})`;
    clock.classList.toggle('low', second <= 3);
    if (second !== lastSecond && second <= 3 && second > 0) {
      replay(clock, 'slam');
      sound.tick();
      music.set('urgent', round.n);
    }
    lastSecond = second;
    if (leftMs > 0 && state?.phase === 'play' && state.round?.n === round.n)
      playFrame = requestAnimationFrame(frame);
    else clock.textContent = '0';
  };
  frame();
}

// ---------------------------------------------------------------- results

const STAGGER_MS = 110;
let resultTimers: number[] = [];

/** A small drawing of the round's shape with one player's cut shaded. */
/** A polyline as an SVG path. */
function polyline(points: readonly Point[], closed = false): string {
  const corners = points.map(([x, y]) => `${x.toFixed(1)} ${y.toFixed(1)}`);
  return `M${corners.join(' L')}${closed ? ' Z' : ''}`;
}

/** Trace It: the real shape, dashed, with the player's drawing over it in their colour. */
function traceThumb(plan: TracePlan, path: Point[] | undefined, color: string): SVGSVGElement {
  const drawing = svg('<svg viewBox="-12 -12 124 124"></svg>', 'thumb');
  drawing.append(svgEl('path', { d: polyline(plan.shape, plan.closed), class: 'tt-shape' }));
  if (path && path.length > 0) {
    const ink = svgEl('path', {
      d: polyline(path.length === 1 ? [path[0], path[0]] : path),
      class: 'tt-ink',
    });
    ink.style.stroke = color;
    drawing.append(ink);
  }
  return drawing;
}

function sliceThumb(plan: SplitPlan, row: ResultRowView, color: string): SVGSVGElement {
  const drawing = svg('<svg viewBox="-4 -4 108 108"></svg>', 'thumb');
  drawing.append(svgEl('path', { d: toPath(plan.shape, plan.holes), class: 'sp-shape' }));
  const { a, b } = row.detail ?? {};
  if (a && b) {
    const piece = svgEl('path', { d: cutPath(plan.shape, a, b, plan.holes), class: 'sp-piece' });
    piece.style.fill = color;
    drawing.append(piece, svgEl('line', { ...longLine(a, b), class: 'sp-line' }));
  }
  return drawing;
}

function plural(count: number, one: string, many: string): string {
  return `${count} ${count === 1 ? one : many}`;
}

type Note = [text: string, className: string] | null;

/** A short note on how each player got their score, by minigame. */
const NOTES: Partial<Record<MinigameId, (detail: Detail, results: ResultsView) => Note>> = {
  countdown: detail => (detail.offset ? [detail.offset < 0 ? 'early' : 'late', ''] : null),
  tiles: detail => (detail.misses ? [plural(detail.misses, 'miss', 'misses'), 'bad'] : null),
  moles: detail =>
    detail.decoys ? [plural(detail.decoys, 'wrong whack', 'wrong whacks'), 'bad'] : null,
  candy: detail => (detail.spilled ? [`${detail.spilled} spilled`, 'bad'] : null),
  maths: detail =>
    detail.wrong ? [plural(detail.wrong, 'wrong answer', 'wrong answers'), 'bad'] : null,
  count: (detail, results) =>
    detail.guess === undefined
      ? null
      : [`said ${detail.guess} of ${countPlan(results.seed, results.level).shapes.length}`, ''],
  cups: (detail, results) => {
    if (detail.picked === undefined) return ['no pick', 'bad'];
    const ball = ballSlotAfter(cupsPlan(results.seed, results.level));
    return detail.picked === ball
      ? null
      : [`picked cup ${detail.picked + 1}, ball in ${ball + 1}`, 'bad'];
  },
  balloon: detail => (detail.stalls ? [plural(detail.stalls, 'stall', 'stalls'), 'bad'] : null),
  quickdraw: detail =>
    detail.flinches ? [plural(detail.flinches, 'flinch', 'flinches'), 'bad'] : null,
  chess: detail => (detail.resets ? [plural(detail.resets, 'reset', 'resets'), 'bad'] : null),
  darts: detail => (detail.clashes ? [plural(detail.clashes, 'clash', 'clashes'), 'bad'] : null),
  redlight: detail => (detail.caught ? ['caught on red', 'bad'] : null),
  keeper: detail =>
    detail.goals ? [plural(detail.goals, 'goal let in', 'goals let in'), 'bad'] : null,
  birds: detail =>
    detail.blurry ? [plural(detail.blurry, 'blurry shot', 'blurry shots'), 'bad'] : null,
  pizza: detail =>
    detail.binned ? [plural(detail.binned, 'pizza binned', 'pizzas binned'), 'bad'] : null,
};

/** What else a player's phone said about how it went, such as their cut or their spills. */
function rowDetail(
  results: ResultsView,
  row: ResultRowView,
  player: PlayerView,
  plan?: SplitPlan
): HTMLElement {
  const box = el('span', 'viz');
  const detail = row.detail ?? {};
  if (plan) {
    box.append(sliceThumb(plan, row, player.color));
    if (detail.a && detail.b) {
      const share = splitShare(plan.shape, detail.a as Point, detail.b as Point, plan.holes).share;
      box.append(el('small', '', `cut ${share.toFixed(1)}%`));
    }
    return box;
  }
  if (results.game === 'trace') {
    box.append(traceThumb(tracePlan(results.seed, results.level), detail.path, player.color));
    return box;
  }
  const note = NOTES[results.game]?.(detail, results);
  if (note) box.append(el('small', note[1], note[0]));
  return box;
}

/** Zero In's results: everyone's tap on one line, from early to late, with the safe zone shaded. */
function timingStrip(results: ResultsView, players: Map<string, PlayerView>): HTMLElement | null {
  const taps = results.rows.filter(row => row.detail?.offset !== undefined && players.has(row.id));
  if (taps.length === 0) return null;
  const widest = Math.max(results.threshold * 2, ...taps.map(row => Math.abs(row.detail!.offset!)));
  const range = Math.min(3, widest * 1.15);
  const at = (seconds: number) =>
    `${50 + (Math.max(-range, Math.min(range, seconds)) / range) * 50}%`;
  const band = el('i', 'band');
  band.style.left = at(-results.threshold);
  band.style.right = `calc(100% - ${at(results.threshold)})`;
  const pins = taps.map((row, index) => {
    const player = players.get(row.id)!;
    const pin = el(
      'div',
      `pin${row.pass ? '' : ' fail'}`,
      avatar(player),
      el('small', '', `${row.detail!.offset! > 0 ? '+' : ''}${row.detail!.offset!.toFixed(2)}`)
    );
    pin.style.left = at(row.detail!.offset!);
    pin.style.setProperty('--lane', String(index % 3));
    pin.style.setProperty('--delay', `${index * STAGGER_MS}ms`);
    return pin;
  });
  return el(
    'div',
    'cd-strip',
    el('div', 'axis', band, el('i', 'zero'), ...pins),
    el('div', 'ends', el('span', '', 'Early'), el('span', '', '0'), el('span', '', 'Late'))
  );
}

function rowFor(list: HTMLElement, id: string): HTMLElement | null {
  return list.querySelector<HTMLElement>(`.rr[data-id="${CSS.escape(id)}"]`);
}

/** A player's lives before this round's results took or gave any. */
function heartsBefore(row: ResultRowView): number {
  if (row.revived) return 0;
  return row.lostLife ? row.lives + 1 : row.lives;
}

/** Players who were out but came first: their heart comes back. */
function reviveRows(list: HTMLElement, results: ResultsView): void {
  const back = results.rows.filter(row => row.revived);
  for (const row of back) {
    const item = rowFor(list, row.id);
    const badge = item?.querySelector<HTMLElement>('.badge');
    if (!item || !badge) continue;
    const heartRow = Object.assign(hearts(row.lives, LIVES), { className: 'hearts rh' });
    item.querySelector('.rh')!.replaceWith(heartRow);
    item.classList.remove('ghost');
    badge.textContent = 'Back in!';
    badge.className = 'badge back stamp';
    replay(item, 'bump');
    const [x, y] = centerOf(badge);
    shockwave(x, y, '#2ee6a6', 360);
    burst(x, y, { count: 28, colors: ['#2ee6a6', '#ffd23f', '#fff8ec'], spread: 200 });
  }
  if (back.length > 0) {
    sound.fanfare();
    sound.cheer();
  }
}

/** The results list: a row for each player, best first, with the bar drawn where it falls. */
function resultItems(
  results: ResultsView,
  players: Map<string, PlayerView>,
  plan: SplitPlan | undefined
): HTMLElement[] {
  const items: HTMLElement[] = [];
  let barDrawn = false;
  const bar = () =>
    el(
      'li',
      'res-bar',
      el('span', '', `The bar: ${formatThreshold(results.game, results.threshold)}`)
    );
  for (const [index, row] of results.rows.entries()) {
    const player = players.get(row.id);
    if (!player) continue;
    if (!row.pass && !barDrawn) {
      items.push(bar());
      barDrawn = true;
    }
    const heartRow = hearts(heartsBefore(row), LIVES);
    heartRow.classList.add('rh');
    const badge = el('span', 'badge');
    const item = el(
      'li',
      `rr${row.pass ? ' pass' : ' fail'}${row.ghost ? ' ghost' : ''}`,
      el('span', 'rank', String(placeOf(results, index))),
      avatar(player),
      el('span', 'nm', player.name),
      rowDetail(results, row, player, plan),
      el('span', 'sc', formatScore(results.game, row.score)),
      heartRow,
      badge
    );
    if (row.saved) {
      badge.textContent = 'Saved';
      badge.classList.add('saved');
    }
    item.dataset.id = row.id;
    items.push(item);
  }
  if (!barDrawn) items.push(bar());
  return items;
}

function renderResults(): void {
  cancelAnimationFrame(playFrame);
  for (const timer of resultTimers) clearTimeout(timer);
  resultTimers = [];
  const s = state!;
  const results = s.results!;
  const players = new Map(s.players.map(p => [p.id, p]));
  $('#resTitle').textContent = `Round ${results.n}: ${MINIGAMES[results.game].title}`;
  replay($('#resTitle'), 'slam');
  const lost = results.rows.filter(row => row.lostLife).length;
  const out = results.rows.filter(row => row.eliminated).length;
  const summary = $('#resSummary');
  summary.textContent = '';
  summary.className = 'res-summary';
  const plan = results.game === 'split' ? splitPlan(results.seed, results.level) : undefined;

  const viz = $('#resViz');
  const strip = results.game === 'countdown' ? timingStrip(results, players) : null;
  viz.replaceChildren(...(strip ? [strip] : []));
  viz.hidden = !strip;

  const list = $('#resList');
  list.classList.toggle('thumbs', Boolean(plan) || results.game === 'trace');
  const items = resultItems(results, players, plan);
  list.replaceChildren(...items);
  // Before the rows fly in, as their animation moves them.
  layoutResults(list);

  // Rows land one by one, then the lost hearts break, then the knocked out get stamped.
  for (const [index, item] of items.entries()) {
    item.style.setProperty('--delay', `${index * STAGGER_MS}ms`);
    item.classList.add('land');
    resultTimers.push(
      setTimeout(
        () => {
          if (item.classList.contains('res-bar')) {
            sound.thud();
            const [x, y] = centerOf(item);
            shockwave(x, y, '#ffd23f', 500);
          } else {
            sound.blip(Math.min(index, 14));
          }
        },
        index * STAGGER_MS + 120
      ) as unknown as number
    );
  }
  const landed = items.length * STAGGER_MS + 450;
  resultTimers.push(
    setTimeout(() => {
      for (const row of results.rows) {
        if (!row.lostLife) continue;
        const item = rowFor(list, row.id);
        if (!item) continue;
        const broken = Object.assign(hearts(row.lives, LIVES, true), { className: 'hearts rh' });
        item.querySelector('.rh')!.replaceWith(broken);
        replay(item, 'hit');
        const [x, y] = centerOf(broken);
        burst(x, y, { count: 16, colors: ['#ff4d5e', '#ff3d7f', '#fff8ec'], spread: 120 });
      }
      const knocked = out ? `, ${out} knocked out` : '';
      const backIn = results.rows.filter(row => row.revived).length;
      const comeback = backIn ? `, ${backIn} back in` : '';
      summary.textContent =
        lost === 0
          ? `Everyone cleared the bar${comeback}!`
          : `${lost} lost a life${knocked}${comeback}`;
      summary.classList.add(lost ? 'bad' : 'good');
      replay(summary, 'slam');
      if (lost) {
        sound.heartbreak();
        shake('big');
        flash('#ff4d5e', 0.3);
      } else {
        sound.fanfare();
        sound.cheer();
        confetti(160);
      }
    }, landed) as unknown as number,
    setTimeout(() => {
      for (const row of results.rows) {
        if (!row.eliminated) continue;
        const item = rowFor(list, row.id);
        const badge = item?.querySelector<HTMLElement>('.badge');
        if (!item || !badge) continue;
        badge.textContent = 'Out!';
        badge.className = 'badge out stamp';
        item.classList.add('eliminated');
        const [x, y] = centerOf(badge);
        shockwave(x, y, '#ff4d5e', 300);
        burst(x, y, { count: 20, colors: ['#ff4d5e', '#15122b', '#fff8ec'], spread: 160 });
      }
      reviveRows(list, results);
      if (out) {
        sound.boom();
        shake('big');
        flash('#ff4d5e', 0.5);
      }
    }, landed + 900) as unknown as number
  );
}

/**
 * Lays the results out in however many columns gives the biggest text that fits on screen, keeping
 * names readable. Rows run across the columns, so the bar still splits who cleared it from who
 * didn't.
 */
function layoutResults(list: HTMLElement): void {
  const rows = list.querySelectorAll('.rr').length;
  let choices = [2, 3];
  if (rows <= 8) choices = [1];
  else if (rows <= 16) choices = [1, 2];
  let best = { cols: choices[0], size: -1 };
  for (const cols of choices) {
    list.dataset.cols = String(cols);
    const size = fitFont(list, 0.4, () => namesReadable(list));
    if (size > best.size + 0.01) best = { cols, size };
  }
  list.dataset.cols = String(best.cols);
  list.style.fontSize = `${best.size}em`;
}

addEventListener('resize', () => {
  switch (state?.phase) {
    case 'lobby': {
      fitLobby();
      break;
    }
    case 'announce':
    case 'intro': {
      fitIntro();
      break;
    }
    case 'play': {
      fitFont($('#playRoster'), 0.5);
      break;
    }
    case 'results': {
      layoutResults($('#resList'));
      break;
    }
  }
});

// ---------------------------------------------------------------- the end

function renderWinner(): void {
  const s = state!;
  const winner = s.players.find(p => p.id === s.winner);
  const rounds = s.round?.n ?? 0;
  $('#winAvatar').replaceChildren(winner ? avatar(winner, 'huge crowned') : '');
  $('#winTitle').textContent = winner ? `${winner.name} wins!` : 'Game over!';
  const roundsText = `${rounds} ${rounds === 1 ? 'round' : 'rounds'}`;
  $('#winText').textContent = winner
    ? `Last one standing after ${roundsText}.`
    : `Lasted ${roundsText}.`;
  replay($('#winTitle'), 'slam');
  replay($('#winAvatar'), 'slam');
  sound.boom();
  sound.fanfare();
  setTimeout(() => sound.cheer(), 300);
  flash('#ffd23f', 0.5);
  shake('big');
  requestAnimationFrame(() => {
    const [x, y] = centerOf($('#winAvatar'));
    shockwave(x, y, '#ffd23f', 900);
    burst(x, y, { count: 60, spread: 500, size: 18 });
  });
  if (winner) {
    confetti(240);
    resultTimers.push(setTimeout(() => confetti(160), 1800) as unknown as number);
  }
}
