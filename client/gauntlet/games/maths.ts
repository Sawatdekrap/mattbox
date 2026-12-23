import './maths.css';
import {
  MATHS_COMBO,
  MATHS_LOCK_MS,
  mathsCorrect,
  mathsPlan,
} from '../../../src/game/gauntlet/maths';
import type { MathsPlan, MathsProblem } from '../../../src/game/gauntlet/maths';
import { buzz, el, replay, sound } from '../common';
import { bigText, burst, centerOf, flash, floatText, shake, shockwave } from '../fx';
import type { GameContext, RunningGame } from './context';
import { keypad } from './keypad';

/** About how wide a digit and a sign are in the display font, in ems, to fit a sum on one line. */
const DIGIT_EM = 0.66;
const SIGN_EM = 0.7;
/** The gaps between the parts of a sum and the answer box's padding, in ems. */
const SPACING_EM = 0.95;
/** How long a solved sum takes to fly off before it's removed. */
const OUT_MS = 450;

interface Shown {
  problem: MathsProblem;
  sum: HTMLElement;
  /** The box where the typed answer replaces the "?". */
  answer: HTMLElement;
}

/**
 * Quick Maths: primary-school sums, one after another, typed on the keypad. The tick submits. A
 * right answer scores and slides in the next sum. A wrong one keeps the same sum and locks the
 * keypad for a moment, which is all it costs. Every 5 right in a row is a combo. Most right wins.
 */
