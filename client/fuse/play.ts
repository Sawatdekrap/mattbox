/* Player's phone: join, then type words on your turn, and heckle on everyone else's. */
import type {
  BoomView,
  FuseServerMessage,
  MatchView,
  Phase,
  PlayerView,
  ResultsView,
  Settings,
  StateMessage,
  TriedMessage,
  TypingMessage,
  YouView,
} from '../../src/game/fuse/messages';
import {
  AVATARS,
  BONUS_LETTERS,
  FUSE_OPTIONS,
  MAX_WORD_LENGTH,
  PROMPT_OPTIONS,
  REACTIONS,
} from '../../src/game/fuse/shared';
import {
  $,
  $$,
  avatarHTML,
  awardParts,
  BOMB_SVG,
  buzz,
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
import { phoneControls } from '../party/matchControls';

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
      return (JSON.parse(localStorage.getItem('fuse.me') ?? 'null') as Me | null) || {};
    } catch {
      return {};
    }
  },
  set(v: Me): void {
    try {
      localStorage.setItem('fuse.me', JSON.stringify(v));
    } catch {
      /* storage unavailable; a reload will ask for a name again */
    }
  },
};

let me = store.get();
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

const mine = (): PlayerView | undefined => S.players.find(p => p.id === S.you?.id);
const byId = (id: string | null | undefined): PlayerView | undefined =>
  id ? S.players.find(p => p.id === id) : undefined;

function onMessage(m: FuseServerMessage): void {
  switch (m.t) {
    case 'state':
      return applyState(m);
    case 'you':
      me = { pid: m.pid, name: m.name, avatar: m.avatar };
      return store.set(me);
    case 'typing':
      return onTyping(m);
    case 'tried':
      return onTried(m);
    case 'kicked':
      S.you = null;
      removedNote = 'The host kicked you from the game. Join again whenever you like.';
      return showJoin(removedNote);
    default:
  }
}

