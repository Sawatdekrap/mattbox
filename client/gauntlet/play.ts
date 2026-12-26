/* Gauntlet's phone page: join, then play each minigame when the big screen calls it. */
import {
  formatScore,
  formatThreshold,
  instructionFor,
  LIVES,
  MINIGAMES,
} from '../../src/game/gauntlet/minigames';
import type { Detail, EventKind } from '../../src/game/gauntlet/minigames';
import {
  $,
  avatar,
  buzz,
  confetti,
  connect,
  el,
  hearts,
  icon,
  now,
  ordinal,
  partyCodeFromUrl,
  placeOf,
  rememberCodeInUrl,
  replay,
  showScreen,
  sound,
} from './common';
import { phoneControls } from '../party/matchControls';
import type { PlayerView, ResultRowView, RoundView, StateView } from './common';
import { burst, centerOf, flash, shake, shockwave } from './fx';
import { RUNNERS } from './games';
import type { RunningGame } from './games';
import { runTutorial } from './tutorial/player';

interface Me {
  pid?: string;
  name?: string;
}

const ME_KEY = 'gauntlet.me';
/** A name passed in the link (?name=), offered when there's none saved. */
const suggestedName = (new URLSearchParams(location.search).get('name') ?? '').slice(0, 16);
/** Progress goes to the big screen at most this often. Final scores go at once. */
const PROGRESS_EVERY_MS = 150;

function loadMe(): Me {
  try {
    return (JSON.parse(localStorage.getItem(ME_KEY) ?? '{}') as Me | null) ?? {};
  } catch {
    return {};
  }
}

function saveMe(value: Me): void {
  try {
    localStorage.setItem(ME_KEY, JSON.stringify(value));
  } catch {
    // Storage unavailable; a reload will ask for a name again.
  }
}

let me = loadMe();
let state: StateView | null = null;
let code: string | null = partyCodeFromUrl();
let editing = false;

// The running minigame, and the round it's for.
let running: { n: number; game: RunningGame } | null = null;
/** The tutorial on screen, and the round it's for. */
let teaching: { n: number; run: RunningGame } | null = null;
let lastFinal: { n: number; value: number } | null = null;

const net = connect('player', {
  onMessage(message) {
    switch (message.t) {
      case 'state': {
        applyState(message as unknown as StateView);
        break;
      }
      case 'you': {
        me = { pid: message.pid as string, name: message.name as string };
        saveMe(me);
        break;
      }
      case 'rank': {
        if (running && message.round === running.n) {
          running.game.rank?.(Number(message.place), Number(message.of));
        }
        break;
      }
      default: {
        break;
      }
    }
  },
  onEntered(party) {
    code = party.code;
    rememberCodeInUrl(code);
    $('#lobbyCode').textContent = code;
    net.send({ t: 'hello', pid: me.pid, name: me.name });
  },
  onStatus(connected) {
    $('#conn').hidden = connected;
  },
  onError(reason, text) {
    const wasIn = state !== null;
    code = null;
    state = null;
    stopGame();
    stopTutorial();
    rememberCodeInUrl(null);
    if (reason === 'party_full') {
      showJoin('That game is full.');
    } else if (reason === 'party_unreachable') {
      showJoin(text);
    } else {
      showJoin(
        wasIn
          ? 'That game has ended. Enter a new code to join another.'
          : "There's no game with that code. Check the big screen."
      );
    }
  },
  onFatal(message) {
    $('#conn').textContent = message;
    $('#conn').hidden = false;
  },
});

if (code) net.enter(code);
else showJoin();

// ---------------------------------------------------------------- join

function showJoin(note = ''): void {
  showScreen('s-join');
  $('#codeField').hidden = Boolean(code);
  const name = $<HTMLInputElement>('#name');
  if (!name.value) name.value = me.name ?? suggestedName;
  $('#joinNote').textContent = note;
  $('#joinNote').hidden = !note;
}

$('#joinForm').addEventListener('submit', event => {
  event.preventDefault();
  sound.unlock();
  const name = $<HTMLInputElement>('#name').value.trim();
  if (!name) return;
  editing = false;
  me.name = name;
  saveMe(me);
  if (!code) {
    const typed = $<HTMLInputElement>('#code')
      .value.toUpperCase()
      .replaceAll(/[^A-Z]/g, '');
    if (typed.length !== 4) {
      showJoin('Type the 4-letter code from the big screen.');
      return;
    }
    code = typed;
    net.enter(code);
    return;
  }
  net.send({ t: 'join', name });
});