export function runMaths(
  ctx: GameContext,
  plan: MathsPlan = mathsPlan(ctx.seed, ctx.level)
): RunningGame {
  // The answer box is as wide as the round's longest answer, so its size gives nothing away.
  const digits = Math.max(...plan.problems.map(problem => String(problem.answer).length));

  const count = el('b', '', '0');
  const pips = el('div', 'qm-pips', ...Array.from({ length: MATHS_COMBO }, () => el('i')));
  const hud = el('div', 'qm-hud', el('div', 'qm-score', count, el('span', '', 'correct')), pips);
  const lock = el('div', 'qm-lock', el('i'));
  lock.style.setProperty('--lock', `${MATHS_LOCK_MS}ms`);
  const ready = el('div', 'qm-sum qm-ready', 'Ready…');
  const card = el('div', 'qm-card', ready, lock);
  const verdict = el('div', 'qm-final');
  verdict.hidden = true;
  const padSlot = el('div', 'qm-pad');
  const wrap = el('div', 'qm', hud, card, padSlot, verdict);
  ctx.stage.append(wrap);
  // Locked until the start. show and submit are hoisted from further down.
  const pad = keypad({ maxDigits: 3, onChange: show, onEnter: submit });
  pad.setEnabled(false);
  padSlot.append(pad.element);

  let index = 0;
  let shown: Shown | undefined;
  let score = 0;
  let wrong = 0;
  let streak = 0;
  let locked = false;
  let done = false;
  let lockTimer = 0;

  /** Plays one of the card's animations, cancelling the other so they don't fight. */
  const hit = (className: 'shake' | 'qm-pulse') => {
    card.classList.remove('shake', 'qm-pulse');
    replay(card, className);
  };

  const sumFor = (problem: MathsProblem): Shown => {
    const answer = el('span', 'qm-ans', '?');
    const sum = el(
      'div',
      'qm-sum qm-in',
      el('span', '', String(problem.a)),
      el('span', 'qm-op', problem.op),
      el('span', '', String(problem.b)),
      el('span', 'qm-op', '='),
      answer
    );
    const width = String(problem.a).length + String(problem.b).length + digits;
    sum.style.setProperty('--ems', (width * DIGIT_EM + 2 * SIGN_EM + SPACING_EM).toFixed(2));
    sum.style.setProperty('--digits', String(digits));
    return { problem, sum, answer };
  };

  /** Flies the last sum off to the left and slides the next one in from the right. */
  const next = () => {
    const old = shown?.sum ?? ready;
    old.classList.remove('qm-in', 'qm-ready');
    old.classList.add('qm-out');
    setTimeout(() => old.remove(), OUT_MS);
    shown = sumFor(plan.problems[index % plan.problems.length]);
    card.insertBefore(shown.sum, lock);
  };

  /** Lights a pip for each right answer towards the next combo. */
  const fillPips = () => {
    const lit = streak === 0 ? 0 : ((streak - 1) % MATHS_COMBO) + 1;
    for (const [at, pip] of [...pips.children].entries()) {
      const on = at < lit;
      if (on && !pip.classList.contains('on')) replay(pip, 'pop-in');
      pip.classList.toggle('on', on);
    }
    pips.classList.toggle('qm-full', lit === MATHS_COMBO);
  };

  const combo = () => {
    ctx.event('combo', streak);
    bigText(`×${streak}`, 'good');
    const [x, y] = centerOf(card);
    floatText(x, y - 40, `${streak} in a row!`, 'good');
    shockwave(x, y, '#ffd23f', 460);
    burst(x, y, { count: 36, spread: 260, size: 14 });
    flash('#ffd23f', 0.25);
    shake('small');
    sound.streak(Math.min(6, 2 + streak / MATHS_COMBO));
    buzz([20, 40, 20, 40, 60]);
    replay(pips, 'qm-full');
  };

  const right = (current: Shown) => {
    score += 1;
    streak += 1;
    current.answer.classList.add('qm-yes');
    replay(current.answer, 'slam');
    count.textContent = String(score);
    replay(count, 'bump');
    hit('qm-pulse');
    const [x, y] = centerOf(current.answer);
    burst(x, y, { count: 14, spread: 130, size: 10, colors: ['#2ee6a6', '#ffd23f', '#fff8ec'] });
    floatText(x, y - 30, '+1', 'good');
    // A brighter ding the longer the streak.
    sound.good();
    sound.plink(Math.min(streak, 12) * 2);
    buzz(15);
    index += 1;
    next();
    pad.clear();
    fillPips();
    if (score === ctx.threshold) {
      count.classList.add('qm-safe');
      const [hx, hy] = centerOf(count);
      floatText(hx, hy + 30, 'Safe!', 'cool');
    }
    if (streak % MATHS_COMBO === 0) combo();
  };

  const unlock = () => {
    locked = false;
    card.classList.remove('qm-bad');
    lock.classList.remove('qm-run');
    if (done || !shown) return;
    shown.answer.textContent = '?';
    shown.answer.classList.remove('qm-no', 'qm-typed');
    pad.setEnabled(true);
  };

  const miss = (current: Shown, typed: string) => {
    wrong += 1;
    streak = 0;
    fillPips();
    pad.clear();
    // Leave the wrong answer up, struck out, while the keypad is locked.
    locked = true;
    pad.setEnabled(false);
    current.answer.textContent = typed;
    current.answer.classList.add('qm-no');
    replay(current.answer, 'jolt');
    hit('shake');
    card.classList.add('qm-bad');
    replay(lock, 'qm-run');
    const [x, y] = centerOf(current.answer);
    floatText(x, y - 30, 'Nope!', 'bad');
    flash('#ff4d5e', 0.18);
    shake('small');
    sound.bad();
    buzz([40, 30, 40]);
    clearTimeout(lockTimer);
    lockTimer = setTimeout(unlock, MATHS_LOCK_MS) as unknown as number;
  };

  const finish = () => {
    if (done) return;
    done = true;
    clearTimeout(lockTimer);
    pad.setEnabled(false);
    wrap.classList.add('qm-over');
    ctx.report(score, true, score, { wrong });
    const good = score >= ctx.threshold;
    const box = el(
      'div',
      `qm-final-box ${good ? 'qm-win' : 'qm-lose'}`,
      el('span', '', 'Time!'),
      el('b', '', String(score)),
      el('span', '', 'correct'),
      el('small', '', wrong ? `${wrong} wrong` : 'No mistakes!')
    );
    verdict.replaceChildren(box);
    verdict.hidden = false;
    replay(box, 'slam');
    const [x, y] = centerOf(box);
    if (good) {
      sound.good();
      shockwave(x, y, '#2ee6a6', 360);
      burst(x, y, { count: 30, spread: 200 });
    } else {
      sound.bad();
      shake('small');
    }
  };

  function show(value: string) {
    if (!shown || locked) return;
    shown.answer.textContent = value || '?';
    shown.answer.classList.toggle('qm-typed', value !== '');
    if (value) replay(shown.answer, 'bump');
  }

  function submit(typed: string) {
    const time = ctx.now();
    if (done || !shown || locked || time < ctx.startsAt) return;
    if (time >= ctx.endsAt) {
      finish();
      return;
    }
    if (mathsCorrect(shown.problem, typed)) right(shown);
    else miss(shown, typed);
    ctx.report(score, false, score, { wrong });
  }

  // The first sum only shows at the start, so nobody gets a head start on it.
  const start = () => {
    if (done) return;
    next();
    pad.setEnabled(true);
  };
  const startTimer = setTimeout(start, Math.max(0, ctx.startsAt - ctx.now()));
  const endTimer = setTimeout(finish, Math.max(0, ctx.endsAt - ctx.now()));
  ctx.report(0, false, 0, { wrong: 0 });

  return {
    destroy() {
      clearTimeout(startTimer);
      clearTimeout(endTimer);
      clearTimeout(lockTimer);
    },
  };
}