function applyState(s: StateMessage): void {
  const prev = { phase: S.phase, match: S.match, players: S.players };
  S = { ...S, ...s, you: s.you || null };
  if (s.phase !== 'results') S.results = undefined;
  if (s.phase === 'lobby') S.match = undefined;
  // A match has started: play it. The name being typed is still there the next time.
  if (s.phase !== 'lobby') editing = false;
  if (!S.you || editing) return showJoin(S.you ? undefined : removedNote);
  if (s.phase === 'lobby') showLobby();
  else if (s.phase === 'results') showResults(prev.phase);
  else showPlay(prev);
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

function rulesHTML(st: Settings): string {
  return [
    st.lives === 1 ? '1 life' : `${st.lives} lives`,
    FUSE_OPTIONS.find(o => o.id === st.fuse)?.rule ?? '',
    PROMPT_OPTIONS.find(o => o.id === st.prompts)?.rule ?? '',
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

// ---------------------------------------------------------------- play

$('#miniBomb .bomb-wrap').innerHTML = BOMB_SVG;

/** This phone's word, while it holds the bomb. */
let entry = '';
/** The turn this phone last held the bomb on, so a new turn starts a fresh word. */
let myTurn = -1;
let clearTimer: ReturnType<typeof setTimeout> | null = null;
let countdownTimer: ReturnType<typeof setTimeout> | null = null;
let msgTimer: ReturnType<typeof setTimeout> | null = null;

const holding = (): boolean => S.phase === 'turn' && !!S.you && S.match?.holder === S.you.id;

function setMsg(text: string, cls = '', ms = 0): void {
  const el = $('#msg');
  el.textContent = text;
  el.className = `msg ${cls}`;
  if (msgTimer) clearTimeout(msgTimer);
  msgTimer = ms ? setTimeout(restMsg, ms) : null;
}

/** Clears the message, unless one is still showing for a while (such as "Fixed a slip"). */
function clearMsg(): void {
  if (!msgTimer) setMsg('');
}

/** The message that stays up while someone else has the bomb: "You're next!", or why you wait. */
function restMsg(): void {
  const you = S.you;
  const match = S.match;
  const p = mine();
  if (S.phase !== 'turn' || !you || !match || holding()) return setMsg('');
  const inMatch = !!p?.inMatch;
  const out = inMatch && p!.lives <= 0;
  if (match.next === you.id && inMatch && !out) setMsg("You're next!", 'next');
  else if (out) setMsg("You're out. Cheer them on!", 'soft');
  else if (!inMatch) setMsg("You're in for the next match", 'soft');
  else setMsg('');
}

/** A word that just passed, held on screen a moment before the next one replaces it. */
let goodWord: ReturnType<typeof setTimeout> | null = null;
function holdGoodWord(word: string, ms: number): void {
  dropGoodWord();
  renderEntry(word, 'good');
  goodWord = setTimeout(() => {
    goodWord = null;
    if (S.phase === 'turn') renderEntry(holding() ? entry : (S.match?.typing ?? ''));
  }, ms);
}
function dropGoodWord(): void {
  if (goodWord) clearTimeout(goodWord);
  goodWord = null;
}

function overlay(html: string, ms = 0, cls = ''): void {
  const el = $('#overlay');
  el.className = `overlay show ${cls}`;
  el.innerHTML = html;
  if (ms) setTimeout(() => el.classList.remove('show'), ms);
}

function renderEntry(text: string, cls = ''): void {
  const el = $('#entry');
  const prompt = S.match?.prompt ?? '';
  el.innerHTML = (text ? wordHTML(text, prompt) : '') + (holding() ? '<i class="caret"></i>' : '');
  el.className = `entry ${cls}`;
  el.style.setProperty('--len', String(Math.max(7, text.length)));
}

function renderHud(): void {
  const p = mine();
  const you = S.you;
  if (!you) return;
  $('#hudAvatar').innerHTML = avatarHTML(you);
  const max = S.match?.maxLives ?? 3;
  $('#hudHearts').innerHTML = p?.inMatch ? heartsHTML(p.lives, Math.max(max, p.lives)) : '';
  $('#hudWords').textContent = String(p?.words ?? 0);
}

function renderTracker(): void {
  const have = new Set(mine()?.letters ?? '');
  $('#tracker').innerHTML = [...BONUS_LETTERS]
    .map(l => `<span class="${have.has(l) ? 'got' : ''}">${l.toUpperCase()}</span>`)
    .join('');
}

function showPlay(prev: { phase: Phase | null; match?: MatchView; players: PlayerView[] }): void {
  const match = S.match;
  const you = S.you;
  if (!match || !you) return;
  showScreen('play');
  const p = mine();
  const inMatch = !!p?.inMatch;
  const out = inMatch && p!.lives <= 0;
  const before = prev.players.find(x => x.id === you.id);
  renderHud();
  if (before && p && p.lives < before.lives) {
    $('#hudHearts').querySelectorAll('.heart')[p.lives]?.classList.add('break');
  }
  renderTracker();

  const stage = $('#stage');
  const promptEl = $('#prompt');
  const promptText = S.phase === 'countdown' ? '' : match.prompt.toUpperCase();
  if (promptEl.textContent !== promptText) {
    promptEl.textContent = promptText;
    replay(promptEl, 'pop');
  }

  if (S.phase !== 'countdown' && countdownTimer) {
    clearTimeout(countdownTimer);
    countdownTimer = null;
    $('#overlay').className = 'overlay';
  }

  const mineNow = holding();
  stage.classList.toggle('mine', mineNow);
  $('#keyboard').hidden = !mineNow;
  $('#waitingBox').hidden = mineNow;
  $('.tracker-label').hidden = !inMatch || out;
  $('#tracker').hidden = !inMatch || out;

  if (S.phase === 'countdown') {
    $('#whose').textContent = inMatch ? 'Get ready…' : "You're in for the next match";
    renderEntry('');
    setMsg('');
    runCountdown(match.startsAt);
    return;
  }

  if (S.phase === 'turn') {
    $('#miniBomb').classList.add('live');
    if (mineNow) {
      if (match.turn !== myTurn) {
        myTurn = match.turn;
        // A reconnect mid-turn picks up the word where it was.
        entry = match.typing;
        if (clearTimer) clearTimeout(clearTimer);
        clearTimer = null;
        sound.yours();
        buzz([60, 40, 60]);
        clearMsg();
        // The bomb's back (playing solo): your last word gives way at once to the new one. A fixed
        // slip still shows in the message underneath.
        dropGoodWord();
      }
      $('#whose').textContent = 'Your turn! Type a word with';
      renderEntry(entry);
      renderKeys();
    } else {
      const holder = byId(match.holder);
      $('#whose').innerHTML = holder ? `<b>${esc(holder.name)}</b> has the bomb` : '';
      if (!goodWord) renderEntry(match.typing);
      const next = match.next === you.id && inMatch && !out;
      if (next && prev.match?.next !== you.id) buzz(30);
      // A message still showing for a while (such as "Fixed a slip") gives way to this after.
      if (!msgTimer) restMsg();
    }
    if (before && p && p.lives > before.lives) {
      setMsg('+1 life!', 'life', 1600);
      sound.life();
      buzz([30, 40, 30, 40, 80]);
    }
    return;
  }

  if (S.phase === 'boom' && match.boom) renderBoom(match.boom, prev);
}

/**
 * The scene after a boom, in step with the big screen: the bang, the life lost, what it could have
 * been, and the word played for the victim to send the bomb on.
 */
function renderBoom(boom: BoomView, prev: { phase: Phase | null; match?: MatchView }): void {
  const you = S.you!;
  const mineBoom = boom.victim === you.id;
  const victim = byId(boom.victim);
  const name = mineBoom ? 'You' : victim ? `<b>${esc(victim.name)}</b>` : 'Someone';
  const entered = prev.phase !== 'boom' || prev.match?.boom?.step !== boom.step;
  const entryEl = $('#entry');
  dropGoodWord();
  $('#miniBomb').classList.remove('live');
  if (entered) setMsg('');

  if (boom.step === 'boom') {
    $('#whose').innerHTML = mineBoom ? 'Boom! It went off on you' : `Boom! It went off on ${name}`;
    entryEl.className = 'entry';
    entryEl.innerHTML = '';
    if (entered) {
      replay($('#miniBomb'), 'boom');
      if (mineBoom) {
        overlay(`<span class="ov-boom">Boom!</span>`, 0, 'boom');
        sound.boom();
        buzz([300, 80, 200]);
      } else {
        sound.whoosh();
      }
    }
    return;
  }

  $('#whose').innerHTML = mineBoom
    ? boom.out
      ? "You're out"
      : 'You lose a life'
    : boom.out
      ? `${name} is out`
      : `${name} loses a life`;

  if (boom.step === 'life') {
    entryEl.className = 'entry';
    entryEl.innerHTML = '';
    if (entered && mineBoom && victim) {
      overlay(
        `<span class="ov-life">${avatarHTML(victim)}` +
          `<span class="ov-hearts">${lostHeartsHTML(victim.lives, S.match?.maxLives ?? 3)}</span></span>` +
          `<span class="ov-sub ${boom.out ? 'out' : ''}">${boom.out ? "You're out!" : 'You lose a life'}</span>`,
        0,
        'life'
      );
      sound.lose(boom.out);
      buzz([120, 60, 120]);
    }
    return;
  }

  $('#overlay').className = 'overlay';
  if (boom.step === 'examples') {
    entryEl.className = 'entry examples';
    entryEl.innerHTML = boom.examples.length
      ? `<span class="ex-lead">It could have been</span>${boom.examples
          .map(w => `<span class="ex">${wordHTML(w, boom.prompt)}</span>`)
          .join('')}`
      : '';
    return;
  }

  // The word played for the victim, as if they'd typed it, and the bomb moves on.
  const word = boom.played ?? '';
  $('#whose').innerHTML = mineBoom ? 'Played for you' : `Played for ${name}`;
  renderEntry(word, 'good');
  setMsg('The bomb moves on', 'soft');
  if (entered) sound.good(word.length);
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
  if (S.phase !== 'turn' || !S.match || m.turn !== S.match.turn) return;
  S.match.typing = m.text;
  if (!holding() && !goodWord) renderEntry(m.text);
}

function onTried(m: TriedMessage): void {
  if (m.pid !== S.you?.id) {
    if (m.result !== 'ok') replay($('#entry'), 'shake');
    return;
  }
  if (m.result === 'ok') {
    // A slip that was fixed shows the word it counted as, a little longer.
    if (m.typed) {
      setMsg(`Fixed a slip: ${m.typed.toUpperCase()} → ${m.word.toUpperCase()}`, 'soft', 2000);
    }
    sound.good(m.word.length);
    buzz(20);
    entry = '';
    holdGoodWord(m.word, m.typed ? 1400 : 700);
    return;
  }
  sound.bad();
  buzz([80, 40, 80]);
  setMsg(verdictText(m.result, S.match?.prompt ?? ''), 'bad', 1600);
  renderEntry(entry, 'bad');
  // Clear the word away, ready for the next try.
  if (clearTimer) clearTimeout(clearTimer);
  clearTimer = setTimeout(() => {
    clearTimer = null;
    if (!holding()) return;
    entry = '';
    renderEntry(entry);
    sendTyping();
  }, 420);
}

// ---------------------------------------------------------------- keyboard

const ROWS = ['qwertyuiop', 'asdfghjkl', 'zxcvbnm'];
$('#keyboard').innerHTML =
  ROWS.map(
    (row, i) =>
      `<div class="krow">${[...row]
        .map(k => `<button type="button" class="key" data-k="${k}">${k.toUpperCase()}</button>`)
        .join('')}${
        i === 2
          ? '<button type="button" class="key back" data-k="back" aria-label="Delete">⌫</button>'
          : ''
      }</div>`
  ).join('') +
  '<div class="krow"><button type="button" class="key go" data-k="go">Go!</button></div>';

/** Lights the keys for bonus letters this player still needs. */
function renderKeys(): void {
  const have = new Set(mine()?.letters ?? '');
  for (const key of $$('.key[data-k]', $('#keyboard'))) {
    const k = key.dataset.k ?? '';
    key.classList.toggle('need', k.length === 1 && BONUS_LETTERS.includes(k) && !have.has(k));
  }
}

function sendTyping(): void {
  if (S.match) net.send({ t: 'type', turn: S.match.turn, text: entry });
}

function press(k: string): void {
  if (!holding() || !S.match) return;
  if (goodWord) {
    dropGoodWord();
    renderEntry(entry);
  }
  if (k === 'go') {
    if (!entry) return;
    net.send({ t: 'word', turn: S.match.turn, text: entry });
    return;
  }
  if (clearTimer) {
    // A key during the clear-away starts the next try now.
    clearTimeout(clearTimer);
    clearTimer = null;
    entry = '';
  }
  if (k === 'back') entry = entry.slice(0, -1);
  else if (entry.length < MAX_WORD_LENGTH) entry += k;
  sound.key();
  renderEntry(entry);
  sendTyping();
}

/** The key nearest a touch, so a touch in a gap between keys still lands on one. */
function nearestKey(x: number, y: number): HTMLElement | null {
  let best: HTMLElement | null = null;
  let bestDistance = Infinity;
  for (const key of $$('.key', $('#keyboard'))) {
    const r = key.getBoundingClientRect();
    const dx = Math.max(r.left - x, 0, x - r.right);
    const dy = Math.max(r.top - y, 0, y - r.bottom);
    const distance = dx * dx + dy * dy;
    if (distance < bestDistance) {
      best = key;
      bestDistance = distance;
    }
  }
  return best;
}

// The letter pops up above the finger, as on a phone's own keyboard.
const keyPop = document.createElement('div');
keyPop.className = 'key-pop';
keyPop.setAttribute('aria-hidden', 'true');
$('#keyboard').appendChild(keyPop);
let popTimer: ReturnType<typeof setTimeout> | null = null;
function popKey(key: HTMLElement): void {
  const k = key.dataset.k ?? '';
  if (k.length !== 1) return;
  const box = $('#keyboard').getBoundingClientRect();
  const r = key.getBoundingClientRect();
  keyPop.textContent = k.toUpperCase();
  keyPop.style.left = `${r.left - box.left + r.width / 2}px`;
  keyPop.style.top = `${r.top - box.top}px`;
  keyPop.classList.add('show');
  if (popTimer) clearTimeout(popTimer);
  popTimer = setTimeout(() => keyPop.classList.remove('show'), 260);
}

// Keys act on touch down, for speed. Holding delete clears the word.
let holdTimer: ReturnType<typeof setTimeout> | null = null;
$('#keyboard').addEventListener('pointerdown', e => {
  const key = nearestKey(e.clientX, e.clientY);
  if (!key?.dataset.k) return;
  e.preventDefault();
  const k = key.dataset.k;
  if (!reducedMotion) replay(key, 'pressed');
  popKey(key);
  if (navigator.vibrate) navigator.vibrate(8);
  press(k);
  if (k === 'back') {
    holdTimer = setTimeout(() => {
      if (!holding()) return;
      entry = '';
      renderEntry(entry);
      sendTyping();
    }, 450);
  }
});
for (const ev of ['pointerup', 'pointercancel', 'pointerleave']) {
  $('#keyboard').addEventListener(ev, () => {
    if (holdTimer) clearTimeout(holdTimer);
    holdTimer = null;
  });
}

// ---------------------------------------------------------------- reactions

$('#reacts').innerHTML = REACTIONS.map(
  (r, i) =>
    `<button type="button" class="react-btn" data-e="${i}" aria-label="React ${r}">${r}</button>`
).join('');
$('#reacts').addEventListener('pointerdown', e => {
  const b = (e.target as Element).closest<HTMLElement>('.react-btn');
  if (!b) return;
  e.preventDefault();
  replay(b, 'pressed');
  net.send({ t: 'react', e: Number(b.dataset.e) });
  buzz(10);
});

// ---------------------------------------------------------------- results

function showResults(prevPhase: Phase | null): void {
  const r = S.results;
  const you = S.you;
  if (!r || !you) return;
  showScreen('results');
  $('#resAvatar').innerHTML = avatarHTML(you);
  const mineRow = r.standings.find(s => s.id === you.id);
  const winner = byId(r.standings[0]?.id);
  if (!mineRow) {
    $('#resPlace').textContent = winner && !r.solo ? `${winner.name} wins!` : 'Match over';
    $('#resScore').textContent = "You're in for the next one.";
    $('#resBest').textContent = '';
  } else if (r.solo) {
    $('#resPlace').textContent = `${mineRow.words} ${mineRow.words === 1 ? 'word' : 'words'}`;
    $('#resScore').textContent = 'before the bang. Practice makes perfect!';
    $('#resBest').textContent = mineRow.longest ? `Longest: ${mineRow.longest.toUpperCase()}` : '';
  } else {
    const won = mineRow.place === 1;
    $('#resPlace').textContent = won ? 'You win!' : ordinal(mineRow.place);
    $('#resScore').textContent = won
      ? 'Last one standing.'
      : `${winner ? `${winner.name} won. ` : ''}Next match is yours.`;
    $('#resBest').textContent =
      `${mineRow.words} ${mineRow.words === 1 ? 'word' : 'words'}` +
      (mineRow.longest ? `, longest ${mineRow.longest.toUpperCase()}` : '');
    if (won && prevPhase !== 'results') {
      sound.fanfare();
      buzz([60, 60, 60, 60, 200]);
      confetti(140);
    }
  }
  // Any highlights this player won.
  $('#resAwards').innerHTML = r.awards
    .filter(award => award.pid === you.id)
    .map(award => {
      const { title, big, detail } = awardParts(award);
      return `<li><span class="ra-title">${esc(title)}</span><span class="ra-big">${big}</span><span class="ra-detail">${esc(detail)}</span></li>`;
    })
    .join('');
  showControls({
    vip: S.vip === you.id,
    entered: prevPhase !== 'results',
    here: S.players.filter(p => p.connected).length,
  });
}

const showControls = phoneControls(net);
