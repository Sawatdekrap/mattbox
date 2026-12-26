/* Player's phone: join, remember a suspect, sketch them, then look through everyone else's sketches
   and pick suspects out of the lineup on the big screen. */
import {
  FEELINGS,
  FEELINGS_OFFERED,
  INKS,
  LEVEL_NAMES,
  RISING,
  AVATARS,
  REACTIONS,
} from '../../src/game/mugshot/shared';
import type {
  CaseView,
  MatchView,
  MugshotServerMessage,
  Phase,
  PlayerView,
  ResultsView,
  Settings,
  SketchMessage,
  StateMessage,
  YouView,
} from '../../src/game/mugshot/messages';
import {
  $,
  $$,
  avatarHTML,
  buzz,
  caseName,
  confetti,
  connect,
  esc,
  listNames,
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
  waitingText,
} from './common';
import { phoneControls } from '../party/matchControls';
import { drawFace } from './face';
import { Gallery, Pad } from './pad';
import type { Tool } from './pad';
import { drawPhoto } from './photo';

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
      return (JSON.parse(localStorage.getItem('mugshot.me') ?? 'null') as Me | null) || {};
    } catch {
      return {};
    }
  },
  set(v: Me): void {
    try {
      localStorage.setItem('mugshot.me', JSON.stringify(v));
    } catch {
      /* storage unavailable; a reload will ask for a name again */
    }
  },
};

let me = store.get();
const gallery = new Gallery();
let S: PhoneState = { phase: null, players: [], you: null };
let editing = false;
/** Reconnected since the last state: some of the sketch may not have arrived. */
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

function onMessage(m: MugshotServerMessage): void {
  switch (m.t) {
    case 'state':
      return applyState(m);
    case 'you':
      me = { pid: m.pid, name: m.name, avatar: m.avatar };
      return store.set(me);
    case 'sketch':
      return onSketch(m);
    case 'kicked':
      S.you = null;
      removedNote = 'The host kicked you from the game. Join again whenever you like.';
      return showJoin(removedNote);
    default:
  }
}

function applyState(s: StateMessage): void {
  const prev = S;
  S = { ...s, you: s.you || null };
  // A new match: the last one's sketches are done with.
  if (s.match && s.match.id !== prev.match?.id && prev.match) gallery.clear();
  // Finish the line being drawn when the drawing stops, however it did.
  if (s.phase !== 'sketch') pad.lift();
  // A match has started: play it. The name being typed is still there the next time.
  if (s.phase !== 'lobby') editing = false;
  if (!S.you || editing) return showJoin(S.you ? undefined : removedNote);
  if (s.phase === 'lobby') return showLobby();
  if (s.phase === 'results') return showResults(prev.phase);
  if (!S.match) return;
  if (S.match.case) return showCase(S.match.case, S.you);
  if (S.you.group === undefined) return showLate();
  if (s.phase === 'memory') return showMemory(S.you, prev.phase);
  if (s.phase === 'sketch') return showSketch(S.match, S.you, prev.phase);
  showBrief(S.match, S.you, prev.phase);
}

const byGroup = (match: MatchView, you: YouView): PlayerView[] =>
  (match.groups[you.group ?? -1] ?? [])
    .filter(id => id !== you.id)
    .map(byId)
    .filter(p => p !== undefined);

runClocks(
  // A reveal moves at its own pace, so it isn't timed on screen.
  () => (S.phase === 'reveal' ? 0 : (S.match?.endsAt ?? 0)),
  left => {
    // The game allows a moment after the bell for the last of a line to arrive.
    if (left === 0 && S.phase === 'sketch') {
      pad.lift();
      $('#s-sketch').classList.add('over');
    }
    if (left > 0 && left <= 5 && (S.phase === 'sketch' || S.phase === 'vote')) sound.tick();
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
      ? `You're in. Mugshot needs ${MIN_PLAYERS} players, so tell your friends to scan the code.`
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
    st.level === RISING ? 'Suspects get harder' : `${LEVEL_NAMES[st.level - 1]} suspects`,
  ]
    .map(r => `<li>${esc(r)}</li>`)
    .join('');
}

// ---------------------------------------------------------------- before and during a memory

function showWait(title: string, text: string): void {
  showScreen('wait');
  $('#waitArt').innerHTML = S.you ? avatarHTML(byId(S.you.id) ?? {}) : '';
  $('#waitTitle').textContent = title;
  $('#waitText').textContent = text;
}

function showLate(): void {
  showWait("You're in", "This round's sketches are under way. You'll help pick the suspects out.");
}

