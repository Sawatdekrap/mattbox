import { sameSlot } from './board';
import type { Slot } from './board';
import type { Stage } from './messages';
import type { Contender, Mode, Table } from './mode';
import { ECHO_LIVES } from './shared';

const FIRST_LENGTH = 3;

const INTRO_MS = 1600;
const HOP_START_MS = 620;
const HOP_STEP_MS = 35;
const HOP_MIN_MS = 300;
const HOP_GAP_MS = 180;
/** Too slow with a tap counts as a miss. Long enough for the room to talk about who's next. */
const TAP_LIMIT_MS = 8000;
const PASS_MS = 1300;
/** A miss: crosses on every pad, then where the tap should have been. */
const CROSS_MS = 1200;
const ANSWER_MS = 1800;

/** One hop of a run: whose icon lights up, and where. */
interface Hop {
  player: string;
  look: number;
  pad: Slot;
}

/**
 * Echo: everyone plays together, with no turns. Each phone is one pad. A run hops from phone to
 * phone, as a different player's icon each time, then the room plays it back in order, working out
 * between them who's next and where. Get it right and the next run is a hop longer and a little
 * faster. A miss costs one of the team's 3 lives, and they try a new run of the same length.
 *
 * The game can't tell whose finger tapped, so it only checks that it was the right phone.
 */
export class Echo implements Mode {
  private stage: Stage = 'intro';
  private round = 1;
  private length = FIRST_LENGTH;
  private lives = ECHO_LIVES;
  private pads: Slot[] = [];
  /** Each phone is one pad. On a table with a single phone, its two halves are the pads. */
  private whole = true;
  private run: Hop[] = [];
  private done = 0;
  /** Whose hop was just missed. Null until then, as the room has to work out who's next. */
  private turn: string | null = null;

  constructor(private readonly table: Table) {}

  view() {
    const { stage, round, turn, length, done, lives } = this;
    return { stage, round, turn, length, done, lives };
  }

  start(): void {
    this.beginRun();
  }

  /** A fresh run at the current length. */
  private beginRun(): void {
    const { board } = this.table;
    this.whole = board.phones.length > 1;
    board.reset(this.whole);
    this.pads = board.slots();
    this.done = 0;
    this.turn = null;
    if (this.pads.length === 0) {
      this.table.cancel('step');
      return this.enter('paused');
    }
    this.run = this.plan(this.table.contenders());
    this.enter('intro');
    this.table.schedule('step', INTRO_MS, () => {
      this.enter('show');
      this.hop(0);
    });
  }

  private plan(players: Contender[]): Hop[] {
    const { random } = this.table;
    const run: Hop[] = [];
    while (run.length < this.length) {
      const last = run.at(-1);
      // With only two pads, never repeating one would just alternate.
      const pads =
        this.pads.length > 2
          ? this.pads.filter(pad => !sameSlot(pad, last?.pad ?? null))
          : this.pads;
      const others = players.length > 1 ? players.filter(({ id }) => id !== last?.player) : players;
      const { id, look } = others[random(others.length)];
      run.push({ player: id, look, pad: pads[random(pads.length)] });
    }
    return run;
  }

  private hop(index: number): void {
    const { board } = this.table;
    const hop = this.run[index];
    if (!hop) {
      board.setPress(true);
      this.enter('repeat');
      this.awaitTap();
      return;
    }
    const lit = Math.max(HOP_MIN_MS, HOP_START_MS - HOP_STEP_MS * (this.round - 1));
    board.light(hop.pad, { kind: 'icon', look: hop.look });
    board.flush();
    this.table.note(this.note(hop.pad));
    this.table.schedule('step', lit, () => {
      board.light(hop.pad, null);
      board.flush();
      this.table.schedule('step', HOP_GAP_MS, () => this.hop(index + 1));
    });
  }

  tap(slot: Slot): void {
    if (this.stage !== 'repeat') return;
    // A phone that came back mid-run isn't part of it.
    if (!this.pads.some(pad => sameSlot(pad, slot))) return;
    const hop = this.run[this.done];
    if (!sameSlot(slot, hop.pad)) {
      this.miss();
      return;
    }
    this.table.right(slot, hop.look);
    this.table.note(this.note(slot));
    this.done += 1;
    if (this.done < this.run.length) {
      this.table.update();
      this.awaitTap();
      return;
    }
    // The run belongs to the whole team, so they all score it.
    for (const player of this.table.contenders()) player.score = this.length;
    this.table.board.setPress(false);
    this.enter('pass');
    this.table.schedule('step', PASS_MS, () => {
      this.round += 1;
      this.length += 1;
      this.beginRun();
    });
  }

  private awaitTap(): void {
    this.table.schedule('step', TAP_LIMIT_MS, () => this.miss());
  }

  private miss(): void {
    const { board } = this.table;
    const hop = this.run[this.done];
    this.lives -= 1;
    this.turn = hop.player;
    // Both halves of every phone.
    board.reset();
    board.lightAll({ kind: 'miss' });
    this.enter('miss');
    this.table.schedule('step', CROSS_MS, () => {
      // Where it should have been, and whose.
      board.reset(this.whole);
      board.light(hop.pad, { kind: 'icon', look: hop.look });
      board.flush();
      this.table.schedule('step', ANSWER_MS, () => {
        if (this.lives > 0) return this.beginRun();
        this.table.finish([this.table.contenders().map(player => player.id)], []);
      });
    });
  }

  phonesChanged(): void {
    const gone = this.pads.some(pad => !this.table.board.phones.includes(pad.phone));
    // A run with a phone missing can't be played back, so it starts again with a new one.
    if (this.stage === 'paused' || (gone && this.stage !== 'pass' && this.stage !== 'miss')) {
      this.beginRun();
    } else {
      this.table.board.flush();
    }
  }

  left(playerId: string): void {
    const running = this.stage === 'intro' || this.stage === 'show' || this.stage === 'repeat';
    // Nobody's there to spot their icon any more.
    if (running && this.run.some(hop => hop.player === playerId)) this.beginRun();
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
