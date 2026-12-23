import { countdownPlan, countdownReading, MINIGAMES } from '../../../src/game/gauntlet/minigames';
import type { CountdownPlan } from '../../../src/game/gauntlet/minigames';
import { buzz, el, replay, sound } from '../common';
import { burst, centerOf, shake, shockwave } from '../fx';
import { everyFrame } from './context';
import type { GameContext, RunningGame } from './context';

/**
 * Zero In: a timer counts down from 5 and fades out after 2 seconds. Tap when you think it reads
 * zero. When hard, the timer jumps, and a pop says by how much even after the digits have gone.
 */
export function runCountdown(
  ctx: GameContext,
  plan: CountdownPlan = countdownPlan(ctx.seed, ctx.level)
): RunningGame {
  const digits = el('div', 'cd-digits', plan.from.toFixed(2));
  const pops = el('div', 'cd-pops');
  const verdict = el('div', 'cd-verdict');
  const hint = el('div', 'cd-hint', 'Tap anywhere at zero');
  const face = el('div', 'cd-face', digits, pops);
  ctx.stage.append(el('div', 'cd', face, verdict, hint));

  let shown = 0;
  let done = false;
  const elapsed = () => ctx.now() - ctx.startsAt;

  /** `offset` is seconds from zero to the tap: negative is early. Null when there was no tap. */
  const finish = (offset: number | null) => {
    done = true;
    hint.hidden = true;
    if (offset === null) {
      ctx.report(MINIGAMES.countdown.worst, true);
      digits.style.opacity = '1';
      digits.textContent = 'Too late!';
      face.classList.add('missed');
      sound.bad();
      return;
    }
    const error = Math.abs(offset);
    ctx.report(Math.round(error * 100) / 100, true, undefined, {
      offset: Math.round(offset * 100) / 100,
    });
    const good = error <= ctx.threshold;
    face.classList.add(good ? 'good' : 'off');
    let side = '';
    if (offset < 0) side = ' early';
    else if (offset > 0) side = ' late';
    verdict.textContent = `${error.toFixed(2)}s${side}`;
    replay(verdict, 'slam');
    const [x, y] = centerOf(face);
    shockwave(x, y, good ? '#2ee6a6' : '#ff4d5e', 360);
    if (good) {
      sound.good();
      burst(x, y, { count: 30, spread: 220 });
    } else {
      sound.bad();
      shake('small');
    }
  };

  const stop = everyFrame(() => {
    if (done) return;
    const time = elapsed();
    if (time < 0) return;
    digits.textContent = Math.max(0, countdownReading(plan, time)).toFixed(2);
    const fade = Math.min(1, Math.max(0, (time - plan.fadeAfterMs) / 300));
    digits.style.opacity = String(1 - fade);
    while (shown < plan.jumps.length && time >= plan.jumps[shown].atMs) {
      const { delta } = plan.jumps[shown];
      shown += 1;
      const pop = el(
        'div',
        `cd-pop ${delta > 0 ? 'up' : 'down'}`,
        `${delta > 0 ? '+' : '−'}${Math.abs(delta)}s`
      );
      pops.append(pop);
      setTimeout(() => pop.remove(), 1100);
      replay(face, 'jolt');
      sound.tone(delta > 0 ? 880 : 330, 0.15, { slide: delta > 0 ? 1.5 : 0.6 });
    }
    if (ctx.now() >= ctx.endsAt) finish(null);
  });

  const onTap = (event: PointerEvent) => {
    event.preventDefault();
    const time = elapsed();
    if (done || time < 0) return;
    // Show what it really read when tapped: under zero is early, over is late.
    const reading = countdownReading(plan, time);
    digits.style.opacity = '1';
    digits.textContent = reading.toFixed(2);
    replay(face, 'tapped');
    sound.click();
    buzz(30);
    finish((time - plan.zeroMs) / 1000);
  };
  ctx.stage.addEventListener('pointerdown', onTap);

  return {
    destroy() {
      stop();
      ctx.stage.removeEventListener('pointerdown', onTap);
    },
  };
}
