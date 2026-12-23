/** Ways to point at things in a running minigame. Hands go to the middle of what they're given. */
import type { Anchor, Box } from './script';

/** Every element that matches and isn't hidden, as one box with some room around it. */
export function onElement(selector: string, pad = 10): Anchor {
  return stage => {
    const boxes = [...stage.querySelectorAll(selector)]
      .filter(node => node.getClientRects().length > 0)
      .map(node => node.getBoundingClientRect());
    if (boxes.length === 0) return null;
    const x = Math.min(...boxes.map(box => box.left)) - pad;
    const y = Math.min(...boxes.map(box => box.top)) - pad;
    return {
      x,
      y,
      width: Math.max(...boxes.map(box => box.right)) + pad - x,
      height: Math.max(...boxes.map(box => box.bottom)) + pad - y,
    };
  };
}

/** One box around several places, leaving out any that aren't on screen. */
export function around(...places: readonly Anchor[]): Anchor {
  return stage => {
    const boxes = places.flatMap(place => place(stage) ?? []);
    if (boxes.length === 0) return null;
    const x = Math.min(...boxes.map(box => box.x));
    const y = Math.min(...boxes.map(box => box.y));
    return {
      x,
      y,
      width: Math.max(...boxes.map(box => box.x + box.width)) - x,
      height: Math.max(...boxes.map(box => box.y + box.height)) - y,
    };
  };
}

/** A circle in an SVG's own units, such as a hole in the garden. */
export function inDrawing(selector: string, x: number, y: number, radius = 1): Anchor {
  return stage => {
    const matrix = stage.querySelector<SVGSVGElement>(selector)?.getScreenCTM();
    if (!matrix) return null;
    const middle = new DOMPoint(x, y).matrixTransform(matrix);
    const size = radius * Math.hypot(matrix.a, matrix.b);
    return { x: middle.x - size, y: middle.y - size, width: size * 2, height: size * 2 };
  };
}

/** A rectangle in an SVG's own units, which still fits if the drawing is stretched out of shape. */
export function boxInDrawing(
  selector: string,
  x: number,
  y: number,
  width: number,
  height: number
): Anchor {
  return stage => {
    const matrix = stage.querySelector<SVGSVGElement>(selector)?.getScreenCTM();
    if (!matrix) return null;
    const start = new DOMPoint(x, y).matrixTransform(matrix);
    const end = new DOMPoint(x + width, y + height).matrixTransform(matrix);
    return { x: start.x, y: start.y, width: end.x - start.x, height: end.y - start.y };
  };
}

/** Points in an SVG's own units, for a hand to draw along. */
export const pathInDrawing = (
  selector: string,
  points: readonly (readonly [number, number])[]
): Anchor[] => points.map(([x, y]) => inDrawing(selector, x, y));

/** A part of the play area, as shares of its width and height from 0 to 1. */
export function inStage(x: number, y: number, width = 0, height = 0): Anchor {
  return stage => {
    const area = stage.getBoundingClientRect();
    const box: Box = {
      x: area.x + area.width * x,
      y: area.y + area.height * y,
      width: area.width * width,
      height: area.height * height,
    };
    return box;
  };
}

/**
 * The left or right half of the play area, for minigames that only care which side you tap. It goes
 * from `top`, a share of the height, to the bottom, so the card can have the room above it.
 */
export const half = (side: 'left' | 'right', top = 0.02): Anchor =>
  inStage(side === 'left' ? 0.02 : 0.51, top, 0.47, 0.98 - top);
