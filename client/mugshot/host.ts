/* Big screen: the lobby, who's drawing whom, the lineups and their reveals, and the results. */
import QRCode from 'qrcode';
import { photoFace } from '../../src/game/mugshot/faces';
import type {
  CaseView,
  MatchView,
  MugshotServerMessage,
  Phase,
  PlayerView,
  ReactMessage,
  ResultsView,
  RevealView,
  Settings,
  StateMessage,
} from '../../src/game/mugshot/messages';
import {
  FEELINGS,
  LEVEL_HELP,
  LEVEL_NAMES,
  REACTIONS,
  RISING,
  ROUND_OPTIONS,
} from '../../src/game/mugshot/shared';
import {
  $,
  $$,
  avatarHTML,
  caseName,
  confetti,
  connect,
  esc,
  listNames,
  logoHTML,
  partyCodeFromUrl,
  reactionSVG,
  rememberCodeInUrl,
  runClocks,
  sound,
  waitingText,
} from './common';
import { drawFace, drawMugshot, enliven } from './face';
import { Gallery } from './pad';
import { drawPhoto } from './photo';

/** The latest state from the game, before the first one arrives too. */
interface HostState {
  phase: Phase | null;
  players: PlayerView[];
  settings: Settings | null;
  match?: MatchView;
  results?: ResultsView;
}

