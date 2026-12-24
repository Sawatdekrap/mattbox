import type { Cell, PadMessage } from './messages';

/** One pad: half a phone. When the board is `whole`, each phone is one pad, at half 0. */
export interface Slot {
  phone: string;
  half: 0 | 1;
}

export type Lit = Pick<Cell, 'kind'> & Partial<Omit<Cell, 'n' | 'kind'>>;

export const sameSlot = (a: Slot | null, b: Slot | null): boolean =>
  a !== null && b !== null && a.phone === b.phone && a.half === b.half;

/**
 * The phones on the table and what's lit on each. A mode lights and clears pads, then calls
 * `flush()`, which sends each phone that changed a single message with everything it shows.
 */
export class Board {
  private readonly pads = new Map<string, [Cell | null, Cell | null]>();
  private readonly dirty = new Set<string>();
  private whole = false;
  private press: PadMessage['press'] = null;
  private pressNote: (slot: Slot) => number = () => 0;
  private n = 0;

  constructor(private readonly send: (phone: string, message: PadMessage) => void) {}

  get phones(): string[] {
    return [...this.pads.keys()];
  }

  /** Sets which phones are on the table. Returns what was lit on any that left. */
  setPhones(phones: readonly string[]): { changed: boolean; lost: Cell[] } {
    const lost: Cell[] = [];
    let changed = false;
    for (const [phone, cells] of this.pads) {
      if (phones.includes(phone)) continue;
      lost.push(...cells.filter(cell => cell !== null));
      this.pads.delete(phone);
      this.dirty.delete(phone);
      changed = true;
    }
    for (const phone of phones) {
      if (this.pads.has(phone)) continue;
      this.pads.set(phone, [null, null]);
      this.dirty.add(phone);
      changed = true;
    }
    return { changed, lost };
  }

  /** Clears every pad, and makes each phone one pad or two. */
  reset(whole = false): void {
    this.whole = whole;
    this.press = null;
    for (const phone of this.pads.keys()) this.pads.set(phone, [null, null]);
    this.touchAll();
  }

  slots(): Slot[] {
    return this.phones.flatMap((phone): Slot[] =>
      this.whole
        ? [{ phone, half: 0 }]
        : [
            { phone, half: 0 },
            { phone, half: 1 },
          ]
    );
  }

  free(): Slot[] {
    return this.slots().filter(slot => !this.at(slot));
  }

  at(slot: Slot): Cell | null {
    return this.pads.get(slot.phone)?.[slot.half] ?? null;
  }

  light(slot: Slot, lit: Lit | null): void {
    const cells = this.pads.get(slot.phone);
    if (!cells) return;
    cells[slot.half] = lit && { look: null, tint: null, note: null, ...lit, n: ++this.n };
    this.dirty.add(slot.phone);
  }

  lightAll(lit: Lit | null): void {
    for (const slot of this.slots()) this.light(slot, lit);
  }

  /** What a phone draws and plays by itself when a pad is tapped, or null for nothing. */
  onPress(look: number | null, note: (slot: Slot) => number = () => 0): void {
    this.press = look === null ? null : { look, notes: [0, 0] };
    this.pressNote = note;
    this.touchAll();
  }

  /** Sends a phone everything it shows, for one that just reconnected. */
  resend(phone: string): void {
    const cells = this.pads.get(phone);
    if (!cells) return;
    this.dirty.delete(phone);
    this.send(phone, {
      t: 'pad',
      whole: this.whole,
      cells: [...cells],
      press: this.press && {
        look: this.press.look,
        notes: [this.pressNote({ phone, half: 0 }), this.pressNote({ phone, half: 1 })],
      },
    });
  }

  flush(): void {
    for (const phone of [...this.dirty]) this.resend(phone);
  }

  private touchAll(): void {
    for (const phone of this.pads.keys()) this.dirty.add(phone);
  }
}