$('#editMe').addEventListener('click', () => {
  editing = true;
  showJoin();
});

$('#vipStart').addEventListener('click', () => {
  sound.unlock();
  net.send({ t: 'start' });
});
const showControls = phoneControls(net, () => sound.unlock());
// Phones only make sound after a tap, and a touch only counts once the finger lifts (pointerdown
// doesn't). Keep listening: iOS stops the sound again when the phone locks or a call comes in.
for (const type of ['pointerup', 'touchend', 'click', 'keydown']) {
  addEventListener(
    type,
    () => {
      if (!sound.running) sound.unlock();
    },
    { capture: true, passive: true }
  );
}

// ---------------------------------------------------------------- state

function applyState(next: StateView): void {
  const previous = state;
  state = next;
  const you = next.you ? next.players.find(p => p.id === next.you!.id) : undefined;
  if (next.phase !== 'tutorial' || next.round?.n !== teaching?.n) stopTutorial();
  // A match has started: play it. The name being typed is still there the next time.
  if (next.phase !== 'lobby') editing = false;
  if (!you || editing) {
    stopGame();
    stopTutorial();
    showJoin();
    return;
  }
  if (next.round?.n !== running?.n || (next.phase !== 'intro' && next.phase !== 'play')) stopGame();
  const isVip = next.vip === you.id;

  switch (next.phase) {
    case 'lobby': {
      showLobby(isVip);
      break;
    }
    case 'announce':
    case 'tutorial':
    case 'intro':
    case 'play':
    case 'results': {
      showRound(next, you, previous);
      break;
    }
    case 'winner': {
      showWinner(isVip, previous?.phase !== 'winner');
      break;
    }
  }
}

const WAITING = 'A match is on. You will be in the next one.';
const OUT = "You're out! Watch the big screen.";
/** What a player who's out plays for. */
const COMEBACK = 'Come first to get a life back!';

/** A round's announcement, tutorial, intro, play or results, or a watching screen for anyone not in it. */
function showRound(next: StateView, you: PlayerView, previous: StateView | null): void {
  if (!you.inMatch) {
    showWatching(WAITING);
    return;
  }
  switch (next.phase) {
    case 'announce': {
      showIntro(next.round!, previous?.phase !== 'announce');
      break;
    }
    case 'tutorial': {
      showTutorial(next.round!);
      break;
    }
    case 'intro': {
      showIntro(next.round!, previous?.phase !== 'intro');
      break;
    }
    case 'results': {
      if (next.results?.rows.some(row => row.id === you.id))
        showResults(previous?.phase !== 'results');
      else showWatching(OUT);
      break;
    }
    default: {
      showPlay(next.round!);
    }
  }
}

function showLobby(isVip: boolean): void {
  const s = state!;
  showScreen('s-lobby');
  const you = s.players.find(p => p.id === s.you!.id)!;
  $('#lobbyAvatar').replaceChildren(avatar(you, 'big'));
  $('#lobbyName').textContent = you.name;
  $('#lobbyCount').textContent =
    `${s.players.length} ${s.players.length === 1 ? 'player' : 'players'} in`;
  $('#vipBox').hidden = !isVip;
  const picked = s.games.length > 0;
  $<HTMLButtonElement>('#vipStart').disabled = !picked;
  $('#vipText').textContent = picked
    ? 'You joined first, so you can start the match.'
    : 'Pick at least one minigame on the big screen to start.';
}

function showWatching(text: string): void {
  showScreen('s-watch');
  $('#watchText').textContent = text;
  const s = state!;
  const you = s.players.find(p => p.id === s.you!.id);
  $('#watchHearts').replaceChildren(you?.inMatch ? hearts(you.lives, LIVES) : '');
}

// ---------------------------------------------------------------- tutorial, intro and play

function showTutorial(round: RoundView): void {
  showScreen('s-tutorial');
  $('#skipBtn').setAttribute('aria-pressed', String(round.skips.includes(state!.you!.id)));
  if (teaching || round.tutorialAt === null) return;
  const { n, game, tutorialAt: startsAt } = round;
  const run = runTutorial($('#s-tutorial'), { game, startsAt, now });
  teaching = { n, run };
}

