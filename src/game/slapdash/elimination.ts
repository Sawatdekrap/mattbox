import type { Lit, Slot } from './board';
import { LOOKS } from './shared';
import type { Cell, Stage } from './messages';
import { shuffled } from './mode';
import type { Contender, Mode, Table } from './mode';

const WAIT_MIN_MS = 2000;
const WAIT_MAX_MS = 7500;
/** One round in this many has no tricks at all. */
const QUIET_ROUND_IN = 4;
/**
 * Between one trick starting and the next. Kept slow enough that no phone flashes more than 3 times
 * a second, the usual limit for people sensitive to flashing.
 */
const TRICK_GAP_MIN_MS = 500;
const TRICK_GAP_MAX_MS = 1500;
const TRICK_MIN_MS = 150;
const TRICK_MAX_MS = 400;
/** Anyone who hasn't tapped by now is out. */
const FLASH_LIMIT_MS = 7000;
/**
 * Phones time each tap from when their own screen lit up, so a slow link doesn't cost anyone. The
 * game believes them up to this much, and waits this long for a late tap before calling a round.
 */
const LAG_MS = 300;
const OUT_MS = 2600;
/** This many rounds running with no taps ends the match: nobody's there. */
const MAX_EMPTY_ROUNDS = 2;

/**
 * Elimination: dark pads, and maybe a few tricks, for nobody knows how long. Then every icon
 * still in lights up somewhere at once. The slowest to be tapped is out, until one is left.
 */
export class Elimination implements Mode {
  private stage: Stage = 'wait';
  private round = 0;
  private flashAt = 0;
  private litAt = 0;
  private justOut: string[] = [];
  private empty = 0;
  /** First out first. Players who went out together are grouped. */
  private readonly out: string[][] = [];

  constructor(private readonly table: Table) {}

  view() {
    return { stage: this.stage, round: this.round, justOut: this.justOut };
  }

  start(): void {
    this.nextRound();
  }

  private alive(): Contender[] {
    return this.table.contenders().filter(player => !player.out);
  }

  private nextRound(): void {
    if (this.alive().length <= 1) {
      this.end();
      return;
    }
    this.round += 1;
    this.beginWait();
  }

  /** Starts the round's wait, or starts it again. */
  private beginWait(): void {
    const { board, random } = this.table;
    this.justOut = [];
    for (const player of this.table.contenders()) player.tapMs = null;
    board.reset();
    this.table.cancel('trick');
    if (board.slots().length < this.alive().length) {
      this.table.cancel('step');
      this.enter('paused');
      return;
    }
    const wait = WAIT_MIN_MS + random(WAIT_MAX_MS - WAIT_MIN_MS + 1);
    this.flashAt = this.table.now() + wait;
    this.table.schedule('step', wait, () => this.flash());
    this.enter('wait');
    if (random(QUIET_ROUND_IN) > 0) this.planTrick();
  }

  private planTrick(): void {
    const gap = TRICK_GAP_MIN_MS + this.table.random(TRICK_GAP_MAX_MS - TRICK_GAP_MIN_MS + 1);
    // The last trick leaves a dark moment before the real thing.
    if (this.table.now() + gap + TRICK_MAX_MS * 2 > this.flashAt) return;
    this.table.schedule('trick', gap, () => {
      const { board, random } = this.table;
      const slots = board.slots();
      const many = random(3) === 0 ? Math.ceil(slots.length / 2) : 1;
      for (const slot of shuffled(slots, random).slice(0, many)) board.light(slot, this.trick());
      board.flush();
      const lit = TRICK_MIN_MS + random(TRICK_MAX_MS - TRICK_MIN_MS + 1);
      this.table.schedule('trick', lit, () => {
        board.lightAll(null);
        board.flush();
        this.planTrick();
      });
    });
  }

