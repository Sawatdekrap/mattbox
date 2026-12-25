/**
 * What happens in each mode's intro: what's lit on three phones, who taps what, and the score so
 * far. Only sums, no DOM, so it can be picked up at any moment. intro.ts draws it, and the words and
 * step lengths are in src/game/slapdash/intros.ts.
 */
import { INTRO_LEAD_MS, INTROS } from '../../src/game/slapdash/intros';
import type { ModeId } from '../../src/game/slapdash/messages';
import { tap } from '../gauntlet/tutorial/gestures';
import type { Side, Touch } from '../gauntlet/tutorial/gestures';

/** The drawing's size, in its own units, and the phones in it. */
export const STAGE = { width: 1200, height: 460 };
export const PHONE = { width: 230, height: 440, gap: 110 };
export const PHONES = 3;

/** Who's in the intro: you, two others, and someone who isn't playing. */
export type Role = 'you' | 'b' | 'c' | 'stranger';
export const PLAYERS = ['you', 'b', 'c'] as const;

/** A pad: which phone from the left, and its top (0) or bottom (1) half. */
export type Pad = readonly [phone: number, half: 0 | 1];

export interface PadLit {
  pad: Pad;
  from: number;
  until: number;
  /** Whose icon, and whose colours. Neither is a flash of white. */
  icon?: Role;
  tint?: Role;
  /** `do` rings it in yellow and `dont` in red. `out` and `wrong` cross it through. */
  mark?: 'do' | 'dont' | 'out' | 'wrong';
  /** The note to play as it lights up. */
  note?: number;
}

export interface IntroTap {
  pad: Pad;
  at: number;
  side: Side;
  sound: 'slap' | 'note' | 'wrong';
}

/** Under the phones: a line for each player, or the team's lives. */
export type Tally = { players: Record<(typeof PLAYERS)[number], string> } | { lives: number };

interface StepScript {
  lit: readonly PadLit[];
  taps?: readonly IntroTap[];
  tally: readonly (readonly [from: number, tally: Tally])[];
}

export interface IntroScript {
  /** Each phone is one pad. */
  whole: boolean;
  steps: readonly StepScript[];
}

/** To the end of the step. */
const END = Infinity;
const scores = (you: string, b: string, c: string): Tally => ({ players: { you, b, c } });
const all = (lit: Omit<PadLit, 'pad'>): PadLit[] =>
  [0, 1, 2].flatMap(phone => [
    { ...lit, pad: [phone, 0] as const },
    { ...lit, pad: [phone, 1] as const },
  ]);

