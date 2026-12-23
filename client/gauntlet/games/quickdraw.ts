import { QUICKDRAW_NO_SHOT } from '../../../src/game/gauntlet/minigames';
import {
  drawPlan,
  opponentFiresAfterMs,
  quickdrawScore,
} from '../../../src/game/gauntlet/quickdraw';
import type { DrawPlan, TwitchKind } from '../../../src/game/gauntlet/quickdraw';
import { buzz, el, replay, sound, svg, svgEl } from '../common';
import { bigText, burst, centerOf, flash, floatText, shake, shockwave } from '../fx';
import { everyFrame } from './context';
import type { GameContext, RunningGame } from './context';
import './quickdraw.css';

/** A flinch jams your gun for this long, so mashing through the wait doesn't work. */
const JAM_MS = 600;
/** How long "Flinched!" shows before the cue goes back to waiting. */
const CUE_RESET_MS = 700;

/**
 * The duel, in a 200 × 320 box: a banded sunset, a striped sun, mesas, a bell tower, cacti, the
 * opponent in the middle, and your revolver in the corner. Parts that move have their own classes,
 * and each sits in a positioned wrapper so CSS can animate it from its own origin.
 */
const SCENE = `<svg viewBox="0 0 200 320" preserveAspectRatio="xMidYMax slice">
  <defs>
    <clipPath id="qd-sun-cut">
      <rect x="0" y="150" width="200" height="33"/><rect x="0" y="185" width="200" height="5"/>
      <rect x="0" y="192" width="200" height="4.5"/><rect x="0" y="198.5" width="200" height="4"/>
      <rect x="0" y="205" width="200" height="3.5"/><rect x="0" y="210.5" width="200" height="3"/>
    </clipPath>
  </defs>
  <rect class="qd-sky0" width="200" height="320"/>
  <rect class="qd-sky1" y="70" width="200" height="62"/>
  <rect class="qd-sky2" y="132" width="200" height="44"/>
  <rect class="qd-sky3" y="176" width="200" height="22"/>
  <rect class="qd-sky4" y="198" width="200" height="16"/>
  <g class="qd-stars"><circle cx="18" cy="22" r="1.3"/><circle cx="62" cy="44" r="1"/>
    <circle cx="148" cy="16" r="1.4"/><circle cx="184" cy="52" r="1"/><circle cx="112" cy="30" r="1.1"/>
    <circle cx="36" cy="60" r="0.9"/><circle cx="168" cy="88" r="0.8"/></g>
  <circle class="qd-sun" cx="100" cy="196" r="42" clip-path="url(#qd-sun-cut)"/>
  <path class="qd-mesa" d="M0 214 V186 H12 L17 179 H33 L37 194 H50 L55 214 Z"/>
  <path class="qd-mesa" d="M138 214 L143 193 H158 L162 185 H182 L186 195 H200 V214 Z"/>
  <path class="qd-mesa" d="M19 186 V160 H33 V186 Z M17 161 L26 149 L35 161 Z"/>
  <rect class="qd-arch" x="22.5" y="162" width="7" height="9" rx="3.5"/>
  <g transform="translate(26 162)"><g class="qd-bell">
    <path d="M-3.2 7 Q-3.4 1 0 0.4 Q3.4 1 3.2 7 Z"/><circle cx="0" cy="7.4" r="1"/>
  </g></g>
  <g class="qd-rings" transform="translate(26 166)">
    <path d="M-8 -5 Q-11 0 -8 5 M8 -5 Q11 0 8 5 M-13 -8 Q-17 0 -13 8 M13 -8 Q17 0 13 8"/>
  </g>
  <rect class="qd-ground" y="212" width="200" height="108"/>
  <rect class="qd-ground-far" y="212" width="200" height="7"/>
  <path class="qd-road" d="M88 212 H112 L176 320 H24 Z"/>
  <path class="qd-grit" d="M20 236 h10 M150 232 h14 M58 290 h12 M128 300 h16 M8 270 h8 M180 262 h10 M40 252 h6"/>
  <ellipse class="qd-rock" cx="44" cy="276" rx="9" ry="4.5"/>
  <ellipse class="qd-rock" cx="156" cy="248" rx="6" ry="3"/>
  <path class="qd-cactus" d="M168 236 V184 Q168 178 172 178 Q176 178 176 184 V236 Z M168 214 H162 Q158 214 158 208 V196 Q158 192 161 192 Q164 192 164 196 V206 H168 Z M176 204 H182 V190 Q182 186 185 186 Q188 186 188 190 V206 Q188 212 182 212 H176 Z"/>
  <path class="qd-cactus" d="M28 262 V240 Q28 236 31 236 Q34 236 34 240 V262 Z M28 252 H23 V244 Q23 241 25 241 Q27 241 27 244 V248 H28 Z"/>
  <g transform="translate(172 179)"><g class="qd-crow">
    <path class="qd-crow-body" d="M-8 -6 Q-2 -12 5 -9 L12 -12 L9 -7 Q10 -2 4 0 H-6 Q-12 -1 -14 2 Q-12 -4 -8 -6 Z"/>
    <path class="qd-wing" d="M-6 -7 Q0 -16 6 -8 Q0 -6 -6 -7 Z"/>
    <path class="qd-beak" d="M11.5 -11 L17 -10 L11 -8.5 Z"/>
    <circle class="qd-crow-eye" cx="8" cy="-10" r="1"/>
    <path class="qd-legs" d="M-1 0 V2 M3 0 V2"/>
  </g></g>
  <g class="qd-weed"><g class="qd-weed-spin">
    <circle r="11"/>
    <path d="M-9 -4 Q0 -12 9 -3 Q2 8 -8 5 Q-4 -6 6 -7 Q8 4 -2 9 M-6 -8 Q4 0 -3 10 M10 2 Q-2 -2 -10 0"/>
  </g></g>
  <ellipse class="qd-shadow" cx="100" cy="269" rx="30" ry="5"/>
  <g class="qd-foe"><g class="qd-sway">
    <path class="qd-pants" d="M88 218 H98.5 V262 H88 Z M101.5 218 H112 V262 H101.5 Z"/>
    <path class="qd-boot" d="M86 257 H99 V269 H80 Q80 260 86 257 Z M101 257 H114 Q120 260 120 269 H101 Z"/>
    <path class="qd-holster" d="M74 210 H86 L85 236 Q80 240 75 236 Z"/>
    <path class="qd-grip" d="M76 211 L72 202 Q74 199 78 200 L82 210 Z"/>
    <path class="qd-poncho" d="M78 155 Q100 145 122 155 L136 222 L125 216 L114 224 L100 216 L86 224 L75 216 L64 222 Z"/>
    <path class="qd-stripe" d="M69 199 L77 193 L85 199 L93 193 L100 199 L107 193 L115 199 L123 193 L131 199"/>
    <path class="qd-stripe2" d="M71 207 H129"/>
    <path class="qd-scarf" d="M90 151 H110 L100 164 Z"/>
    <g transform="translate(66 220)"><g class="qd-hand">
      <path class="qd-sleeve" d="M6 -16 Q2 -8 0 -2"/>
      <circle class="qd-skin" r="4.6"/>
      <path class="qd-fingers" d="M-2 3 V7 M1 3.5 V7.5 M4 3 V6.5"/>
    </g></g>
    <ellipse class="qd-skin" cx="100" cy="137" rx="12" ry="14"/>
    <path class="qd-brim-shade" d="M88.5 129 Q100 134 111.5 129 V133.5 Q100 137 88.5 133.5 Z"/>
    <path class="qd-eyes" d="M93 137 h5 M102 137 h5"/>
    <g class="qd-eyes-wide"><circle cx="95.5" cy="137" r="2.4"/><circle cx="104.5" cy="137" r="2.4"/></g>
    <path class="qd-brows" d="M92 132.6 L98.5 134.4 M108 132.6 L101.5 134.4"/>
    <path class="qd-tache" d="M91 145 Q95.5 140.5 100 143.5 Q104.5 140.5 109 145 Q104.5 147.5 100 146 Q95.5 147.5 91 145 Z"/>
    <g class="qd-hat">
      <path class="qd-crown" d="M85 127 Q84 106 92 102 Q100 106 108 102 Q116 106 115 127 Z"/>
      <path class="qd-band" d="M85.2 120 H114.8 V125.5 H85.2 Z"/>
      <ellipse class="qd-brim" cx="100" cy="127.5" rx="31" ry="5.5"/>
    </g>
    <g class="qd-aim">
      <path class="qd-aim-arm" d="M79 160 Q88 176 99 180"/>
      <ellipse class="qd-skin" cx="100" cy="186" rx="8" ry="5"/>
      <circle class="qd-barrel" cx="100" cy="178" r="8"/>
      <circle class="qd-bore" cx="100" cy="178" r="3.4"/>
      <path class="qd-foe-flash" d="M100 152 L106 170 L124 162 L111 176 L128 186 L108 184 L106 204 L99 187 L84 200 L91 182 L72 178 L91 172 L82 156 L96 168 Z"/>
    </g>
  </g></g>
  <g class="qd-puffs"></g>
  <g transform="translate(176 304) rotate(28) scale(1.3)"><g class="qd-gun">
    <path class="qd-flash" d="M-52 -2 L-60 -14 L-64 -5 L-80 -12 L-70 -1 L-84 6 L-66 6 L-70 18 L-58 7 L-50 14 Z"/>
    <rect class="qd-metal" x="-48" y="-6" width="40" height="7" rx="1.5"/>
    <rect class="qd-metal" x="-46" y="1" width="30" height="4" rx="1.5"/>
    <rect class="qd-cyl" x="-12" y="-9" width="22" height="16" rx="4"/>
    <path class="qd-cyl-line" d="M-12 -2 H10 M-5 -9 V7 M3 -9 V7"/>
    <path class="qd-metal" d="M10 -8 L16 -14 L19 -11 L12 -4 Z"/>
    <path class="qd-guard" d="M-4 7 Q-4 16 6 15"/>
    <path class="qd-gripwood" d="M6 2 L22 1 L32 30 Q26 36 16 34 Z"/>
    <path class="qd-cuff" d="M12 22 L38 14 L62 66 L26 80 Z"/>
    <path class="qd-glove" d="M8 6 Q2 12 6 20 Q14 30 28 26 Q34 20 30 10 Q20 2 8 6 Z"/>
  </g></g>
</svg>`;

