/* Player's phone: join, draw when it's your turn, and guess when it isn't. */
import type {
  MatchView,
  Phase,
  PlayerView,
  ResultsView,
  SaidMessage,
  Settings,
  SquiggleServerMessage,
  StateMessage,
  YouView,
} from '../../src/game/squiggle/messages';
import { AVATARS, LEVEL_NAMES, REACTIONS, RISING } from '../../src/game/squiggle/shared';
import type { SketchMessage } from '../../src/game/sketch/shared';
import {
  $,
  $$,
  avatarHTML,
  blanksHTML,
  blanksLabel,
  buzz,
  confetti,
  connect,
  esc,
  logoHTML,
  MIN_PLAYERS,
  now,
  partyCodeFromUrl,
  REACTION_NAMES,
  reactionSVG,
  rememberCodeInUrl,
  replay,
  runClocks,
  sound,
  starSVG,
  waitingText,
} from './common';
import { phoneControls } from '../party/matchControls';
import { Gallery, Pad } from '../sketch/pad';
import { padTools } from '../sketch/tools';

/** What this phone remembers across reloads. `pid` is its private rejoin key. */
interface Me {
  pid?: string | null;
  name?: string;
  avatar?: string;
}

/** The latest state from the game. */
interface PhoneState {
  phase: Phase | null;
  players: PlayerView[];
  you: YouView | null;
  settings?: Settings;
  vip?: string | null;
  match?: MatchView;
  results?: ResultsView;
}

const store = {
  get(): Me {
    try {
      return (JSON.parse(localStorage.getItem('squiggle.me') ?? 'null') as Me | null) || {};
    } catch {
      return {};
    }
  },
  set(v: Me): void {
    try {
      localStorage.setItem('squiggle.me', JSON.stringify(v));
    } catch {
      /* storage unavailable; a reload will ask for a name again */
    }
  },
};

let me = store.get();
/** Puts this phone's own drawing back together after a reload. */
const gallery = new Gallery();
let S: PhoneState = { phase: null, players: [], you: null };
let editing = false;
/** Reconnected since the last state: some of the drawing may not have arrived. */
let needsResend = false;
// Why this phone is back on the join screen, kept until it joins again. The game follows a kick
// with a state update, which would otherwise clear the note straight away.
let removedNote: string | undefined;
let chosen =
  me.avatar && AVATARS.includes(me.avatar)
    ? me.avatar
    : AVATARS[Math.floor(Math.random() * AVATARS.length)];