function showBrief(match: MatchView, you: YouView, prevPhase: Phase | null): void {
  const others = byGroup(match, you).map(p => p.name);
  showWait(
    `You're on ${caseName(you.group ?? 0)}`,
    others.length
      ? `So ${others.length === 1 ? 'is' : 'are'} ${listNames(others)}. You'll each glimpse the same suspect from a different spot. Keep your screen to yourself.`
      : "It's all down to you. You'll glimpse your suspect, then draw them. Keep your screen to yourself."
  );
  if (prevPhase !== 'brief') buzz(40);
}

function showMemory(you: YouView, prevPhase: Phase | null): void {
  showScreen('memory');
  if (!you.memory || (prevPhase === 'memory' && $('#memory').childElementCount)) return;
  $('#memory').innerHTML = drawPhoto(you.memory.face, you.memory.photo);
  sound.shutter();
  buzz(60);
}

// ---------------------------------------------------------------- drawing

/** The sketch on the pad. */
let padId: string | null = null;
const pad = new Pad($<HTMLCanvasElement>('#pad'), message => {
  if (padId) net.send({ ...message, id: padId });
});

const TOOLS: { id: Tool; label: string; svg: string }[] = [
  { id: 'thin', label: 'Thin', svg: '<path d="M5 19L19 5" stroke-width="3"/>' },
  { id: 'thick', label: 'Thick', svg: '<path d="M7 17L17 7" stroke-width="9"/>' },
  {
    id: 'fill',
    label: 'Fill',
    svg: '<path d="M4 12L12 4L20 12L12 20Z" fill="currentColor" stroke-width="2"/><path d="M21.5 15v4" stroke-width="3"/>',
  },
];

function renderTools(): void {
  $('#brushes').innerHTML = TOOLS.map(
    t =>
      `<button type="button" role="radio" aria-checked="${t.id === pad.tool}" data-tool="${t.id}" aria-label="${t.label}"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-linecap="round" stroke-linejoin="round">${t.svg}</svg></button>`
  ).join('');
  $$('#inks [data-ink]').forEach(el =>
    el.setAttribute('aria-pressed', String(el.dataset.ink === pad.color))
  );
  const custom = !INKS.includes(pad.color);
  $('#anyInk').classList.toggle('on', custom);
  $('#anyInk').style.setProperty('--ink-now', custom ? pad.color : 'transparent');
}

$('#inks').innerHTML =
  INKS.map(
    (c, i) =>
      `<button type="button" data-ink="${c}" style="background:${c}" aria-label="Colour ${i + 1}"></button>`
  ).join('') +
  '<label id="anyInk" class="any"><input type="color" value="#8446c9" aria-label="Any colour"></label>';

$('#inks').addEventListener('click', e => {
  const ink = (e.target as Element).closest<HTMLElement>('[data-ink]')?.dataset.ink;
  if (!ink) return;
  pad.color = ink;
  renderTools();
});
$('#anyInk input').addEventListener('input', e => {
  pad.color = (e.target as HTMLInputElement).value.toLowerCase();
  renderTools();
});
$('#brushes').addEventListener('click', e => {
  const tool = (e.target as Element).closest<HTMLElement>('[data-tool]')?.dataset.tool;
  if (!tool) return;
  pad.tool = tool as Tool;
  renderTools();
});
$('#undo').addEventListener('click', () => pad.undo());
const sendDone = (done: boolean): void => {
  pad.lift();
  if (padId) net.send({ t: 'done', id: padId, done });
};
$('#done').addEventListener('click', () => {
  sendDone(true);
  buzz(30);
});
$('#keepDrawing').addEventListener('click', () => sendDone(false));
renderTools();

function showSketch(match: MatchView, you: YouView, prevPhase: Phase | null): void {
  showScreen('sketch');
  if (you.sketch && padId !== you.sketch) {
    // A new sketch. After a reload the game sends back what it has of it (see onSketch).
    padId = you.sketch;
    pad.load([]);
  } else if (needsResend && !pad.isEmpty) {
    pad.resend();
  }
  needsResend = false;
  if (prevPhase !== 'sketch') {
    $('#s-sketch').classList.toggle('over', now() >= match.endsAt);
    $('#memory').innerHTML = '';
    sound.go();
    buzz([40, 60, 40]);
  }
  $('#handedIn').hidden = !byId(you.id)?.done;
}

function onSketch(m: SketchMessage): void {
  const steps = gallery.receive(m);
  if (!steps) return;
  if (S.phase !== 'sketch') return gallery.paintAll(m.id);
  // This phone's own sketch, back after a reload. If they've already drawn more, theirs wins.
  if (m.id === padId && pad.isEmpty) pad.load(steps);
}

// ---------------------------------------------------------------- a case

