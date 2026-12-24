import { sameSlot } from './board';
import type { Slot } from './board';
import type { Cell } from './messages';
import { shuffled } from './mode';
import type { Mode, Table } from './mode';

/** How long a tapped icon stays away, at the start of the match and at the end. */
const GAP_START_MS = 550;
const GAP_END_MS = 200;
/** The icons come out one after another at the start. */
const DEAL_MS = 120;

interface Waiting {
  id: string;
  /** When it can come back. */
  due: number;
  /** Where it was tapped. It comes back somewhere else. */
  from: Slot | null;
}

/**
 * Rush: everyone's icon is on the table, on half of the pads or fewer, and the rest are dark. Tap an
 * icon and its owner scores, its pad goes dark, and it joins the queue to pop up on another dark
 * pad. The wait shrinks as the clock runs down.
 */
export class Rush implements Mode {
  private queue: Waiting[] = [];
  private readonly startedAt: number;
  private readonly endsAt: number;

  constructor(
    private readonly table: Table,
    private readonly lengthMs: number
  ) {
    this.startedAt = table.now();
    this.endsAt = this.startedAt + lengthMs;
  }

  view() {
    return { stage: 'go' as const, endsAt: this.endsAt };
  }

  start(): void {
    const { table } = this;
    table.board.reset();
    this.queue = shuffled(table.contenders(), max => table.random(max)).map((player, index) => ({
      id: player.id,
      due: this.startedAt + index * DEAL_MS,
      from: null,
    }));
    table.schedule('end', this.lengthMs, () => this.end());
    table.update();
    this.deal();
  }

  tap(slot: Slot, cell: Cell | null): void {
    if (cell?.kind !== 'icon') return;
    const owner = this.table.contenders().find(player => player.look === cell.look);
    this.table.board.light(slot, null);
    if (owner) {
      owner.score += 1;
      this.table.scored(owner);
      const progress = Math.min(1, (this.table.now() - this.startedAt) / this.lengthMs);
      const gap = GAP_START_MS + (GAP_END_MS - GAP_START_MS) * progress;
      this.queue.push({ id: owner.id, due: this.table.now() + gap, from: slot });
    }
    this.deal();
  }

  phonesChanged(lost: Cell[]): void {
    // Icons on a phone that left go straight to the front, as their owners can't tap them.
    for (const cell of lost) {
      const owner = this.table.contenders().find(player => player.look === cell.look);
      if (owner) this.queue.unshift({ id: owner.id, due: this.table.now(), from: null });
    }
    this.deal();
  }

  left(playerId: string): void {
    this.queue = this.queue.filter(waiting => waiting.id !== playerId);
    const looks = new Set(this.table.contenders().map(player => player.look));
    for (const slot of this.table.board.slots()) {
      const look = this.table.board.at(slot)?.look;
      if (typeof look === 'number' && !looks.has(look)) this.table.board.light(slot, null);
    }
    this.deal();
  }

  /** Puts every icon that's due on a dark pad, in the order they were tapped. */
  private deal(): void {
    const { board } = this.table;
    while (this.queue.length > 0 && this.queue[0].due <= this.table.now()) {
      const slot = this.pick(this.queue[0].from);
      // Every pad is lit, which takes phones leaving. The next tap frees one and deals again.
      if (!slot) break;
      const { id } = this.queue.shift()!;
      const player = this.table.contenders().find(other => other.id === id);
      if (player) board.light(slot, { kind: 'icon', look: player.look });
    }
    board.flush();
    const next = this.queue[0];
    if (next && next.due > this.table.now()) {
      this.table.schedule('deal', next.due - this.table.now(), () => this.deal());
    }
  }

  /** A random dark pad: on another phone from the last one if there is one, or its other half. */
  private pick(from: Slot | null): Slot | undefined {
    const free = this.table.board.free();
    const elsewhere = free.filter(slot => slot.phone !== from?.phone);
    const moved = free.filter(slot => !sameSlot(slot, from));
    const choice = [elsewhere, moved, free].find(slots => slots.length > 0);
    return choice?.[this.table.random(choice.length)];
  }

  private end(): void {
    const players = this.table.contenders();
    const scores = [...new Set(players.map(player => player.score))].sort((a, b) => b - a);
    const ranking = scores.map(score =>
      players.filter(player => player.score === score).map(player => player.id)
    );
    this.table.finish(ranking, scores[0] > 0 ? ranking[0] : []);
  }
}
