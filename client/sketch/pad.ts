// Sketches: drawing one on a phone, and painting a finished one on any screen.
import type { SketchMessage, SketchStep } from '../../src/game/sketch/shared';
import {
  BRUSHES,
  MAX_FILLS,
  MAX_POINTS,
  MAX_STEPS,
  PAD_HEIGHT as H,
  PAD_WIDTH as W,
  PAPER,
  POINTS_PER_MESSAGE,
} from '../../src/game/sketch/shared';

/** How different a pixel can be from where a fill starts and still be filled. */
const FILL_TOLERANCE = 90;

/** Fills the area around a point, and one pixel into its edge, so no pale fringe is left. */
function flood(g: CanvasRenderingContext2D, x: number, y: number, color: string): void {
  const image = g.getImageData(0, 0, W, H);
  const data = image.data;
  const start = y * W + x;
  const [r, gr, b] = data.subarray(start * 4, start * 4 + 3);
  const to = [1, 3, 5].map(i => parseInt(color.slice(i, i + 2), 16));
  const alike = (p: number): boolean =>
    Math.abs(data[p * 4] - r) + Math.abs(data[p * 4 + 1] - gr) + Math.abs(data[p * 4 + 2] - b) <
    FILL_TOLERANCE;
  const seen = new Uint8Array(W * H);
  const stack = [start];
  const area: number[] = [];
  seen[start] = 1;
  const visit = (p: number): void => {
    if (seen[p]) return;
    seen[p] = 1;
    if (alike(p)) stack.push(p);
    else area.push(p);
  };
  while (stack.length) {
    const p = stack.pop()!;
    area.push(p);
    const column = p % W;
    if (column > 0) visit(p - 1);
    if (column < W - 1) visit(p + 1);
    if (p >= W) visit(p - W);
    if (p < W * (H - 1)) visit(p + W);
  }
  for (const p of area) data.set(to, p * 4);
  g.putImageData(image, 0, 0);
}

/** Paints one step on top of what's there. */
export function paintStep(g: CanvasRenderingContext2D, step: SketchStep): void {
  if (step.k === 'fill') return flood(g, step.x, step.y, step.c);
  const { p } = step;
  const width = BRUSHES[step.w];
  g.strokeStyle = g.fillStyle = step.c;
  g.lineWidth = width;
  g.lineCap = g.lineJoin = 'round';
  g.beginPath();
  if (p.length < 4) {
    g.arc(p[0], p[1], width / 2, 0, Math.PI * 2);
    g.fill();
    return;
  }
  g.moveTo(p[0], p[1]);
  for (let i = 2; i < p.length; i += 2) g.lineTo(p[i], p[i + 1]);
  g.stroke();
}

/** Clears a canvas and paints a sketch on it. */
export function paintSketch(canvas: HTMLCanvasElement, steps: readonly SketchStep[]): void {
  canvas.width = W;
  canvas.height = H;
  const g = canvas.getContext('2d', { willReadFrequently: true });
  if (!g) return;
  g.fillStyle = PAPER;
  g.fillRect(0, 0, W, H);
  for (const step of steps) paintStep(g, step);
}

/** The finished sketches this page has been sent, each painted once and then copied. */
export class Gallery {
  private readonly pieces = new Map<string, SketchStep[]>();
  private readonly whole = new Map<string, SketchStep[]>();
  private readonly painted = new Map<string, HTMLCanvasElement>();

  /** Takes in a piece. Returns the whole sketch once the last piece is in. */
  receive({ id, piece, of, steps }: SketchMessage): SketchStep[] | undefined {
    const all = piece === 0 ? [] : this.pieces.get(id);
    if (!all) return undefined;
    all.push(...steps);
    this.pieces.set(id, all);
    if (piece < of - 1) return undefined;
    this.pieces.delete(id);
    this.whole.set(id, all);
    this.painted.delete(id);
    return all;
  }

  /** Paints a sketch, or blank paper if it hasn't arrived yet. */
  paint(canvas: HTMLCanvasElement, id: string): void {
    const steps = this.whole.get(id);
    if (!steps) return paintSketch(canvas, []);
    let done = this.painted.get(id);
    if (!done) {
      done = document.createElement('canvas');
      paintSketch(done, steps);
      this.painted.set(id, done);
    }
    canvas.width = W;
    canvas.height = H;
    canvas.getContext('2d')?.drawImage(done, 0, 0);
  }

  /** Paints every canvas on the page that has a data-sketch. */
  paintAll(only?: string): void {
    document.querySelectorAll<HTMLCanvasElement>('canvas[data-sketch]').forEach(canvas => {
      const id = canvas.dataset.sketch!;
      if (!only || only === id) this.paint(canvas, id);
    });
  }

  clear(): void {
    this.pieces.clear();
    this.whole.clear();
    this.painted.clear();
  }
}

export type Tool = 'thin' | 'thick' | 'fill';

/** A drawing message without the sketch's id, which the page adds. */
export type PadMessage =
  | { t: 'line'; n: number; c: string; w: number; p: number[] }
  | { t: 'more'; n: number; p: number[] }
  | { t: 'fill'; n: number; c: string; x: number; y: number }
  | { t: 'undo'; n: number };

