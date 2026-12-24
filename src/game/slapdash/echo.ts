import { sameSlot } from './board';
import type { Slot } from './board';
import type { Stage } from './messages';
import type { Contender, Mode, Table } from './mode';

const FIRST_LENGTH = 3;
/** Big rooms start on longer runs, so the early rounds don't drag: one more hop per this many. */
const PLAYERS_PER_EXTRA_HOP = 6;
const MAX_FIRST_LENGTH = 6;

const INTRO_MS = 1300;
/** Dark, before the first hop. */
const BREATH_MS = 600;
const HOP_START_MS = 560;
const HOP_STEP_MS = 35;
const HOP_MIN_MS = 260;
const HOP_GAP_MS = 180;
/** Too slow with a tap counts as a miss. */
const TAP_LIMIT_MS = 5000;
const PASS_MS = 1000;
const MISS_MS = 2000;

/**
 * Echo: each phone is one pad. Players take turns: your icon hops from phone to phone, then you tap
 * the phones in the same order. Miss and you're out. Everyone gets a go at each length, then runs
 * get a hop longer and a little faster. The last one left wins, and if everyone left misses in the
 * same round, they share it.
 */
export class Echo implements Mode {
  private stage: Stage = 'intro';
  private round = 0;
  private length = 0;
  /** Still in at the start of this round, and who has had their go. */
  private alive: string[] = [];
  private toPlay: string[] = [];
  private missed: string[] = [];
  /** Earlier rounds' misses, first round first. */
  private readonly out: string[][] = [];
  private turn: string | null = null;
  private pads: Slot[] = [];
  private run: Slot[] = [];
  private done = 0;

  constructor(private readonly table: Table) {}

  view() {
    const { stage, round, turn, length, done } = this;
    return { stage, round, turn, length, done };
  }

  start(): void {
    this.alive = this.table.contenders().map(player => player.id);
    const extra = Math.floor((this.alive.length - 1) / PLAYERS_PER_EXTRA_HOP);
    this.length = Math.min(MAX_FIRST_LENGTH, FIRST_LENGTH + extra) - 1;
    this.nextRound();
  }

  private nextRound(): void {
    this.round += 1;
    this.length += 1;
    this.missed = [];
    this.toPlay = [...this.alive];
    this.nextTurn();
  }

  private nextTurn(): void {
    const next = this.toPlay.shift();
    if (next) {
      this.turn = next;
      this.beginTurn();
      return;
    }
    const through = this.alive.filter(id => !this.missed.includes(id));
    const solo = this.table.contenders().length === 1;
    if (through.length > 1 || (solo && through.length === 1)) {
      if (this.missed.length > 0) this.out.push(this.missed);
      this.alive = through;
      this.nextRound();
      return;
    }
    // One left wins. If everyone left missed this round, they share the win.
    const ranking = through.length > 0 ? [through, this.missed] : [this.missed];
    this.table.finish([...ranking, ...[...this.out].reverse()], ranking[0]);
  }

  private get player(): Contender | undefined {
    return this.table.contenders().find(player => player.id === this.turn);
  }

  /** Shows whose go it is on every phone, then a fresh run. Also restarts a go. */
  private beginTurn(): void {
    const { board } = this.table;
    const player = this.player;
    if (!player) return this.nextTurn();
    // On a table with a single phone, its two halves are the pads.
    board.reset(board.phones.length > 1);
    this.pads = board.slots();
    this.done = 0;
    if (this.pads.length === 0) {
      this.table.cancel('step');
      return this.enter('paused');
    }
    this.run = [];
    while (this.run.length < this.length) {
      const last = this.run.at(-1) ?? null;
      // With only two pads, never repeating one would just alternate.
      const choices =
        this.pads.length > 2 ? this.pads.filter(pad => !sameSlot(pad, last)) : this.pads;
      this.run.push(choices[this.table.random(choices.length)]);
    }
    board.lightAll({ kind: 'icon', look: player.look });
    this.enter('intro');
    this.table.schedule('step', INTRO_MS, () => {
      board.lightAll(null);
      board.flush();
      this.table.schedule('step', BREATH_MS, () => {
        this.enter('show');
        this.hop(0);
      });
    });
  }

  private hop(index: number): void {
    const { board } = this.table;
    const pad = this.run[index];
    if (!pad) {
      board.onPress(this.player?.look ?? null, slot => this.note(slot));
      this.enter('repeat');
      this.awaitTap();
      return;
    }
    const lit = Math.max(HOP_MIN_MS, HOP_START_MS - HOP_STEP_MS * (this.round - 1));
    board.light(pad, { kind: 'icon', look: this.player?.look ?? null, note: this.note(pad) });
    board.flush();
    this.table.schedule('step', lit, () => {
      board.light(pad, null);
      board.flush();
      this.table.schedule('step', HOP_GAP_MS, () => this.hop(index + 1));
    });
  }

  tap(slot: Slot): void {
    if (this.stage !== 'repeat') return;
    // A phone that came back mid-go isn't part of this run.
    if (!this.pads.some(pad => sameSlot(pad, slot))) return;
    if (!sameSlot(slot, this.run[this.done])) {
      this.table.wrong(slot);
      this.miss();
      return;
    }
    this.done += 1;
    if (this.done < this.run.length) {
      this.table.update();
      this.awaitTap();
      return;
    }
    const player = this.player;
    if (player) player.score = Math.max(player.score, this.length);
    this.table.board.onPress(null);
    this.enter('pass');
    this.table.schedule('step', PASS_MS, () => this.nextTurn());
  }

  private awaitTap(): void {
    this.table.schedule('step', TAP_LIMIT_MS, () => this.miss());
  }

  private miss(): void {
    const { board } = this.table;
    const player = this.player;
    board.onPress(null);
    if (player) {
      player.out = true;
      this.missed.push(player.id);
      // The pad they needed.
      board.light(this.run[this.done], { kind: 'icon', look: player.look });
    }
    this.enter('miss');
    this.table.schedule('step', MISS_MS, () => this.nextTurn());
  }

  phonesChanged(): void {
    const gone = this.pads.some(pad => !this.table.board.phones.includes(pad.phone));
    // A run with a phone missing can't be repeated, so that go starts again with a new one.
    if (this.stage === 'paused' || (gone && this.stage !== 'pass' && this.stage !== 'miss')) {
      this.beginTurn();
    } else {
      this.table.board.flush();
    }
  }

  left(playerId: string): void {
    const without = (ids: string[]): string[] => ids.filter(id => id !== playerId);
    this.alive = without(this.alive);
    this.toPlay = without(this.toPlay);
    this.missed = without(this.missed);
    if (this.turn === playerId) this.nextTurn();
    else this.table.update();
  }

  /** Pads climb a five-note scale, so any run makes a tune. */
  private note(slot: Slot): number {
    return Math.max(
      0,
      this.pads.findIndex(pad => sameSlot(pad, slot))
    );
  }

  private enter(stage: Stage): void {
    this.stage = stage;
    this.table.board.flush();
    this.table.update();
  }
}