$('#skipBtn').addEventListener('click', () => {
  if (state?.phase !== 'tutorial') return;
  const on = !state.round!.skips.includes(state.you!.id);
  buzz(10);
  net.send({ t: 'skip', round: state.round!.n, on });
});

function stopTutorial(): void {
  teaching?.run.destroy();
  teaching = null;
}

let introTimer = 0;

/** The start screen: once to announce a tutorial, and again with a countdown to play. */
function showIntro(round: RoundView, fresh: boolean): void {
  showScreen('s-intro');
  const info = MINIGAMES[round.game];
  $('#introRound').textContent = `Round ${round.n}`;
  $('#introIcon').replaceChildren(icon(round.game));
  $('#introTitle').textContent = info.title;
  $('#introText').textContent = instructionFor(round.game, round.level);
  const you = state!.players.find(p => p.id === state!.you!.id);
  const announcing = state!.phase === 'announce';
  if (announcing) $('#introBar').textContent = 'Tutorial coming up!';
  else if (you && you.lives <= 0) $('#introBar').textContent = `You're out. ${COMEBACK}`;
  else $('#introBar').textContent = `To survive: ${formatThreshold(round.game, round.threshold)}`;
  if (fresh) {
    replay($('#introTitle'), 'slam');
    buzz(20);
    sound.slam();
    setTimeout(() => {
      const [x, y] = centerOf($('#introTitle'));
      shockwave(x, y, '#ffd23f', 320);
      shake('small');
    }, 180);
  }
  clearInterval(introTimer);
  $('#introCount').textContent = '';
  if (announcing) return;
  let lastShown = -1;
  const tickDown = () => {
    const left = Math.ceil((round.startsAt - now()) / 1000);
    if (left !== lastShown && left <= 3 && left > 0) {
      $('#introCount').textContent = String(left);
      replay($('#introCount'), 'pop-in');
      sound.tick();
    }
    lastShown = left;
    if (left <= 0) {
      clearInterval(introTimer);
      // The server says "play" at the same moment, but don't wait for it: start on the clock.
      if (state?.phase === 'intro' && state.round?.n === round.n) showPlay(round);
    }
  };
  introTimer = setInterval(tickDown, 50) as unknown as number;
  tickDown();
}

function showPlay(round: RoundView): void {
  clearInterval(introTimer);
  showScreen('s-play');
  if (running?.n === round.n) return;
  const you = state!.players.find(p => p.id === state!.you!.id)!;
  $('#playTitle').textContent = MINIGAMES[round.game].title;
  $('#playHearts').replaceChildren(
    you.lives > 0 ? hearts(you.lives, LIVES) : el('span', 'ghost-tag', 'Come first!')
  );
  $('#playDone').hidden = true;
  const stage = $('#stage');
  stage.replaceChildren();
  stage.className = `stage game-${round.game}`;

  // A phone that reconnects after locking in its score shouldn't play again.
  let already: number | null = null;
  if (round.mine?.final) already = round.mine.value;
  else if (lastFinal?.n === round.n) already = lastFinal.value;
  if (already !== null) {
    running = { n: round.n, game: { destroy() {} } };
    showDone(round, already);
    return;
  }
  sound.go();
  running = {
    n: round.n,
    game: RUNNERS[round.game]({
      stage,
      game: round.game,
      seed: round.seed,
      level: round.level,
      threshold: round.threshold,
      startsAt: round.startsAt,
      endsAt: round.endsAt,
      now,
      report: reporter(round),
      event: (kind: EventKind, value?: number) =>
        net.send({ t: 'event', round: round.n, kind, value }),
    }),
  };
  runTimeBar(round);
}

let barFrame = 0;
function runTimeBar(round: RoundView): void {
  const fill = $('#timeFill');
  cancelAnimationFrame(barFrame);
  const frame = () => {
    const left = Math.max(0, Math.min(1, (round.endsAt - now()) / (round.endsAt - round.startsAt)));
    fill.style.transform = `scaleX(${left})`;
    fill.classList.toggle('low', left < 0.3);
    if (left > 0 && running?.n === round.n) barFrame = requestAnimationFrame(frame);
  };
  frame();
}

