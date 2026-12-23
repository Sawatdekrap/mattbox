import { TILE_LANES, tilesPlan } from '../../../src/game/gauntlet/minigames';
import type { TilesPlan } from '../../../src/game/gauntlet/minigames';
import { buzz, el, reflow, replay, sound, svg, svgEl } from '../common';
import { burst, centerOf, floatText, shake } from '../fx';
import { everyFrame } from './context';
import type { GameContext, RunningGame } from './context';

/** The board's size in its drawing's own units: how tall a row is, and how wide a lane. */
export const ROWS_SHOWN = 5;
export const ROW = 100;
export const LANE = 100;

/**
 * Tile Dash: tap the dark tile in the bottom row, and the board drops a row. Tap the wrong lane and
 * you're frozen for a moment. When hard, some rows have two dark tiles, and both must be tapped.
 * Any tap in the right lane counts, wherever it lands, so fast thumbs don't miss on the row edges.
 */
export function runTiles(
  ctx: GameContext,
  plan: TilesPlan = tilesPlan(ctx.seed, ctx.level)
): RunningGame {
  const drawing = svg(
    `<svg viewBox="0 0 ${TILE_LANES * LANE} ${ROWS_SHOWN * ROW}" preserveAspectRatio="none"></svg>`,
    'tl-board'
  );
  const rows = svgEl('g', { class: 'tl-rows' });
  const flash = svgEl('rect', {
    class: 'tl-wrong',
    width: LANE,
    height: ROW,
    y: (ROWS_SHOWN - 1) * ROW,
  });
  const lanes = svgEl('path', {
    class: 'tl-lanes',
    d: Array.from(
      { length: TILE_LANES - 1 },
      (_, index) => `M${(index + 1) * LANE} 0 V${ROWS_SHOWN * ROW}`
    ).join(' '),
  });
  drawing.append(rows, lanes, flash);

  const count = el('b', '', '0');
  const hud = el('div', 'tl-hud', count, el('span', '', 'tiles'));
  const frozen = el('div', 'tl-frozen', 'Frozen!', el('i'));
  frozen.hidden = true;
  const board = el('div', 'tl-wrap', drawing, frozen);
  ctx.stage.append(el('div', 'tl', hud, board));

  let base = 0;
  let tapped = new Set<number>();
  let score = 0;
  let misses = 0;
  let frozenUntil = 0;
  let done = false;

  const render = () => {
    const tiles: SVGRectElement[] = [];
    for (let offset = -1; offset <= ROWS_SHOWN; offset += 1) {
      const row = plan.rows[base + offset] ?? [];
      const y = (ROWS_SHOWN - 1 - offset) * ROW;
      for (const lane of row) {
        const hit = offset === 0 && tapped.has(lane);
        let className = 'tl-tile';
        if (hit) className += ' hit';
        else if (offset === 0) className += ' next';
        tiles.push(
          svgEl('rect', {
            x: lane * LANE + 4,
            y: y + 4,
            width: LANE - 8,
            height: ROW - 8,
            rx: 10,
            class: className,
          })
        );
      }
    }
    rows.replaceChildren(...tiles);
  };
  /** Slides the rows down one: draw them where they were, then let them fall into place. */
  const drop = () => {
    rows.style.transition = 'none';
    rows.style.transform = `translateY(-${ROW}px)`;
    render();
    reflow(drawing);
    rows.style.transition = '';
    rows.style.transform = '';
  };

  const onTap = (event: PointerEvent) => {
    event.preventDefault();
    const time = ctx.now();
    if (done || time < ctx.startsAt) return;
    if (time < frozenUntil) return;
    const box = drawing.getBoundingClientRect();
    const lane = Math.min(
      TILE_LANES - 1,
      Math.max(0, Math.floor(((event.clientX - box.left) / box.width) * TILE_LANES))
    );
    const row = plan.rows[base];
    if (row.includes(lane) && !tapped.has(lane)) {
      tapped.add(lane);
      score += 1;
      count.textContent = String(score);
      replay(count, 'bump');
      sound.blip(score % 12);
      burst(event.clientX, event.clientY, {
        count: 5,
        spread: 45,
        size: 7,
        colors: ['#ffd23f', '#fff8ec'],
      });
      if (score % 10 === 0) {
        ctx.event('streak', score);
        sound.streak(Math.min(6, 2 + score / 10));
        const [x, y] = centerOf(count);
        floatText(x, y + 50, `${score}!`, 'good');
        burst(x, y, { count: 18, spread: 110 });
      }
      if (tapped.size === row.length) {
        base += 1;
        tapped = new Set();
        drop();
      } else {
        render();
      }
      ctx.report(score, false, score, { misses });
      return;
    }
    frozenUntil = time + plan.freezeMs;
    flash.setAttribute('x', String(lane * LANE));
    replay(flash, 'show');
    replay(board, 'shake');
    frozen.hidden = false;
    frozen.style.setProperty('--freeze', `${plan.freezeMs}ms`);
    replay(frozen, 'run');
    misses += 1;
    sound.freeze();
    sound.bad();
    shake('small');
    buzz([40, 30, 40]);
    ctx.event('freeze');
    ctx.report(score, false, score, { misses });
  };

  const stop = everyFrame(() => {
    const time = ctx.now();
    if (!frozen.hidden && time >= frozenUntil) frozen.hidden = true;
    if (!done && time >= ctx.endsAt) {
      done = true;
      board.classList.add('over');
      ctx.report(score, true, score, { misses });
    }
  });

  drawing.addEventListener('pointerdown', onTap);
  render();
  ctx.report(0, false, 0);

  return {
    destroy() {
      stop();
    },
  };
}