let shownCase = '';
let shownStep = '';
let sketchIndex = 0;
/** The words offered for each sketch, so they don't change under a thumb. */
const offered = new Map<string, number[]>();

function pickTab(tab: 'sketches' | 'suspects'): void {
  $('#tab-sketches').setAttribute('aria-selected', String(tab === 'sketches'));
  $('#tab-suspects').setAttribute('aria-selected', String(tab === 'suspects'));
  $('#paneSketches').hidden = tab !== 'sketches';
  $('#paneSuspects').hidden = tab !== 'suspects';
  // It can't scroll while it's hidden.
  if (tab === 'sketches') scrollToSketch(sketchIndex, false);
}
$('#tab-sketches').addEventListener('click', () => pickTab('sketches'));
$('#tab-suspects').addEventListener('click', () => pickTab('suspects'));

const reel = $('#reel');
function scrollToSketch(index: number, smooth = true): void {
  reel.scrollTo({ left: index * reel.clientWidth, behavior: smooth ? 'smooth' : 'instant' });
}
reel.addEventListener('scroll', () => {
  const item = S.match?.case;
  if (!item || !reel.clientWidth) return;
  const index = Math.round(reel.scrollLeft / reel.clientWidth);
  if (index === sketchIndex || !item.sketches[index]) return;
  sketchIndex = index;
  renderSketchBar(item);
});
$('#dots').addEventListener('click', e => {
  const dot = (e.target as Element).closest<HTMLElement>('[data-i]');
  if (dot) scrollToSketch(Number(dot.dataset.i));
});

function showCase(item: CaseView, you: YouView): void {
  showScreen('case');
  const artist = item.sketches.some(s => s.pid === you.id);
  const step = item.reveal?.step ?? 'vote';
  if (shownCase !== item.id) {
    shownCase = item.id;
    shownStep = '';
    $('#caseTitle').textContent = caseName(item.number - 1);
    reel.innerHTML = item.sketches
      .map(
        s =>
          `<figure><canvas class="print" data-sketch="${s.id}" role="img" aria-label="Sketch by ${esc(byId(s.pid)?.name ?? 'someone')}"></canvas><figcaption>By ${s.pid === you.id ? 'you' : esc(byId(s.pid)?.name ?? 'someone')}</figcaption></figure>`
      )
      .join('');
    gallery.paintAll();
    $('#suspects').innerHTML = item.faces
      .map(
        (face, i) =>
          `<button type="button" role="radio" data-i="${i}" aria-label="Number ${i + 1}">${drawFace(face, { label: i + 1 })}</button>`
      )
      .join('');
    // Voters start on different sketches, so every one gets looked at.
    const voters = S.players.filter(p => !item.sketches.some(s => s.pid === p.id));
    sketchIndex = artist
      ? 0
      : Math.max(
          0,
          voters.findIndex(p => p.id === you.id)
        ) % item.sketches.length;
    pickTab('sketches');
    buzz(40);
  }
  $('#tabs').hidden = artist;
  renderSketchBar(item);
  renderSuspects(item, you);
  $('#caseNote').textContent = caseNote(item, you, artist);
  if (shownStep === step) return;
  shownStep = step;
  if (step === 'gallery') pickTab('sketches');
  if (step === 'suspect') {
    const good = artist ? item.reveal!.caught : you.vote === item.reveal!.answer;
    if (good) sound.go();
    buzz(good ? [30, 50, 30] : 200);
    if (!artist) pickTab('suspects');
  }
}

function caseNote(item: CaseView, you: YouView, artist: boolean): string {
  const { reveal } = item;
  if (!reveal) {
    if (artist) return "This one's yours. No hints! React to the sketches while the room votes.";
    if (you.vote === undefined) return 'Look through the sketches, then pick a suspect.';
    if (item.locked.includes(you.id)) return `Locked in: number ${you.vote + 1}`;
    return `You picked number ${you.vote + 1}. Lock it in, or change your mind.`;
  }
  if (reveal.answer === undefined) return 'Votes are in. Eyes on the big screen.';
  const it = `It was number ${reveal.answer + 1}.`;
  if (artist) return reveal.caught ? `Caught! ${it}` : `They got away. ${it}`;
  return you.vote === reveal.answer ? `You got them! ${it}` : `${it} The next one's yours.`;
}