/** A cracked bullet hole, for when the opponent's shot lands. */
const HOLE = `<svg viewBox="-50 -50 100 100">
  <path class="qd-cracks" d="M0 0 L-38 -22 M0 0 L-12 -44 M0 0 L26 -36 M0 0 L44 -6 M0 0 L30 30 M0 0 L-6 46 M0 0 L-40 18 M-20 -11 L-18 -26 M15 -20 L30 -18 M22 -3 L28 14 M-22 9 L-26 -4 M-3 24 L14 26"/>
  <circle class="qd-hole-ring" r="10"/><circle class="qd-hole-core" r="6"/>
</svg>`;

/** Each twitch's sound. The scene's animation for it comes from its class on the wrapper. */
const TWITCH_FX: Record<TwitchKind, () => void> = {
  hand() {
    // Leather creaks and a spur jingles.
    sound.tone(150, 0.14, { type: 'sawtooth', volume: 0.12, slide: 1.6 });
    sound.tone(2700, 0.07, { type: 'triangle', volume: 0.12, at: sound.time + 0.06 });
    sound.tone(3200, 0.06, { type: 'triangle', volume: 0.09, at: sound.time + 0.11 });
    buzz(12);
  },
  tumbleweed() {
    sound.noiseHit(1.4, { filter: 'bandpass', freq: 700, sweep: 2400, volume: 0.28, swell: true });
  },
  crow() {
    sound.tone(560, 0.17, { type: 'sawtooth', volume: 0.2, slide: 0.7 });
    sound.tone(520, 0.2, { type: 'sawtooth', volume: 0.2, slide: 0.65, at: sound.time + 0.24 });
    sound.noiseHit(0.3, { filter: 'bandpass', freq: 900, volume: 0.15 });
  },
  bell() {
    sound.tone(880, 1.4, { type: 'sine', volume: 0.32 });
    sound.tone(1320, 0.9, { type: 'triangle', volume: 0.1 });
    sound.tone(2210, 0.35, { type: 'sine', volume: 0.06 });
  },
};

