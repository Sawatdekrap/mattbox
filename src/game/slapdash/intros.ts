/**
 * What each mode's intro says, and for how long. The game needs the lengths, to know when to move on
 * to the phones, and the big screen needs the words. How each step is acted out is in
 * client/slapdash/intro.ts. The words follow the same rules as Gauntlet's tutorials: the title is
 * what to do, in a few words, and the text is one short line on why.
 */
import type { ModeId } from './messages';

export interface IntroStep {
  title: string;
  text: string;
  ms: number;
}

/** Time for the room to look up from their phones before the first step. */
export const INTRO_LEAD_MS = 1800;

export const INTROS: Record<ModeId, readonly IntroStep[]> = {
  rush: [
    { title: 'Find your icon', text: 'It can pop up on any phone', ms: 3600 },
    { title: 'Tap it, then find it again', text: 'Every tap is a point', ms: 4800 },
    {
      title: 'Leave the others alone',
      text: "Tap someone else's and they get the point",
      ms: 4000,
    },
  ],
  echo: [
    { title: 'Watch the icons hop', text: 'Remember which icon was on which phone', ms: 5000 },
    { title: 'Now play it back together', text: 'Tap the phone where your icon was', ms: 5200 },
    { title: "Work out who's next", text: 'A wrong phone costs the team one of 3 lives', ms: 4400 },
  ],
  elimination: [
    { title: 'Wait for it', text: 'Ignore flashes and odd colours', ms: 4400 },
    { title: 'Tap your icon, fast', text: 'Everyone lights up at the same moment', ms: 4400 },
    { title: "Don't be last", text: 'The slowest is out, until one is left', ms: 3600 },
  ],
};

export const introMs = (mode: ModeId): number =>
  INTRO_LEAD_MS + INTROS[mode].reduce((total, step) => total + step.ms, 0);