const gallery = new Gallery();
let S: HostState = { phase: null, players: [], settings: null };
// A new game, unless the address has the code of one this screen is already hosting (a reload).
let code: string | null = partyCodeFromUrl();
const net = connect('host', {
  onMessage,
  onEntered(party) {
    code = party.code;
    rememberCodeInUrl(code);
    document.title = `Mugshot ${code}: big screen`;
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

function showEnded(text: string): void {
  $('#endedText').textContent = text;
  $('#ended').hidden = false;
}

const byId = (id: string | null | undefined): PlayerView | undefined =>
  id ? S.players.find(p => p.id === id) : undefined;

function show(id: string): void {
  $$('.screen').forEach(el => el.classList.toggle('active', el.id === `h-${id}`));
}

function onMessage(m: MugshotServerMessage): void {
  switch (m.t) {
    case 'state':
      return applyState(m);
    case 'sketch':
      if (gallery.receive(m)) gallery.paintAll(m.id);
      return;
    case 'react':
      return onReact(m);
    default:
  }
}

function applyState(s: StateMessage): void {
  const prev = S;
  S = s;
  if (s.match && prev.match && s.match.id !== prev.match.id) gallery.clear();
  const between = s.phase === 'lobby' || s.phase === 'results';
  net.setBetweenMatches(between, s.players.length);
  $('#foot').hidden = between;
  if (s.phase === 'lobby') {
    show('lobby');
    renderLobby();
  } else if (s.results) {
    show('results');
    renderResults(s.results, prev.phase);
  } else if (s.match) {
    const { round, rounds, level } = s.match;
    $('#roundInfo').textContent = `Round ${round} of ${rounds}: ${LEVEL_NAMES[level - 1]}.`;
    if (s.match.case) {
      show('case');
      renderCase(s.match, s.match.case);
    } else {
      show('work');
      renderWork(s.match, s.phase, prev.phase);
    }
  }
}

addEventListener('resize', () => {
  if (S.phase === 'lobby') fitLobbyPlayers();
});

runClocks(
  // A reveal moves at its own pace, so it isn't timed on screen.
  () => (S.phase === 'reveal' ? 0 : (S.match?.endsAt ?? 0)),
  left => {
    if (left > 0 && left <= 5 && (S.phase === 'sketch' || S.phase === 'vote')) sound.tick();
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
      color: { dark: '#1B1D0EFF', light: '#FFFFFFFF' },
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
  $('#startHint').textContent = waiting || 'or press Enter';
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
      `${avatarHTML(p)}<span class="nm">${esc(p.name)}</span>` + '<span class="kick">Remove</span>';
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
  $('#roundChips').innerHTML = ROUND_OPTIONS.map(v => chip(v, String(v), v === st.rounds)).join('');
  $('#levelChips').innerHTML = ['Rising', ...LEVEL_NAMES]
    .map((name, v) => chip(v, name, v === st.level))
    .join('');
  $('#levelHelp').textContent = LEVEL_HELP[st.level] ?? LEVEL_HELP[RISING];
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
chipClick('#roundChips', v => ({ rounds: Number(v) }));
chipClick('#levelChips', v => ({ level: Number(v) }));

$('#startBtn').addEventListener('click', () => net.send({ t: 'start' }));

// ---------------------------------------------------------------- remembering and drawing

const nameOf = (id: string): string => byId(id)?.name ?? 'Someone';

const WORK: Partial<Record<Phase, { title: string; text: string }>> = {
  brief: {
    title: 'Look at your phone',
    text: 'Each group is about to glimpse a suspect. Keep your screen to yourself.',
  },
  memory: { title: 'Remember that face', text: 'You have ten seconds, then you draw it.' },
  sketch: {
    title: 'Sketch your suspect',
    text: 'The rest of the room has to pick them out of a lineup using your sketches.',
  },
};

function renderWork(match: MatchView, phase: Phase, prevPhase: Phase | null): void {
  const words = WORK[phase];
  if (!words) return;
  $('#workTitle').textContent = words.title;
  $('#workText').textContent = words.text;
  const key = `${match.id}-${match.round}`;
  const box = $('#groups');
  if (box.dataset.key !== key) {
    box.dataset.key = key;
    box.innerHTML = match.groups
      .map((_, i) => `<div class="group"><h3>${caseName(i)}</h3><ul></ul></div>`)
      .join('');
  }
  $$('#groups ul').forEach((list, i) => {
    list.innerHTML = match.groups[i]
      .map(byId)
      .filter(p => p !== undefined)
      .map(
        p =>
          `<li class="${p.done ? 'done' : ''} ${p.connected ? '' : 'away'}">${avatarHTML(p)}<b>${esc(p.name)}</b></li>`
      )
      .join('');
  });
  const grouped = new Set(match.groups.flat());
  const late = S.players.filter(p => p.connected && !grouped.has(p.id)).map(p => p.name);
  $('#workLate').textContent = late.length ? `Here for the lineups: ${listNames(late)}` : '';
  if (phase === prevPhase) return;
  if (phase === 'memory') sound.shutter();
  else if (phase === 'sketch') sound.go();
  else sound.pop();
}

// ---------------------------------------------------------------- the lineup

let shownCase = '';
let shownStep = '';
let feelingTimer: ReturnType<typeof setInterval> | undefined;

function renderCase(match: MatchView, item: CaseView): void {
  const step = item.reveal?.step ?? 'vote';
  const artists = item.sketches.map(s => nameOf(s.pid));
  if (shownCase !== item.id) {
    shownCase = item.id;
    shownStep = '';
    $('#lineup').innerHTML = item.faces
      .map(
        (face, i) =>
          `<div class="sus" style="animation-delay:${i * 0.13}s" role="img" aria-label="Suspect ${i + 1}">${drawFace(face, { label: i + 1 })}<div class="tray"></div></div>`
      )
      .join('');
    $$('#lineup .sus > svg').forEach((svg, i) => enliven(svg, item.traits[i]));
  }
  if (!item.reveal) {
    $('#caseTitle').textContent = `${caseName(item.number - 1)}: which one is it?`;
    $('#caseText').textContent = `Sketched by ${listNames(artists)}. Everyone else, find them.`;
    renderVoters(item);
  }
  if (shownStep === step) return;
  shownStep = step;
  clearInterval(feelingTimer);
  $('#gallery').hidden = step !== 'gallery';
  $('#lineup').hidden = step === 'gallery';
  $('#voters').hidden = step !== 'vote';
  $('#lineup').classList.toggle('revealed', step === 'suspect');
  $('#stamp').innerHTML = '';
  if (step === 'vote') sound.lineup();
  if (item.reveal) renderReveal(match, item, item.reveal);
}

function renderVoters(item: CaseView): void {
  $('#voters').innerHTML = S.players
    .filter(p => p.connected && !item.sketches.some(s => s.pid === p.id))
    .map(p => {
      const cls = item.locked.includes(p.id)
        ? 'locked'
        : item.picked.includes(p.id)
          ? 'picked'
          : '';
      return `<span class="voter ${cls}" title="${esc(p.name)}">${avatarHTML(p)}</span>`;
    })
    .join('');
}

function renderTrays(reveal: RevealView, dropping: boolean): void {
  const gap = Math.min(0.25, 1.8 / Math.max(1, reveal.votes.length));
  let n = 0;
  $$('#lineup .tray').forEach((tray, i) => {
    tray.innerHTML = reveal.votes
      .filter(v => v.suspect === i)
      .map(v => {
        const delay = dropping ? 0.3 + n++ * gap : 0;
        return avatarHTML(byId(v.pid) ?? {}).replace(
          'style="',
          `style="animation-delay:${delay}s;`
        );
      })
      .join('');
  });
}

function renderReveal(match: MatchView, item: CaseView, reveal: RevealView): void {
  const title = $('#caseTitle');
  const text = $('#caseText');
  if (reveal.step === 'votes') {
    const [first, ...rest] = reveal.votes;
    title.textContent = first && !rest.length ? 'The vote is in' : 'The votes are in';
    text.textContent = !first
      ? "Nobody voted, so there's nobody to stop them."
      : rest.length
        ? 'It takes more than half of them to catch the right one.'
        : `It's all down to ${nameOf(first.pid)}.`;
    renderTrays(reveal, true);
    if (reveal.votes.length) sound.pop();
    return;
  }
  const answer = reveal.answer ?? 0;
  const { caught } = reveal;
  const hit = reveal.votes.filter(v => v.suspect === answer).length;
  title.textContent = `It was number ${answer + 1}`;
  const total = `Caught so far: ${match.caught} of ${match.closed}.`;
  text.textContent = !reveal.votes.length
    ? total
    : reveal.votes.length === 1
      ? `${nameOf(reveal.votes[0].pid)} got it ${hit ? 'right' : 'wrong'}. ${total}`
      : `${hit} of ${reveal.votes.length} votes got it right. ${total}`;
  if (reveal.step === 'suspect') {
    renderTrays(reveal, false);
    $$('#lineup .sus').forEach((el, i) => el.classList.toggle('them', i === answer));
    $('#stamp').innerHTML = caught ? '<b>Caught!</b>' : '<b class="no">They got away</b>';
    const id = item.id;
    setTimeout(() => {
      if (shownCase !== id || shownStep !== 'suspect') return;
      sound.stamp();
      if (caught) {
        sound.caught();
        confetti(140);
      } else sound.escaped();
    }, 1150);
    return;
  }
  renderGallery(item, reveal, answer);
}

const countsHTML = (reactions: number[]): string =>
  REACTIONS.map((_, e) =>
    reactions[e] ? `<span>${reactionSVG(e)}${reactions[e]}</span>` : ''
  ).join('');

/** What each artist saw beside what they drew, and how it made the others feel. */
function renderGallery(item: CaseView, reveal: RevealView, answer: number): void {
  const face = item.faces[answer];
  const box = $('#gallery');
  box.className = `gallery n${item.sketches.length}`;
  box.innerHTML =
    `<div class="culprit">${drawMugshot(face, reveal.caught)}<p>Number ${answer + 1}</p></div><div class="shots">` +
    item.sketches
      .map((s, i) => {
        const photo = reveal.photos?.[i];
        const print = photo
          ? drawPhoto(photoFace(face), photo).replace('<svg', '<svg class="print"')
          : '';
        return `<div class="shot" data-spot="${s.id}" style="animation-delay:${i * 0.15}s">
          <div class="shot-pair">${print}<canvas class="print" data-sketch="${s.id}" role="img" aria-label="Sketch by ${esc(nameOf(s.pid))}"></canvas></div>
          <div class="shot-foot">${avatarHTML(byId(s.pid) ?? {})}<span>${esc(nameOf(s.pid))}</span><span class="counts">${countsHTML(s.reactions)}</span></div>
          <p class="feeling"></p>
        </div>`;
      })
      .join('') +
    '</div>';
  gallery.paintAll();
  let turn = 0;
  const showFeelings = (): void => {
    item.sketches.forEach((s, i) => {
      const said = (reveal.feelings ?? []).filter(f => f.sketch === s.id);
      if (!said.length || (said.length === 1 && turn > 0)) return;
      const { pid, word } = said[turn % said.length];
      $$('#gallery .feeling')[i].innerHTML =
        `This made ${pid === s.pid ? 'its artist' : esc(nameOf(pid))} feel <b>${esc(FEELINGS[word])}</b>`;
    });
    turn += 1;
  };
  showFeelings();
  feelingTimer = setInterval(showFeelings, 2200);
}

function onReact(m: ReactMessage): void {
  const sketch = S.match?.case?.sketches.find(s => s.id === m.sketch);
  if (sketch) sketch.reactions[m.e] += 1;
  const spot = $$('#gallery:not([hidden]) [data-spot]').find(el => el.dataset.spot === m.sketch);
  if (spot && sketch) $('.counts', spot).innerHTML = countsHTML(sketch.reactions);
  // During the vote the sketches are only on phones, so reactions rise from the foot of the screen.
  const box = spot?.getBoundingClientRect();
  const floater = document.createElement('div');
  floater.className = 'floater';
  floater.innerHTML = reactionSVG(m.e);
  floater.style.left = `${box ? box.left + box.width * (0.55 + Math.random() * 0.35) : innerWidth * (0.1 + Math.random() * 0.8)}px`;
  floater.style.top = `${box ? box.top + box.height * 0.5 : innerHeight * 0.9}px`;
  document.body.append(floater);
  setTimeout(() => floater.remove(), 1700);
}

// ---------------------------------------------------------------- results

/** The widest the results' mugshots can be, in rem, for all of them to fit their part of the screen. */
function pictureWidth(count: number): number {
  let best = 0;
  for (let columns = 1; columns <= count; columns += 1) {
    const rows = Math.ceil(count / columns);
    best = Math.max(best, Math.min(48 / columns - 1, (34 / rows - 3.2) * 0.79));
  }
  return Math.min(12, best);
}

function renderResults(results: ResultsView, prevPhase: Phase | null): void {
  const waiting = waitingText(S.players.filter(p => p.connected).length);
  $<HTMLButtonElement>('#againBtn').disabled = !!waiting;
  $('#againBtn').textContent = waiting || 'Play again';
  if (prevPhase === 'results') return;
  const { cases, awards } = results;
  const caught = cases.filter(c => c.caught).length;
  $('#resTitle').textContent = `${caught} of ${cases.length} caught`;
  $('#resText').textContent =
    cases.length && caught === cases.length
      ? 'The streets are safe tonight.'
      : caught * 2 >= cases.length
        ? 'Good work. A few are still out there.'
        : 'Lock your doors. Better luck next match.';
  const wanted = $('#wanted');
  wanted.style.setProperty('--w', `${pictureWidth(cases.length)}rem`);
  wanted.innerHTML = cases
    .map(
      c =>
        `<figure class="${c.caught ? 'got' : ''}">${drawMugshot(c.face, c.caught)}<figcaption>${c.caught ? 'Caught' : 'At large'}</figcaption></figure>`
    )
    .join('');
  $('#resAwards').innerHTML = awards
    .map(
      (a, i) =>
        `<figure class="award" style="animation-delay:${0.2 + i * 0.12}s"><canvas class="print" data-sketch="${a.sketch}"></canvas><figcaption>${reactionSVG(a.reaction)}<span>${a.count}</span><b>${esc(nameOf(a.pid))}</b></figcaption></figure>`
    )
    .join('');
  gallery.paintAll();
  if (prevPhase) {
    sound.fanfare();
    if (caught) confetti(200);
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
$('#skipBtn').addEventListener('click', () => net.send({ t: 'skip' }));
twoClicks($('#stopBtn'), 'Stop match', 'Click again to stop', () => net.send({ t: 'lobby' }));

// ---------------------------------------------------------------- keyboard

addEventListener('keydown', e => {
  if (e.target instanceof Element && e.target.closest('button, input')) return;
  if ((S.phase === 'lobby' || S.phase === 'results') && e.key === 'Enter') {
    net.send({ t: 'start' });
  }
});

// Last, once everything above is ready for the game's messages.
if (code) net.enter(code);
else net.host('mugshot', new URLSearchParams(location.search).get('name') || '');