/** Sends scores to the server: progress at most every PROGRESS_EVERY_MS, finals straight away. */
function reporter(
  round: RoundView
): (value: number, final: boolean, live?: number, detail?: Detail) => void {
  let finalSent = false;
  let lastSent = 0;
  let pending: { value: number; live?: number; detail?: Detail } | null = null;
  let timer = 0;
  const flush = () => {
    timer = 0;
    if (!pending || finalSent) return;
    net.send({
      t: 'score',
      round: round.n,
      value: pending.value,
      live: pending.live,
      detail: pending.detail,
      final: false,
    });
    lastSent = Date.now();
    pending = null;
  };
  return (value, final, live, detail) => {
    if (finalSent) return;
    if (final) {
      finalSent = true;
      clearTimeout(timer);
      lastFinal = { n: round.n, value };
      net.send({ t: 'score', round: round.n, value, live, detail, final: true });
      setTimeout(() => showDone(round, value), 900);
      return;
    }
    pending = { value, live, detail };
    if (!timer)
      timer = setTimeout(
        flush,
        Math.max(0, PROGRESS_EVERY_MS - (Date.now() - lastSent))
      ) as unknown as number;
  };
}

function showDone(round: RoundView, value: number): void {
  if (state?.round?.n !== round.n || state.phase !== 'play') return;
  $('#playDoneScore').textContent = formatScore(round.game, value);
  $('#playDone').hidden = false;
  replay($('#playDone'), 'pop-in');
}

function stopGame(): void {
  clearInterval(introTimer);
  cancelAnimationFrame(barFrame);
  running?.game.destroy();
  running = null;
}

// ---------------------------------------------------------------- results and the end

function showResults(fresh: boolean): void {
  const s = state!;
  const results = s.results!;
  const index = results.rows.findIndex(row => row.id === s.you!.id);
  const row = results.rows[index];
  showScreen('s-results');
  const verdict = $('#resVerdict');
  verdict.className = 'res-verdict';
  if (row.revived) {
    verdict.textContent = 'Back in!';
    verdict.classList.add('safe');
  } else if (row.ghost) {
    verdict.textContent = 'Still out';
    verdict.classList.add('out');
  } else if (row.pass) {
    verdict.textContent = 'Safe!';
    verdict.classList.add('safe');
  } else if (row.saved) {
    verdict.textContent = 'Saved!';
    verdict.classList.add('saved');
  } else if (row.eliminated) {
    verdict.textContent = 'Out!';
    verdict.classList.add('out');
  } else {
    verdict.textContent = 'Ouch!';
    verdict.classList.add('ouch');
  }
  $('#resScore').textContent = formatScore(results.game, row.score);
  $('#resBar').textContent = `The bar: ${formatThreshold(results.game, results.threshold)}`;
  $('#resRank').textContent = `${ordinal(placeOf(results, index))} of ${results.rows.length}`;
  $('#resHearts').replaceChildren(hearts(row.lives, LIVES, fresh && row.lostLife));
  $('#resNote').textContent = resultNote(row);
  if (!fresh || (row.ghost && !row.revived)) return;
  replay(verdict, 'slam');
  setTimeout(() => {
    const [x, y] = centerOf(verdict);
    if (row.lostLife) {
      sound.heartbreak();
      if (row.eliminated) sound.boom();
      buzz([80, 60, 160]);
      shake('big');
      flash('#ff4d5e', 0.45);
      burst(x, y, { count: 24, colors: ['#ff4d5e', '#ff3d7f', '#15122b'], spread: 180 });
    } else {
      sound.good();
      if (row.revived) {
        sound.fanfare();
        confetti(120);
      }
      shockwave(x, y, '#2ee6a6', 360);
      burst(x, y, { count: 36, spread: 220 });
    }
  }, 200);
}

function resultNote(row: ResultRowView): string {
  if (row.revived) return 'You came first, so you get a life back!';
  if (row.ghost) return COMEBACK;
  if (row.saved) return 'Everyone missed, but you did best, so you keep your life.';
  return '';
}

function showWinner(vip: boolean, entered: boolean): void {
  const s = state!;
  showScreen('s-winner');
  const winner = s.players.find(p => p.id === s.winner);
  const you = s.you!;
  let title = 'Game over!';
  if (winner) title = winner.id === you.id ? 'You win!' : `${winner.name} wins!`;
  $('#winTitle').textContent = title;
  $('#winAvatar').replaceChildren(winner ? avatar(winner, 'big crowned') : '');
  showControls({ vip, entered, here: s.players.filter(p => p.connected).length });
}