function renderSketchBar(item: CaseView): void {
  const you = S.you;
  const sketch = item.sketches[Math.min(sketchIndex, item.sketches.length - 1)];
  if (!sketch || !you) return;
  $('#dots').innerHTML =
    item.sketches.length < 2
      ? ''
      : item.sketches
          .map(
            (_, i) =>
              `<button type="button" data-i="${i}" class="${i === sketchIndex ? 'on' : ''}" aria-label="Sketch ${i + 1}"></button>`
          )
          .join('');
  const words = $('#feel');
  words.hidden = !!item.reveal || !item.sketches.some(s => s.pid === you.id);
  if (words.hidden) return;
  const picked = you.feelings?.[sketch.id];
  let offer = offered.get(sketch.id);
  if (!offer) {
    offer = FEELINGS.map((_, i) => ({ i, at: Math.random() }))
      .sort((a, b) => a.at - b.at)
      .slice(0, FEELINGS_OFFERED)
      .map(({ i }) => i);
    // Picked before a reload.
    if (picked !== undefined && !offer.includes(picked)) offer[0] = picked;
    offered.set(sketch.id, offer);
  }
  $('#feelWords').innerHTML = offer
    .map(
      w =>
        `<button type="button" role="radio" aria-checked="${w === picked}" data-w="${w}">${FEELINGS[w]}</button>`
    )
    .join('');
}
$('#feelWords').addEventListener('click', e => {
  const word = (e.target as Element).closest<HTMLElement>('[data-w]')?.dataset.w;
  const sketch = S.match?.case?.sketches[sketchIndex];
  if (word === undefined || !sketch) return;
  net.send({ t: 'feel', sketch: sketch.id, word: Number(word) });
  sound.pop();
});

$('#reacts').innerHTML = REACTIONS.map(
  (_, e) =>
    `<button type="button" data-e="${e}" aria-label="${REACTION_NAMES[e]}">${reactionSVG(e)}</button>`
).join('');
$('#reacts').addEventListener('click', e => {
  const button = (e.target as Element).closest<HTMLElement>('[data-e]');
  const sketch = S.match?.case?.sketches[sketchIndex];
  if (!button || !sketch) return;
  net.send({ t: 'react', sketch: sketch.id, e: Number(button.dataset.e) });
  replay(button, 'pressed');
  sound.pop();
  buzz(15);
});

function renderSuspects(item: CaseView, you: YouView): void {
  const locked = !!item.reveal || item.locked.includes(you.id);
  const answer = item.reveal?.answer;
  $$<HTMLButtonElement>('#suspects button').forEach((button, i) => {
    button.setAttribute('aria-checked', String(i === you.vote));
    button.disabled = locked;
    button.classList.toggle('them', i === answer);
    button.classList.toggle('dim', answer !== undefined && i !== answer && i !== you.vote);
  });
  const lock = $<HTMLButtonElement>('#lock');
  lock.hidden = !!item.reveal;
  lock.disabled = locked || you.vote === undefined;
  lock.textContent = locked ? 'Locked in' : 'Lock it in';
}
$('#suspects').addEventListener('click', e => {
  const button = (e.target as Element).closest<HTMLButtonElement>('button');
  const item = S.match?.case;
  if (!button || button.disabled || !item) return;
  net.send({ t: 'vote', case: item.id, suspect: Number(button.dataset.i) });
  sound.pop();
  buzz(15);
});
$('#lock').addEventListener('click', () => {
  const item = S.match?.case;
  if (!item) return;
  net.send({ t: 'lock', case: item.id });
  buzz(30);
});

// ---------------------------------------------------------------- results

function showResults(prevPhase: Phase | null): void {
  const { results, you } = S;
  if (!results || !you) return;
  showScreen('results');
  const caught = results.cases.filter(c => c.caught).length;
  $('#resTitle').textContent = `${caught} of ${results.cases.length} caught`;
  const own = results.cases.filter(c => c.artists.includes(you.id));
  const ownCaught = own.filter(c => c.caught).length;
  $('#resText').textContent = own.length
    ? `Your sketches helped catch ${ownCaught} of your ${own.length} ${own.length === 1 ? 'suspect' : 'suspects'}.`
    : 'Next match, you sketch too.';
  const awards = results.awards.filter(a => a.pid === you.id);
  $('#resAwards').innerHTML = awards
    .map(
      a =>
        `<figure><canvas class="print" data-sketch="${a.sketch}"></canvas><figcaption>${reactionSVG(a.reaction)} Most in the match: ${a.count}</figcaption></figure>`
    )
    .join('');
  gallery.paintAll();
  showControls({
    vip: S.vip === you.id,
    entered: prevPhase !== 'results',
    here: S.players.filter(p => p.connected).length,
    min: MIN_PLAYERS,
  });
  if (prevPhase && prevPhase !== 'results') {
    sound.fanfare();
    if (awards.length) confetti(90);
  }
}
const showControls = phoneControls(net);

// Last, once everything above is ready for the game's messages.
if (code) net.enter(code);
else showJoin();
