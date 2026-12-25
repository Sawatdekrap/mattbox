/* Plays a mode's intro on the big screen: three drawn phones, hands that tap them, and a caption. */
import { INTROS } from '../../src/game/slapdash/intros';
import type { ModeId } from '../../src/game/slapdash/messages';
import { LOOKS, modeInfo } from '../../src/game/slapdash/shared';
import { frameAt } from '../gauntlet/tutorial/gestures';
import type { GestureFrame } from '../gauntlet/tutorial/gestures';
import { HAND } from '../gauntlet/tutorial/hand';
import {
  $,
  esc,
  heartsHTML,
  modeIconHTML,
  now,
  reducedMotion,
  replay,
  sound,
  tileHTML,
} from './common';
import {
  INTRO_SCRIPTS,
  litAt,
  momentAt,
  PHONES,
  PLAYERS,
  STAGE,
  tallyAt,
  touchesFor,
} from './introScript';
import type { IntroMoment, PadLit, Role, Tally } from './introScript';

/** Something this late, such as after the tab was in the background, passes without a sound. */
const LATE_MS = 300;
const HAND_SIZE = 1.5;
const CROSS =
  '<svg class="intro-cross" viewBox="0 0 100 100"><path d="M20 20 L80 80 M80 20 L20 80"/></svg>';

/** Who plays each part: people in the room first, so they see their own icons. */
function castFrom(looks: readonly number[]): Record<Role, number | null> {
  const spare = LOOKS.map((_, look) => look).filter(look => !looks.includes(look));
  const [you, b, c] = [...looks.slice(0, PLAYERS.length), ...spare];
  // Never someone who's playing. With all 24 in, there's nobody left, and it's a flash of white.
  return { you, b, c, stranger: spare.find(look => ![you, b, c].includes(look)) ?? null };
}

function gestureSVG(frame: GestureFrame): string {
  const ripples = frame.ripples.map(
    ({ at, spread }) =>
      `<circle class="intro-ripple" cx="${at[0]}" cy="${at[1]}" r="${90 * spread}" opacity="${1 - spread}"/>`
  );
  const touches = frame.touches.map(
    ({ at }) => `<circle class="intro-touch" cx="${at[0]}" cy="${at[1]}" r="24"/>`
  );
  const hands = frame.hands.map(({ at, press, side, opacity }) => {
    const size = HAND_SIZE * (1 - 0.16 * press);
    return `<g class="intro-hand" opacity="${opacity}" transform="translate(${at[0]} ${at[1]}) scale(${side === 'left' ? -size : size} ${size})">${HAND}</g>`;
  });
  return [...ripples, ...touches, ...hands].join('');
}

export interface Intro {
  readonly startsAt: number;
  destroy(): void;
}

/** `looks` are the players', in join order. It starts at `startsAt`, or joins in part way. */
export function playIntro(mode: ModeId, startsAt: number, looks: readonly number[]): Intro {
  const script = INTRO_SCRIPTS[mode];
  const steps = INTROS[mode];
  const cast = castFrom(looks);
  const lookOf = (role: Role | undefined): number | null => (role ? cast[role] : null);

  const phones = $('#introPhones');
  phones.classList.toggle('whole', script.whole);
  phones.innerHTML = '<div class="intro-phone"><i></i><i></i></div>'.repeat(PHONES);
  const pads = [...phones.querySelectorAll<HTMLElement>('i')];
  const hands = $<SVGSVGElement>('#introHands');
  hands.setAttribute('viewBox', `0 0 ${STAGE.width} ${STAGE.height}`);
  $('#introMode').innerHTML = `${modeIconHTML(mode)}${esc(modeInfo(mode).label)}`;
  $('#introDots').innerHTML = '<i></i>'.repeat(steps.length);
  const dots = [...$('#introDots').children];

  const shown = pads.map((): PadLit | null => null);
  let shownTally: Tally | null = null;
  let shownStep: number | null = null;
  let last: IntroMoment = { step: -1, ms: 0 };

  const drawPad = (index: number, lit: PadLit | null): void => {
    if (shown[index] === lit) return;
    shown[index] = lit;
    const pad = pads[index];
    pad.className = lit?.mark ?? '';
    if (!lit) return pad.replaceChildren();
    const icon = lookOf(lit.icon);
    const crossed = lit.mark === 'out' || lit.mark === 'wrong';
    pad.innerHTML =
      (lit.mark === 'wrong' ? '' : tileHTML(icon, lit.tint ? lookOf(lit.tint) : icon)) +
      (crossed ? CROSS : '');
  };

  const drawTally = (tally: Tally): void => {
    if (tally === shownTally) return;
    shownTally = tally;
    $('#introTally').innerHTML =
      'lives' in tally
        ? heartsHTML(tally.lives)
        : PLAYERS.map(role => {
            const value = tally.players[role];
            return (
              `<span class="intro-player ${value === 'Out' ? 'out' : ''}">${tileHTML(cast[role])}` +
              `${role === 'you' ? '<em>You</em>' : ''}<b>${value}</b></span>`
            );
          }).join('');
  };

  /** Plays whatever has come round since the last frame. */
  const hear = (at: IntroMoment): void => {
    const since = at.step === last.step ? last.ms : -1;
    const due = (ms: number): boolean => ms > since && ms <= at.ms && at.ms - ms < LATE_MS;
    const step = script.steps[at.step];
    if (!step) return;
    for (const lit of step.lit) {
      if (lit.note !== undefined && due(lit.from)) sound.note(lit.note);
    }
    for (const tap of step.taps ?? []) {
      if (!due(tap.at)) continue;
      if (tap.sound === 'note') sound.note(tap.pad[0]);
      else if (tap.sound === 'wrong') sound.wrong();
      else sound.slap(tap.pad[0] * 2 + tap.pad[1]);
    }
  };

  const drawHands = ({ step, ms }: IntroMoment): void => {
    const touches = touchesFor(mode, step);
    let at = ms;
    if (reducedMotion) {
      // No travelling: a hand is just there for each tap.
      const near = touches.find(on => ms > on.down - 300 && ms < on.up + 400);
      at = near ? near.down + 1 : -1;
    }
    hands.innerHTML = at < 0 ? '' : gestureSVG(frameAt(touches, at));
  };

  let request = 0;
  const draw = (): void => {
    const at = momentAt(mode, now() - startsAt);
    if (at.step !== shownStep) {
      shownStep = at.step;
      $('#introTitle').textContent = steps[at.step]?.title ?? 'How to play';
      $('#introText').textContent = steps[at.step]?.text ?? modeInfo(mode).blurb;
      dots.forEach((dot, index) => dot.classList.toggle('on', index <= at.step));
      replay($('#introCard'), 'pop');
    }
    const lit = litAt(mode, at);
    pads.forEach((_, index) => {
      const on = lit.find(({ pad }) => pad[0] * 2 + pad[1] === index);
      drawPad(index, on ?? null);
    });
    drawTally(tallyAt(mode, at));
    drawHands(at);
    hear(at);
    last = at;
    request = requestAnimationFrame(draw);
  };
  draw();

  return {
    startsAt,
    destroy() {
      cancelAnimationFrame(request);
      hands.replaceChildren();
    },
  };
}