// The game to join: from the QR code's link, or typed in on the join screen.
let code: string | null = partyCodeFromUrl();
const suggestedName = (new URLSearchParams(location.search).get('name') || '').slice(0, 16);
const net = connect('player', {
  onMessage,
  onEntered(party) {
    code = party.code;
    rememberCodeInUrl(code);
    $('#lobbyCode').textContent = code;
    needsResend = true;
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

function showScreen(id: string): void {
  $$('.screen').forEach(el => el.classList.toggle('active', el.id === `s-${id}`));
}

const byId = (id: string | null | undefined): PlayerView | undefined =>
  id ? S.players.find(p => p.id === id) : undefined;

function onMessage(m: SquiggleServerMessage): void {
  switch (m.t) {
    case 'state':
      return applyState(m);
    case 'you':
      me = { pid: m.pid, name: m.name, avatar: m.avatar };
      return store.set(me);
    case 'sketch':
      return onSketch(m);
    case 'said':
      return onSaid(m);
    case 'kicked':
      S.you = null;
      removedNote = 'The host kicked you from the game. Join again whenever you like.';
      return showJoin(removedNote);
    default:
  }
}

/** What the phone last moved to, so each arrival is only announced once. */
let shownKey = '';

function applyState(s: StateMessage): void {
  const prev = S;
  S = { ...s, you: s.you || null };
  // Finish the line being drawn when the drawing stops, however it did.
  if (s.phase !== 'draw') pad.lift();
  // A match has started: play it. The name being typed is still there the next time.
  if (s.phase !== 'lobby') editing = false;
  if (!S.you || editing) return showJoin(S.you ? undefined : removedNote);
  if (s.phase === 'lobby') return showLobby();
  if (s.phase === 'results') return showResults(prev.phase);
  const { match, you } = S;
  if (!match) return;
  const mine = match.turn.drawer === you.id;
  // A turn's phases, and getting the word, each happen once.
  const key = `${match.turn.id} ${s.phase} ${byId(you.id)?.got}`;
  const entered = key !== shownKey;
  shownKey = key;
  if (s.phase === 'pick') return mine ? showPick(match, you, entered) : showNext(match, you);
  if (s.phase === 'reveal') return showReveal(match, you, entered);
  if (mine) return showSketch(match, you, entered);
  if (you.word) return showGot(you, you.word, entered);
  showGuess(match, entered);
}

const nameOf = (id: string): string => byId(id)?.name ?? 'Someone';

runClocks(
  // The word stays up for its own time, so it isn't timed on screen.
  () => (S.phase === 'reveal' ? 0 : (S.match?.endsAt ?? 0)),
  left => {
    // The game allows a moment after the bell for the last of a line to arrive.
    if (left === 0 && S.phase === 'draw') {
      pad.lift();
      $('#s-sketch').classList.add('over');
    }
    if (left > 0 && left <= 5 && S.phase === 'draw') sound.tick();
  }
);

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
  // Never over something typed: other players joining redraw this too.
  if (!name.value && document.activeElement !== name) name.value = me.name || suggestedName;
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
  // They're coming back by choice, so not as the player who was kicked.
  if (removedNote) me.pid = null;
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

function showLobby(): void {
  const you = S.you;
  if (!you || !S.settings) return;
  showScreen('lobby');
  $('#lobbyAvatar').innerHTML = avatarHTML(byId(you.id) ?? {});
  $('#lobbyName').textContent = byId(you.id)?.name ?? '';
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
  const waiting = waitingText(others + 1);
  $('#lobbyStatus').textContent =
    others === 0
      ? `You're in. Squiggle needs ${MIN_PLAYERS} players, so tell your friends to scan the code.`
      : `You're in with ${others} other ${others === 1 ? 'player' : 'players'}.`;
  $('#vipBox').hidden = S.vip !== you.id;
  $('#vipNote').textContent =
    waiting || 'You joined first, so you can start the match from here too.';
  $<HTMLButtonElement>('#vipStart').disabled = !!waiting;
}

$('#vipStart').addEventListener('click', () => net.send({ t: 'start' }));

function rulesHTML(st: Settings): string {
  return [
    st.rounds === 1 ? '1 round' : `${st.rounds} rounds`,
    `${st.seconds} seconds a drawing`,
    st.level === RISING ? 'Words get harder' : `${LEVEL_NAMES[st.level - 1]} words`,
  ]
    .map(r => `<li>${esc(r)}</li>`)
    .join('');
}

// ---------------------------------------------------------------- your turn

function showPick(match: MatchView, you: YouView, entered: boolean): void {
  showScreen('pick');
  if (!entered) return;
  $('#options').dataset.turn = match.turn.id;
  $('#options').innerHTML = (you.options ?? [])
    .map((word, i) => `<button type="button" data-i="${i}">${esc(word)}</button>`)
    .join('');
  sound.go();
  buzz([60, 40, 60]);
}
$('#options').addEventListener('click', e => {
  const i = (e.target as Element).closest<HTMLElement>('[data-i]')?.dataset.i;
  if (i === undefined) return;
  net.send({ t: 'pick', turn: $('#options').dataset.turn ?? '', i: Number(i) });
  sound.pop();
});

/** The drawing on the pad. */
let padId: string | null = null;
/** The whole room's watching, so lines are sent more often than Mugshot sends them. */
const SEND_EVERY_MS = 50;
const pad = new Pad(
  $<HTMLCanvasElement>('#pad'),
  message => {
    if (padId) net.send({ ...message, id: padId });
  },
  SEND_EVERY_MS
);
padTools(pad);

function showSketch(match: MatchView, you: YouView, entered: boolean): void {
  showScreen('sketch');
  if (padId !== match.turn.id) {
    // A new drawing. After a reload the game sends back what it has of it (see onSketch).
    padId = match.turn.id;
    pad.load([]);
  } else if (needsResend && !pad.isEmpty) {
    pad.resend();
  }
  needsResend = false;
  $('#sketchWord').textContent = you.word ?? '';
  const guessers = S.players.filter(p => p.id !== you.id && (p.connected || p.got));
  const got = guessers.filter(p => p.got).length;
  $('#gotCount').textContent = got ? `${got} of ${guessers.length} got it` : 'No words or letters';
  if (entered) $('#s-sketch').classList.toggle('over', now() >= match.endsAt);
}

function onSketch(m: SketchMessage): void {
  const steps = gallery.receive(m);
  // This phone's own drawing, back after a reload. If they've already drawn more, theirs wins.
  if (steps && m.id === padId && pad.isEmpty) pad.load(steps);
}

// ---------------------------------------------------------------- guessing

const guessInput = $<HTMLInputElement>('#guess');
let guessTurn = '';

function showGuess(match: MatchView, entered: boolean): void {
  showScreen('guess');
  const { turn } = match;
  const blanks = turn.blanks ?? '';
  const box = $('#guessBlanks');
  if (box.dataset.blanks !== blanks) {
    box.dataset.blanks = blanks;
    box.style.setProperty('--n', String(Math.max(8, blanks.length)));
    box.innerHTML = blanksHTML(blanks);
    box.setAttribute('aria-label', blanksLabel(blanks));
  }
  $('#guessTitle').textContent = `${nameOf(turn.drawer)} is drawing`;
  if (guessTurn !== turn.id) {
    guessTurn = turn.id;
    guessInput.value = '';
    $('#said').innerHTML = '';
    note('Eyes on the big screen');
  }
  if (!entered) return;
  buzz(40);
  // Android brings the keyboard up for this. iPhones wait for a tap.
  guessInput.focus();
}

function note(text: string, kind = ''): void {
  $('#guessNote').textContent = text;
  $('#guessNote').className = `guess-note ${kind}`;
}

$('#guessForm').addEventListener('submit', e => {
  e.preventDefault();
  const text = guessInput.value.trim();
  // The field keeps the focus, so the keyboard stays up for the next guess.
  guessInput.focus();
  if (!text || !guessTurn) return;
  if (net.send({ t: 'guess', turn: guessTurn, text })) guessInput.value = '';
  else note('Not connected. Try again in a sec.');
});

function onSaid(m: SaidMessage): void {
  if (m.turn !== guessTurn || m.verdict === 'right') return;
  const close = m.verdict === 'close';
  const item = document.createElement('li');
  item.textContent = m.text;
  item.classList.toggle('close', close);
  $('#said').prepend(item);
  note(close ? 'So close!' : 'Not that. Keep going', m.verdict);
  if (close) {
    sound.close();
    buzz([20, 40, 20]);
  } else {
    replay($('#guessForm'), 'shake');
  }
}

// ---------------------------------------------------------------- between goes

function showWait(art: string, title: string, text: string, react = false): void {
  showScreen('wait');
  $('#waitArt').innerHTML = art;
  $('#waitTitle').textContent = title;
  $('#waitText').textContent = text;
  $('#reacts').hidden = !react;
}

function showNext(match: MatchView, you: YouView): void {
  const { drawer } = match.turn;
  showWait(
    avatarHTML(byId(drawer) ?? {}),
    `${nameOf(drawer)} is picking a word`,
    match.next === you.id ? "You're drawing after this one." : 'Get ready to guess.'
  );
}

function showGot(you: YouView, word: string, entered: boolean): void {
  if (entered || !$('#s-wait').classList.contains('active')) {
    showWait(starSVG(), 'You got it!', '', true);
  }
  $('#waitText').textContent = `It's ${word}. That's ${byId(you.id)?.gain ?? 0} points.`;
  if (!entered) return;
  guessInput.blur();
  sound.got();
  buzz([30, 40, 80]);
}

function showReveal(match: MatchView, you: YouView, entered: boolean): void {
  if (!entered) return;
  const { turn } = match;
  const { got = 0, of = 0, word = '' } = turn;
  const own = byId(you.id);
  const gain = own?.gain ?? 0;
  guessInput.blur();
  if (turn.dropped) {
    const theirs = turn.drawer === you.id ? 'You' : nameOf(turn.drawer);
    return showWait('', `It was ${word}`, `${theirs} dropped out, so this one doesn't count.`);
  }
  if (turn.drawer === you.id) {
    const text = got
      ? `${got} of ${of} got it. That's ${gain} points.`
      : 'Nobody got it. It was a tough one.';
    showWait(avatarHTML(own ?? {}), got ? 'Nice drawing!' : `It was ${word}`, text);
  } else {
    showWait(
      own?.got ? starSVG() : avatarHTML(byId(turn.drawer) ?? {}),
      `It was ${word}`,
      own?.got ? `You got ${gain} points.` : 'The next one could be yours.',
      true
    );
  }
}

$('#reacts').innerHTML = REACTIONS.map(
  (_, e) =>
    `<button type="button" data-e="${e}" aria-label="${REACTION_NAMES[e]}">${reactionSVG(e)}</button>`
).join('');
$('#reacts').addEventListener('click', e => {
  const button = (e.target as Element).closest<HTMLElement>('[data-e]');
  if (!button) return;
  net.send({ t: 'react', e: Number(button.dataset.e) });
  replay(button, 'pressed');
  sound.pop();
  buzz(15);
});

// ---------------------------------------------------------------- results

const ordinal = (n: number): string => {
  const teen = n % 100 >= 11 && n % 100 <= 13;
  return `${n}${(!teen && ['', 'st', 'nd', 'rd'][n % 10]) || 'th'}`;
};

function showResults(prevPhase: Phase | null): void {
  const { results, you } = S;
  if (!results || !you) return;
  showScreen('results');
  const own = results.ranking.find(r => r.pid === you.id);
  const won = own?.place === 1 && own.score > 0;
  $('#resAvatar').innerHTML = avatarHTML(byId(you.id) ?? {});
  $('#resTitle').textContent = !own
    ? 'Good match'
    : won
      ? 'You won!'
      : `You came ${ordinal(own.place)}`;
  const loved = results.drawings.find(d => d.id === results.favourite && d.pid === you.id);
  $('#resText').textContent = !own
    ? "You're in for the next one."
    : `${own.score} points.${loved ? ` The room loved your ${loved.word}.` : ''}`;
  showControls({
    vip: S.vip === you.id,
    entered: prevPhase !== 'results',
    here: S.players.filter(p => p.connected).length,
    min: MIN_PLAYERS,
  });
  if (prevPhase && prevPhase !== 'results') {
    guessInput.blur();
    sound.fanfare();
    if (won) confetti(90);
  }
}
const showControls = phoneControls(net);

// Last, once everything above is ready for the game's messages.
if (code) net.enter(code);
else showJoin();