/**
 * Quick Draw: a gunslinger duel. Wait for "DRAW!", then tap anywhere to fire: fastest wins. A tap
 * before the draw is a flinch, which adds half a second and jams the gun for a moment. From level 2
 * the scene twitches to bait flinches. If your time would miss the bar, the opponent fires first.
 */
export function runQuickdraw(
  ctx: GameContext,
  plan: DrawPlan = drawPlan(ctx.seed, ctx.level)
): RunningGame {
  const drawTime = ctx.startsAt + plan.drawAtMs;
  const scene = svg(SCENE, 'qd-scene');
  const q = (selector: string) => scene.querySelector(selector)!;
  const foe = q('.qd-foe');
  const gun = q('.qd-gun');
  const puffs = q('.qd-puffs');

  const cue = el('div', 'qd-cue', 'Steady…');
  const time = el('div', 'qd-time');
  const verdict = el('div', 'qd-verdict');
  const hint = el('div', 'qd-hint', 'Tap to fire after "DRAW!"');
  const pulse = el('div', 'qd-pulse');
  const hole = el('div', 'qd-hole', svg(HOLE));
  hole.hidden = true;
  const wrap = el('div', 'qd', scene, pulse, hole, el('div', 'qd-hud', cue, hint, time, verdict));
  ctx.stage.append(wrap);

  const timers: number[] = [];
  const later = (fn: () => void, ms: number) => {
    timers.push(setTimeout(fn, ms) as unknown as number);
  };

  let drawn = false;
  let done = false;
  let foeFired = false;
  let flinches = 0;
  let jamUntil = 0;
  let cueResetAt = 0;
  let nextTwitch = 0;
  let nextBeatAt = ctx.startsAt + 400;
  let nextWindAt = ctx.startsAt + 150;
  /** When the opponent's shot lands, once the draw has come. */
  let foeFiresAt = Infinity;

  const setCue = (text: string, tone: string) => {
    cue.textContent = text;
    cue.className = `qd-cue ${tone}`;
  };

  // ------------------------------------------------------------ the wait

  /** A slow heartbeat that quickens as the wait goes on. It knows nothing of the draw. */
  const heartbeat = (at: number) => {
    if (at < nextBeatAt) return;
    sound.thud();
    sound.tone(62, 0.14, { type: 'sine', volume: 0.42, slide: 0.6, at: sound.time + 0.17 });
    replay(pulse, 'beat');
    nextBeatAt = at + Math.max(560, 1000 - (at - ctx.startsAt) * 0.07);
  };

  /** Gusts of desert wind every few seconds. */
  const wind = (at: number) => {
    if (at < nextWindAt) return;
    sound.noiseHit(2.4, { filter: 'bandpass', freq: 320, sweep: 900, volume: 0.1, swell: true });
    // eslint-disable-next-line sonarjs/pseudo-random -- only when the wind gusts, which means nothing
    nextWindAt = at + 2600 + Math.random() * 1600;
  };

  const twitch = (kind: TwitchKind) => {
    wrap.classList.add(`tw-${kind}`);
    TWITCH_FX[kind]();
    if (kind === 'hand') replay(q('.qd-hand'), 'twitch');
  };

  // ------------------------------------------------------------ the draw

  const showDraw = () => {
    drawn = true;
    foeFiresAt = drawTime + opponentFiresAfterMs(ctx.threshold, flinches);
    wrap.classList.add('drawn');
    setCue('FIRE!', 'hot');
    hint.hidden = true;
    bigText('DRAW!');
    flash('#fff8ec', 0.75);
    sound.slam();
    sound.tone(1760, 0.22, { type: 'square', volume: 0.14, slide: 0.9 });
    buzz(70);
  };

  /** The opponent's shot lands: you're hit, though you can still fire back for a time. */
  const foeFires = () => {
    foeFired = true;
    wrap.classList.add('hit');
    replay(q('.qd-foe-flash'), 'fire');
    const [x, y] = centerOf(q('.qd-bore'));
    shockwave(x, y, '#ff4d5e', 240);
    flash('#ff4d5e', 0.65);
    shake('big');
    sound.crack();
    sound.heartbreak();
    buzz([60, 40, 140]);
    hole.hidden = false;
    replay(hole, 'slam');
    if (!done) setCue("You're hit!", 'bad');
  };

  const beforeDraw = (at: number) => {
    heartbeat(at);
    wind(at);
    const coming = plan.twitches[nextTwitch];
    if (coming && at >= ctx.startsAt + coming.atMs) {
      nextTwitch += 1;
      twitch(coming.kind);
    }
    if (cueResetAt && at >= cueResetAt) {
      cueResetAt = 0;
      setCue('Steady…', '');
    }
    if (at >= drawTime) showDraw();
  };

  // ------------------------------------------------------------ your gun

  /** Your revolver goes off: muzzle flash, recoil and a big bang. */
  const fireGun = (loud: boolean) => {
    replay(q('.qd-flash'), 'fire');
    replay(gun, 'recoil');
    sound.crack();
    if (!loud) return;
    sound.boom();
    const [x, y] = centerOf(q('.qd-flash'));
    shockwave(x, y, '#ffd23f', 320);
    burst(x, y, { count: 14, colors: ['#ffd23f', '#fff8ec', '#ff8a3d'], spread: 120, size: 10 });
    flash('#fff8ec', 0.5);
    shake('big');
    buzz(80);
  };

  /** A shot before the draw kicks up dust somewhere near the opponent's boots. */
  const dustPuff = () => {
    // eslint-disable-next-line sonarjs/pseudo-random -- only where the stray bullet lands
    const x = 70 + Math.random() * 60;
    // eslint-disable-next-line sonarjs/pseudo-random -- only where the stray bullet lands
    const y = 262 + Math.random() * 18;
    // The wrapper places it, so the puff's own CSS animation can scale it from its middle.
    const puff = svgEl('g', { transform: `translate(${x.toFixed(1)} ${y.toFixed(1)})` });
    puff.append(svgEl('circle', { r: 7, class: 'qd-puff' }));
    puffs.append(puff);
    later(() => puff.remove(), 600);
  };

  const flinch = (event: PointerEvent, at: number) => {
    flinches += 1;
    jamUntil = at + JAM_MS;
    cueResetAt = at + CUE_RESET_MS;
    gun.classList.add('jam');
    fireGun(false);
    dustPuff();
    setCue('Flinched!', 'bad');
    replay(cue, 'jolt');
    floatText(event.clientX, event.clientY, '+0.5s', 'bad');
    shake('small');
    sound.bad();
    buzz([40, 30, 40]);
    ctx.event('flinch', flinches);
    ctx.report(QUICKDRAW_NO_SHOT, false, undefined, { flinches });
  };

  const showTime = (text: string, good: boolean) => {
    time.textContent = text;
    time.className = `qd-time ${good ? 'good' : 'bad'}`;
    replay(time, 'slam');
  };

  const win = () => {
    wrap.classList.add('won');
    setCue('Got him!', 'good');
    later(() => {
      const [x, y] = centerOf(foe);
      burst(x, y, { count: 34, spread: 220 });
      sound.good();
      sound.streak(5);
    }, 220);
  };

  const shoot = (at: number) => {
    done = true;
    const reactionMs = Math.round(at - drawTime);
    const score = quickdrawScore(reactionMs, flinches);
    ctx.report(score, true, undefined, { flinches });
    ctx.event('bang', reactionMs);
    fireGun(true);
    const good = score <= ctx.threshold;
    showTime(`${score.toFixed(2)}s`, good);
    let note = '';
    if (flinches === 1) note = 'with 1 flinch';
    else if (flinches > 1) note = `with ${flinches} flinches`;
    verdict.textContent = note;
    if (good) {
      win();
      return;
    }
    if (!foeFired) foeFires();
    setCue('Too slow!', 'bad');
    wrap.classList.add('lost');
  };

  /** Time's up with no shot fired after the draw. */
  const timeUp = () => {
    done = true;
    ctx.report(QUICKDRAW_NO_SHOT, true, undefined, { flinches });
    if (!foeFired) foeFires();
    setCue('Too slow!', 'bad');
    showTime('No shot', false);
    wrap.classList.add('lost');
    sound.bad();
  };

  const onTap = (event: PointerEvent) => {
    event.preventDefault();
    const at = ctx.now();
    if (done || at < ctx.startsAt || at >= ctx.endsAt || at < jamUntil) return;
    if (at < drawTime) {
      flinch(event, at);
      return;
    }
    if (!drawn) showDraw();
    shoot(at);
  };

  const stop = everyFrame(() => {
    const at = ctx.now();
    if (done || at < ctx.startsAt) return;
    if (jamUntil && at >= jamUntil) {
      jamUntil = 0;
      gun.classList.remove('jam');
    }
    if (drawn) {
      if (!foeFired && at >= foeFiresAt) foeFires();
    } else {
      beforeDraw(at);
    }
    if (at >= ctx.endsAt) timeUp();
  });

  wrap.addEventListener('pointerdown', onTap);
  ctx.report(QUICKDRAW_NO_SHOT, false);

  return {
    destroy() {
      stop();
      for (const timer of timers) clearTimeout(timer);
    },
  };
}
