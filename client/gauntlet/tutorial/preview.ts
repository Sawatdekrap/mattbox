/**
 * A dev-only page for working on tutorials: /gauntlet/tutorial.html. On a phone it plays one on a
 * loop, full screen. On a desktop it plays it in a phone-sized frame, with controls to pause, slow
 * down, scrub and jump between steps. ?game= picks what plays.
 */
import { MINIGAMES } from '../../../src/game/gauntlet/minigames';
import {
  READ_MS,
  TUTORIAL_IDS,
  tutorialMs,
  tutorialSteps,
} from '../../../src/game/gauntlet/tutorials';
import type { TutorialId } from '../../../src/game/gauntlet/tutorials';
import { el } from '../common';
import type { RunningGame } from '../games/context';
import { runTutorial } from './player';
import './preview.css';

/** How long the end stays on screen before it starts again. */
const LOOP_REST_MS = 800;

const params = new URLSearchParams(location.search);
const game = TUTORIAL_IDS.find(id => id === params.get('game')) ?? TUTORIAL_IDS[0];

/** The preview's own clock, which the controls can stop, slow and move. */
export interface Player {
  at(): number;
  seek(ms: number): void;
  setSpeed(speed: number): void;
}

declare global {
  interface Window {
    tutorial?: Player;
  }
}

function play(): Player {
  document.body.className = 'phone';
  const screen = el('section', 'screen active');
  screen.id = 's-tutorial';
  // Does nothing here, but shows what it leaves room for.
  screen.append(el('button', 'skip-btn', 'Skip'));
  document.body.append(screen);

  const length = tutorialMs(tutorialSteps(game));
  let speed = 1;
  let base = 0;
  let since = performance.now();
  const at = () => base + (performance.now() - since) * speed;
  const move = (ms: number) => {
    base = ms;
    since = performance.now();
  };
  let run: RunningGame | undefined;
  const restart = () => {
    run?.destroy();
    run = runTutorial(screen, { game, startsAt: 0, now: at });
  };
  restart();
  setInterval(() => {
    if (at() < length + LOOP_REST_MS) return;
    move(0);
    restart();
  }, 50);
  return {
    at,
    seek(ms) {
      move(ms);
      restart();
    },
    setSpeed(next) {
      move(at());
      speed = next;
    },
  };
}

const SIZES: Record<string, [number, number]> = {
  'iPhone 15': [393, 760],
  'iPhone SE': [375, 600],
  'Pixel 8 Pro': [448, 860],
};

function controls(): void {
  document.body.className = 'tut-preview';
  const steps = tutorialSteps(game);
  const length = tutorialMs(steps);
  const frame = el('iframe');
  frame.src = location.href;
  const player = () => frame.contentWindow?.tutorial;

  const pick = (label: string, options: [string, string][], value: string) => {
    const select = el('select');
    for (const [id, text] of options) select.append(new Option(text, id, false, id === value));
    return { select, row: el('label', '', label, select) };
  };
  const reload = (name: string, value: string) => {
    params.set(name, value);
    location.search = params.toString();
  };
  const games = pick(
    'Game',
    TUTORIAL_IDS.map((id: TutorialId) => [id, MINIGAMES[id].title]),
    game
  );
  games.select.addEventListener('change', () => reload('game', games.select.value));
  const sizes = pick(
    'Phone',
    Object.keys(SIZES).map(name => [name, name]),
    'iPhone 15'
  );
  const resize = () => {
    const [width, height] = SIZES[sizes.select.value];
    frame.style.width = `${width}px`;
    frame.style.height = `${height}px`;
  };
  sizes.select.addEventListener('change', resize);
  resize();

  let speed = 1;
  let paused = false;
  const pause = el('button', 'btn', 'Pause');
  const apply = () => {
    pause.textContent = paused ? 'Play' : 'Pause';
    player()?.setSpeed(paused ? 0 : speed);
  };
  pause.addEventListener('click', () => {
    paused = !paused;
    apply();
  });
  frame.addEventListener('load', apply);
  const speeds = pick(
    'Speed',
    [
      ['1', 'Normal'],
      ['0.5', 'Half'],
      ['0.25', 'Quarter'],
    ],
    '1'
  );
  speeds.select.addEventListener('change', () => {
    speed = Number(speeds.select.value);
    apply();
  });

  const scrub = el('input');
  scrub.type = 'range';
  scrub.max = String(length);
  scrub.addEventListener('input', () => player()?.seek(Number(scrub.value)));
  const clock = el('output');
  let from = 0;
  const jumps = steps.map(step => {
    const startsAt = from;
    from += READ_MS + step.ms;
    const button = el(
      'button',
      'step',
      el('b', '', step.title),
      el('span', '', step.text),
      el('small', '', `${step.id}, ${step.ms / 1000}s`)
    );
    button.addEventListener('click', () => player()?.seek(startsAt));
    return { button, startsAt, endsAt: from };
  });
  setInterval(() => {
    const at = Math.min(length, player()?.at() ?? 0);
    scrub.value = String(at);
    clock.textContent = `${(at / 1000).toFixed(1)}s of ${(length / 1000).toFixed(1)}s`;
    for (const { button, startsAt, endsAt } of jumps)
      button.classList.toggle('on', at >= startsAt && at < endsAt);
  }, 50);

  document.body.append(
    frame,
    el(
      'main',
      '',
      el('h1', '', 'Tutorial preview'),
      el('div', 'row', games.row, sizes.row, speeds.row),
      el('div', 'row', pause, clock),
      scrub,
      ...jumps.map(jump => jump.button)
    )
  );
}

if (window.parent !== window || innerWidth < 700) window.tutorial = play();
else controls();
