import type { SketchStep } from '../../src/game/sketch/shared';
import { Easel, paintStep } from './pad';

/** A sketch on the big screen while someone's still drawing it on their phone. */
export class LiveSketch {
  private id = '';
  private steps: SketchStep[] = [];

  private readonly easel: Easel;

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.easel = new Easel(canvas);
    this.easel.load([]);
  }

  /** Shows a sketch. Asking for the one that's already up changes nothing. */
  show(id: string): void {
    if (id !== this.id) this.load(id, []);
  }

  load(id: string, steps: readonly SketchStep[]): void {
    this.id = id;
    this.steps = steps.map(step => (step.k === 'line' ? { ...step, p: [...step.p] } : step));
    this.easel.load(this.steps);
  }

  add(id: string, n: number, step: SketchStep): void {
    if (id !== this.id || n !== this.steps.length) return;
    this.steps.push(step.k === 'line' ? { ...step, p: [...step.p] } : step);
    this.easel.add(step, this.steps.length);
  }

  /** Carries on with the last line. */
  more(id: string, n: number, points: readonly number[]): void {
    const line = this.steps.at(-1);
    if (id !== this.id || n !== this.steps.length - 1 || line?.k !== 'line') return;
    const from = line.p.slice(-2);
    line.p.push(...points);
    const g = this.canvas.getContext('2d');
    if (g) paintStep(g, { ...line, p: [...from, ...points] });
  }

  undoTo(id: string, n: number): void {
    if (id !== this.id) return;
    this.steps.length = Math.min(n, this.steps.length);
    this.easel.undoTo(this.steps);
  }
}