export const INTRO_SCRIPTS: Record<ModeId, IntroScript> = {
  rush: {
    whole: false,
    steps: [
      {
        lit: [
          { pad: [2, 0], icon: 'you', from: 0, until: 1000 },
          { pad: [2, 0], icon: 'you', from: 1000, until: END, mark: 'do' },
          { pad: [0, 1], icon: 'b', from: 0, until: END },
          { pad: [1, 0], icon: 'c', from: 0, until: END },
        ],
        tally: [[0, scores('0', '0', '0')]],
      },
      {
        lit: [
          { pad: [2, 0], icon: 'you', from: 0, until: 900 },
          { pad: [0, 0], icon: 'you', from: 1450, until: 2500 },
          { pad: [1, 1], icon: 'you', from: 3000, until: 4000 },
          { pad: [0, 1], icon: 'b', from: 0, until: END },
          { pad: [1, 0], icon: 'c', from: 0, until: END },
        ],
        taps: [
          { pad: [2, 0], at: 900, side: 'right', sound: 'slap' },
          { pad: [0, 0], at: 2500, side: 'right', sound: 'slap' },
          { pad: [1, 1], at: 4000, side: 'right', sound: 'slap' },
        ],
        tally: [
          [0, scores('0', '0', '0')],
          [900, scores('1', '0', '0')],
          [2500, scores('2', '0', '0')],
          [4000, scores('3', '0', '0')],
        ],
      },
      {
        lit: [
          { pad: [2, 1], icon: 'you', from: 0, until: END },
          { pad: [0, 1], icon: 'b', from: 0, until: 500 },
          { pad: [0, 1], icon: 'b', from: 500, until: 1900, mark: 'dont' },
          { pad: [1, 0], icon: 'c', from: 0, until: 500 },
          { pad: [1, 0], icon: 'c', from: 500, until: END, mark: 'dont' },
        ],
        taps: [{ pad: [0, 1], at: 1900, side: 'right', sound: 'slap' }],
        tally: [
          [0, scores('3', '0', '0')],
          [1900, scores('3', '1', '0')],
        ],
      },
    ],
  },
  echo: {
    whole: true,
    steps: [
      {
        lit: [
          { pad: [0, 0], icon: 'you', from: 700, until: 1500, note: 0 },
          { pad: [2, 0], icon: 'b', from: 1800, until: 2600, note: 2 },
          { pad: [1, 0], icon: 'c', from: 2900, until: 3700, note: 1 },
        ],
        tally: [[0, { lives: 3 }]],
      },
      {
        lit: [
          { pad: [0, 0], icon: 'you', from: 1000, until: 1800 },
          { pad: [2, 0], icon: 'b', from: 2300, until: 3100 },
          { pad: [1, 0], icon: 'c', from: 3600, until: 4400 },
        ],
        // A different hand each time: everyone has a part.
        taps: [
          { pad: [0, 0], at: 1000, side: 'left', sound: 'note' },
          { pad: [2, 0], at: 2300, side: 'right', sound: 'note' },
          { pad: [1, 0], at: 3600, side: 'left', sound: 'note' },
        ],
        tally: [[0, { lives: 3 }]],
      },
      {
        lit: [
          { pad: [0, 0], icon: 'you', from: 900, until: 1700 },
          { pad: [0, 0], from: 2200, until: 3400, mark: 'wrong' },
          { pad: [1, 0], from: 2200, until: 3400, mark: 'wrong' },
          { pad: [2, 0], from: 2200, until: 3400, mark: 'wrong' },
          { pad: [2, 0], icon: 'b', from: 3400, until: END, mark: 'do' },
        ],
        taps: [
          { pad: [0, 0], at: 900, side: 'left', sound: 'note' },
          { pad: [1, 0], at: 2200, side: 'right', sound: 'wrong' },
        ],
        tally: [
          [0, { lives: 3 }],
          [2200, { lives: 2 }],
        ],
      },
    ],
  },
  elimination: {
    whole: false,
    steps: [
      {
        lit: [
          { pad: [0, 1], from: 800, until: 1150 },
          { pad: [2, 0], icon: 'you', tint: 'b', from: 1900, until: 2300 },
          { pad: [1, 1], icon: 'stranger', tint: 'stranger', from: 3100, until: 3500 },
        ],
        tally: [[0, scores('', '', '')]],
      },
      {
        lit: [
          { pad: [1, 1], icon: 'you', from: 700, until: 1600 },
          { pad: [0, 0], icon: 'b', from: 700, until: 2100 },
          { pad: [2, 0], icon: 'c', from: 700, until: 3200 },
        ],
        taps: [
          { pad: [1, 1], at: 1600, side: 'right', sound: 'slap' },
          { pad: [0, 0], at: 2100, side: 'left', sound: 'slap' },
          { pad: [2, 0], at: 3200, side: 'right', sound: 'slap' },
        ],
        tally: [
          [0, scores('', '', '')],
          [1600, scores('0.90s', '', '')],
          [2100, scores('0.90s', '1.40s', '')],
          [3200, scores('0.90s', '1.40s', '2.50s')],
        ],
      },
      {
        lit: all({ icon: 'c', from: 300, until: END, mark: 'out' }),
        tally: [
          [0, scores('0.90s', '1.40s', '2.50s')],
          [300, scores('0.90s', '1.40s', 'Out')],
        ],
      },
    ],
  },
};

export interface IntroMoment {
  /** -1 before the first step, while the room looks up. */
  step: number;
  /** Into the step. */
  ms: number;
}

export function momentAt(mode: ModeId, ms: number): IntroMoment {
  let left = ms - INTRO_LEAD_MS;
  if (left < 0) return { step: -1, ms };
  const steps = INTROS[mode];
  for (const [step, { ms: length }] of steps.entries()) {
    if (left < length) return { step, ms: left };
    left -= length;
  }
  return { step: steps.length - 1, ms: steps[steps.length - 1].ms };
}

export function litAt(mode: ModeId, { step, ms }: IntroMoment): readonly PadLit[] {
  const lit = INTRO_SCRIPTS[mode].steps[step]?.lit ?? [];
  return lit.filter(({ from, until }) => ms >= from && ms < until);
}

export function tallyAt(mode: ModeId, { step, ms }: IntroMoment): Tally {
  const { tally } = INTRO_SCRIPTS[mode].steps[Math.max(0, step)];
  return (step < 0 ? undefined : tally.filter(([from]) => ms >= from).at(-1))?.[1] ?? tally[0][1];
}

/** The middle of a pad, in the drawing's units. */
export function padCentre([phone, half]: Pad, whole: boolean): readonly [x: number, y: number] {
  const step = PHONE.width + PHONE.gap;
  const x = STAGE.width / 2 + (phone - (PHONES - 1) / 2) * step;
  const share = whole ? 0.5 : half === 0 ? 0.26 : 0.74;
  return [x, (STAGE.height - PHONE.height) / 2 + PHONE.height * share];
}

/** A step's taps as touches for the drawn hands, a little below the middle so the icon shows. */
export function touchesFor(mode: ModeId, step: number): Touch[] {
  const { whole, steps } = INTRO_SCRIPTS[mode];
  return (steps[step]?.taps ?? []).map(({ pad, at, side }) => {
    const [x, y] = padCentre(pad, whole);
    return tap([x, y + 34] as const, at, { side });
  });
}
