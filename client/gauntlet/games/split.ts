import { clipLeft, splitPlan, splitScore, splitShare } from '../../../src/game/gauntlet/minigames';
import type { Point, SplitPlan } from '../../../src/game/gauntlet/minigames';
import { el, replay, sound, svg, svgEl } from '../common';
import { burst, centerOf, shake } from '../fx';
import { capture, svgPoint } from './context';
import type { GameContext, RunningGame } from './context';

type Holes = readonly (readonly Point[])[];

/** A polygon as an SVG path, with any holes cut out of it (by .sp-shape's fill-rule). */
export function toPath(points: readonly Point[], holes: Holes = []): string {
  if (points.length < 3) return '';
  const corners = points.map(([x, y]) => `${x.toFixed(2)} ${y.toFixed(2)}`);
  return [`M${corners.join(' L')} Z`, ...holes.map(hole => toPath(hole))].join(' ');
}
/** The smaller piece the line through a and b cuts off the shape, as an SVG path. */
export function cutPath(shape: readonly Point[], a: Point, b: Point, holes: Holes = []): string {
  const { left } = splitShare(shape, a, b, holes);
  // clipLeft keeps what's left of the line from its first point to its second.
  const [from, to] = left ? [a, b] : [b, a];
  return toPath(
    clipLeft(shape, from, to),
    holes.map(hole => clipLeft(hole, from, to))
  );
}

/** Where the line through a and b crosses a 100 × 100 box and well past it, for drawing. */
export function longLine(a: Point, b: Point): { x1: number; y1: number; x2: number; y2: number } {
  const [dx, dy] = [b[0] - a[0], b[1] - a[1]];
  const length = Math.hypot(dx, dy) || 1;
  const [ux, uy] = [(dx / length) * 300, (dy / length) * 300];
  return { x1: a[0] - ux, y1: a[1] - uy, x2: a[0] + ux, y2: a[1] + uy };
}

/** Where the dots start: both above the shape, so the line misses it. */
export const DOTS_START: readonly [Point, Point] = [
  [10, 4],
  [90, 4],
];

/**
 * Slice: drag the two dots so the line through them cuts off the share of the shape shown. The cut
 * piece is shaded but its size isn't shown, until you lock it in or time's up.
 */
export function runSplit(
  ctx: GameContext,
  plan: SplitPlan = splitPlan(ctx.seed, ctx.level)
): RunningGame {
  const drawing = svg('<svg viewBox="-4 -4 108 108"></svg>', 'sp-board');
  const shape = svgEl('path', { d: toPath(plan.shape, plan.holes), class: 'sp-shape' });
  const piece = svgEl('path', { class: 'sp-piece' });
  const line = svgEl('line', { class: 'sp-line' });
  const handles = [
    svgEl('circle', { r: 5, class: 'sp-handle' }),
    svgEl('circle', { r: 5, class: 'sp-handle' }),
  ];
  drawing.append(shape, piece, line, ...handles);

  const target = el('div', 'sp-target', 'Cut off ', el('b', '', `${plan.target}%`));
  const lock = el('button', 'btn big sp-lock', 'Lock it in');
  lock.type = 'button';
  const verdict = el('div', 'sp-verdict');
  ctx.stage.append(el('div', 'sp', target, drawing, verdict, lock));

  const dots: Point[] = [...DOTS_START];
  const dragging = new Map<number, number>();
  let done = false;

  const draw = () => {
    const [a, b] = dots;
    for (const [name, value] of Object.entries(longLine(a, b)))
      line.setAttribute(name, String(value));
    for (const [index, handle] of handles.entries()) {
      handle.setAttribute('cx', String(dots[index][0]));
      handle.setAttribute('cy', String(dots[index][1]));
    }
    piece.setAttribute('d', cutPath(plan.shape, a, b, plan.holes));
  };

  const score = () => splitScore(plan, dots[0], dots[1]);

  const finish = () => {
    if (done) return;
    done = true;
    lock.hidden = true;
    const off = score();
    const rounded = (point: Point): Point => [
      Math.round(point[0] * 10) / 10,
      Math.round(point[1] * 10) / 10,
    ];
    ctx.report(off, true, undefined, { a: rounded(dots[0]), b: rounded(dots[1]) });
    const share = splitShare(plan.shape, dots[0], dots[1], plan.holes).share;
    verdict.textContent = `You cut ${share.toFixed(1)}%: ${off.toFixed(1)}% off`;
    replay(verdict, 'slam');
    sound.snip();
    drawing.classList.add(off <= ctx.threshold ? 'good' : 'off');
    const [x, y] = centerOf(drawing);
    if (off <= ctx.threshold) {
      sound.good();
      burst(x, y, { count: 30, spread: 200 });
    } else {
      sound.bad();
      shake('small');
    }
  };

  const move = (index: number, [x, y]: [number, number]) => {
    dots[index] = [Math.min(103, Math.max(-3, x)), Math.min(103, Math.max(-3, y))];
    draw();
    ctx.report(score(), false);
  };

  const onDown = (event: PointerEvent) => {
    if (done) return;
    event.preventDefault();
    const point = svgPoint(drawing, event);
    // Grab the nearer dot that no other finger is holding, and jump it to the finger.
    const held = new Set(dragging.values());
    const free = [0, 1].filter(index => !held.has(index));
    if (free.length === 0) return;
    const reach = (index: number) =>
      Math.hypot(dots[index][0] - point[0], dots[index][1] - point[1]);
    let nearest = free[0];
    for (const index of free) if (reach(index) < reach(nearest)) nearest = index;
    dragging.set(event.pointerId, nearest);
    capture(drawing, event);
    move(nearest, point);
    sound.blip(nearest * 4);
  };

  const onMove = (event: PointerEvent) => {
    const index = dragging.get(event.pointerId);
    if (index === undefined || done) return;
    move(index, svgPoint(drawing, event));
  };

  const onUp = (event: PointerEvent) => {
    dragging.delete(event.pointerId);
  };

  drawing.addEventListener('pointerdown', onDown);
  drawing.addEventListener('pointermove', onMove);
  drawing.addEventListener('pointerup', onUp);
  drawing.addEventListener('pointercancel', onUp);
  lock.addEventListener('click', finish);
  draw();
  ctx.report(score(), false);
  const timer = setTimeout(finish, Math.max(0, ctx.endsAt - ctx.now()));

  return {
    destroy() {
      clearTimeout(timer);
    },
  };
}