/** Points are sent this often while drawing, unless a game asks for something else. */
const SEND_EVERY_MS = 100;
/** Points closer together than this are dropped, in pad units. */
const MIN_STEP = 4;

/**
 * The drawing pad on an artist's phone. It paints straight away and sends each step as it happens,
 * so the big screen already has the sketch when time runs out.
 */
export class Pad {
  tool: Tool = 'thin';
  color = '#1b1d0e';
  private steps: SketchStep[] = [];
  private pointer: number | null = null;
  /** How many numbers of the last line have been sent. */
  private sent = 0;
  private timer: ReturnType<typeof setInterval> | null = null;

  constructor(
    private readonly canvas: HTMLCanvasElement,
    private readonly send: (message: PadMessage) => void,
    private readonly sendEveryMs = SEND_EVERY_MS
  ) {
    canvas.addEventListener('pointerdown', e => this.down(e));
    canvas.addEventListener('pointermove', e => this.move(e));
    for (const end of ['pointerup', 'pointercancel'] as const) {
      canvas.addEventListener(end, e => this.up(e));
    }
    this.load([]);
  }

  get isEmpty(): boolean {
    return this.steps.length === 0;
  }

  /** Starts from a sketch: an empty one, or this phone's own after a reload. */
  load(steps: readonly SketchStep[]): void {
    this.lift();
    this.steps = steps.map(step => (step.k === 'line' ? { ...step, p: [...step.p] } : step));
    paintSketch(this.canvas, this.steps);
  }

  undo(): void {
    this.lift();
    if (!this.steps.length) return;
    this.steps.pop();
    this.send({ t: 'undo', n: this.steps.length });
    paintSketch(this.canvas, this.steps);
  }

  /** Finishes the line being drawn, and sends the last of it. */
  lift(): void {
    if (this.pointer === null) return;
    this.flush();
    if (this.timer) clearInterval(this.timer);
    this.timer = null;
    this.pointer = null;
  }

  /** Sends the whole sketch again, after a reconnect that may have lost some of it. */
  resend(): void {
    this.lift();
    this.send({ t: 'undo', n: 0 });
    this.steps.forEach((step, n) => {
      if (step.k === 'fill') this.send({ t: 'fill', n, c: step.c, x: step.x, y: step.y });
      else this.sendLine(step, n, 0);
    });
  }

  private down(e: PointerEvent): void {
    if (this.pointer !== null || this.steps.length >= MAX_STEPS) return;
    e.preventDefault();
    const [x, y] = this.at(e);
    const c = this.color;
    if (this.tool === 'fill') {
      if (this.steps.filter(step => step.k === 'fill').length >= MAX_FILLS) return;
      const n = this.steps.length;
      this.add({ k: 'fill', c, x, y });
      this.send({ t: 'fill', n, c, x, y });
      return;
    }
    if (this.points() >= MAX_POINTS) return;
    this.pointer = e.pointerId;
    try {
      this.canvas.setPointerCapture(e.pointerId);
    } catch {
      /* the finger has already gone; the line ends with the next touch */
    }
    this.sent = 0;
    this.add({ k: 'line', c, w: this.tool === 'thin' ? 0 : 1, p: [x, y] });
    this.flush();
    this.timer = setInterval(() => this.flush(), this.sendEveryMs);
  }

  private move(e: PointerEvent): void {
    const line = this.steps.at(-1);
    if (e.pointerId !== this.pointer || line?.k !== 'line') return;
    const g = this.canvas.getContext('2d');
    const moves = e.getCoalescedEvents?.() ?? [];
    let room = MAX_POINTS - this.points();
    for (const point of moves.length ? moves : [e]) {
      const [x, y] = this.at(point);
      const [fromX, fromY] = line.p.slice(-2);
      if (room <= 0 || Math.hypot(x - fromX, y - fromY) < MIN_STEP) continue;
      line.p.push(x, y);
      room -= 1;
      if (g) paintStep(g, { ...line, p: [fromX, fromY, x, y] });
    }
  }

  private up(e: PointerEvent): void {
    if (e.pointerId === this.pointer) this.lift();
  }

  private add(step: SketchStep): void {
    this.steps.push(step);
    const g = this.canvas.getContext('2d');
    if (g) paintStep(g, step);
  }

  private flush(): void {
    const n = this.steps.length - 1;
    const line = this.steps[n];
    if (line?.k === 'line') this.sent = this.sendLine(line, n, this.sent);
  }

  /** Sends a line's points from an index on, in messages small enough for the hub. */
  private sendLine(line: SketchStep & { k: 'line' }, n: number, from: number): number {
    let at = from;
    while (at < line.p.length) {
      const p = line.p.slice(at, at + POINTS_PER_MESSAGE * 2);
      this.send(at === 0 ? { t: 'line', n, c: line.c, w: line.w, p } : { t: 'more', n, p });
      at += p.length;
    }
    return at;
  }

  private points(): number {
    return this.steps.reduce((sum, s) => sum + (s.k === 'line' ? s.p.length / 2 : 0), 0);
  }

  private at(e: PointerEvent): [x: number, y: number] {
    const box = this.canvas.getBoundingClientRect();
    const on = (value: number, max: number): number =>
      Math.min(max - 1, Math.max(0, Math.round(value * max)));
    return [on((e.clientX - box.left) / box.width, W), on((e.clientY - box.top) / box.height, H)];
  }
}