  /** A trick never shows the look of someone who's still in: tapping that is always right. */
  private trick(): Lit {
    const { random } = this.table;
    const alive = this.alive();
    const target = alive[random(alive.length)].look;
    const taken = new Set(alive.map(player => player.look));
    const others = LOOKS.map((_, look) => look).filter(look => !taken.has(look));
    switch (random(4)) {
      case 0: {
        // Someone's colour, with no icon.
        return { kind: 'fake', tint: target };
      }
      case 1: {
        // Someone's icon, in the wrong colours.
        const tint = (target + 1 + random(LOOKS.length - 1)) % LOOKS.length;
        return { kind: 'fake', look: target, tint };
      }
      case 2: {
        // The look of someone who's out, or not playing.
        if (others.length === 0) return { kind: 'fake' };
        const look = others[random(others.length)];
        return { kind: 'fake', look, tint: look };
      }
      default: {
        return { kind: 'fake' };
      }
    }
  }

  private flash(): void {
    const { board, random } = this.table;
    const slots = shuffled(board.slots(), random);
    this.table.cancel('trick');
    board.lightAll(null);
    this.alive().forEach((player, index) =>
      board.light(slots[index], { kind: 'icon', look: player.look })
    );
    this.litAt = this.table.now();
    this.enter('flash');
    this.table.schedule('step', FLASH_LIMIT_MS, () => this.judge());
  }

  tap(slot: Slot, cell: Cell | null, ms: number): void {
    if (this.stage !== 'flash' || cell?.kind !== 'icon') return;
    const player = this.alive().find(other => other.look === cell.look);
    if (!player || player.tapMs !== null) return;
    const elapsed = this.table.now() - this.litAt;
    player.tapMs = Math.round(Math.min(elapsed, Math.max(0, elapsed - LAG_MS, ms)));
    player.score = player.score === 0 ? player.tapMs : Math.min(player.score, player.tapMs);
    this.table.board.light(slot, null);
    this.table.board.flush();
    this.table.update();
    const waiting = this.alive().filter(other => other.tapMs === null).length;
    if (waiting === 0) this.judge();
    else if (waiting === 1) this.table.schedule('step', LAG_MS, () => this.judge());
  }

  private judge(): void {
    const alive = this.alive();
    const missing = alive.filter(player => player.tapMs === null);
    if (missing.length === alive.length) {
      this.empty += 1;
      if (this.empty >= MAX_EMPTY_ROUNDS) {
        this.table.finish([alive.map(player => player.id), ...[...this.out].reverse()], []);
        return;
      }
      this.table.board.reset();
      this.enter('nobody');
      this.table.schedule('step', OUT_MS, () => this.nextRound());
      return;
    }
    this.empty = 0;
    let losers = missing;
    if (losers.length === 0) {
      const slowest = Math.max(...alive.map(player => player.tapMs ?? 0));
      const tied = alive.filter(player => player.tapMs === slowest);
      // A dead heat between everyone knocks nobody out.
      losers = tied.length === alive.length ? [] : tied;
    }
    for (const player of losers) player.out = true;
    this.justOut = losers.map(player => player.id);
    if (losers.length > 0) this.out.push(this.justOut);
    const { board } = this.table;
    // Every phone shows who's out: all of it for one player, or sharing the pads when several went.
    board.reset(losers.length === 1);
    if (losers.length > 0) {
      board
        .slots()
        .forEach((slot, index) =>
          board.light(slot, { kind: 'out', look: losers[index % losers.length].look })
        );
    }
    this.enter('out');
    this.table.schedule('step', OUT_MS, () => this.nextRound());
  }

  private end(): void {
    const winners = this.alive().map(player => player.id);
    this.table.finish([winners, ...[...this.out].reverse()], winners);
  }

  phonesChanged(lost: Cell[]): void {
    const lostIcon = this.stage === 'flash' && lost.some(cell => cell.kind === 'icon');
    const crowded = this.table.board.slots().length < this.alive().length;
    // Losing a phone with someone's icon on it isn't their fault, so the round starts again.
    if (this.stage === 'paused' || lostIcon || (crowded && this.stage === 'wait')) {
      this.beginWait();
    } else {
      this.table.board.flush();
    }
  }

  left(): void {
    if (this.stage === 'out' || this.stage === 'nobody') this.table.update();
    else if (this.alive().length <= 1) this.end();
    else this.beginWait();
  }

  private enter(stage: Stage): void {
    this.stage = stage;
    this.table.board.flush();
    this.table.update();
  }
}
