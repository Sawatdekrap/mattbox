/*
 * The landing page's sound, all synthesised: the Mattbox's crank clatters as it winds, the lid clacks
 * shut, and the box pops and boings when it springs open. No audio files.
 */

const MUTED_KEY = 'mattbox:muted';
const WHIRR_VOLUME = 0.3;
/** How fast the shutter's slats tick past while the crank winds, and how long each one rings. */
const SLATS_PER_SECOND = 17;
const SLAT_DECAY = 0.045;
/** How far ahead the slats are scheduled, in seconds, so a busy page doesn't make them stutter. */
const LOOKAHEAD = 0.15;

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

export class LandingAudio {
  private context?: AudioContext;
  private out?: GainNode;
  private noise?: AudioBuffer;
  private whirr?: Whirr;
  muted = readMuted();

  /** Starts sound. Browsers only allow it from a tap, click or key press. */
  unlock(): void {
    if (!this.context) {
      const context = new AudioContext();
      const compressor = context.createDynamicsCompressor();
      compressor.threshold.value = -18;
      compressor.ratio.value = 4;
      this.out = context.createGain();
      this.out.gain.value = 0.8;
      this.out.connect(compressor).connect(context.destination);
      const noise = context.createBuffer(1, context.sampleRate / 2, context.sampleRate);
      const samples = noise.getChannelData(0);
      let seed = 7;
      for (let index = 0; index < samples.length; index += 1) {
        seed = (seed * 16_807) % 2_147_483_647;
        samples[index] = (seed / 2_147_483_647) * 2 - 1;
      }
      this.noise = noise;
      this.context = context;
    }
    if (this.context.state !== 'running') {
      this.context.resume().catch(() => {
        // Not allowed yet; the next tap tries again.
      });
    }
  }

  /** Sound is allowed and running (not whether it's muted). */
  get running(): boolean {
    return this.context?.state === 'running';
  }

  setMuted(muted: boolean): void {
    this.muted = muted;
    if (muted) this.stopWhirr();
    try {
      localStorage.setItem(MUTED_KEY, muted ? '1' : '0');
    } catch {
      // Storage unavailable; the choice just isn't remembered.
    }
  }

  // ------------------------------------------------------------ effects

  /**
   * The crank winding: a rolling-shutter clatter. Wooden slats tick past at a steady, slightly
   * uneven rate over a low rumble that rolls. Nothing rises in pitch. It runs until stopWhirr.
   */
  startWhirr(): void {
    if (!this.ready || !this.context || !this.out || !this.noise) return;
    if (this.whirr) return;
    const context = this.context;
    const noise = this.noise;
    const now = context.currentTime;

    const level = context.createGain();
    level.gain.setValueAtTime(0.0001, now);
    level.gain.exponentialRampToValueAtTime(WHIRR_VOLUME, now + 0.06);
    level.connect(this.out);

    // The rumble: low noise, swelling and easing like something rolling over.
    const rumble = context.createBufferSource();
    rumble.buffer = noise;
    rumble.loop = true;
    const rumbleTone = context.createBiquadFilter();
    rumbleTone.type = 'lowpass';
    rumbleTone.frequency.value = 240;
    rumbleTone.Q.value = 0.7;
    const rumbleLevel = context.createGain();
    rumbleLevel.gain.value = 0.55;
    const roll = context.createOscillator();
    roll.frequency.value = 6.5;
    const rollDepth = context.createGain();
    rollDepth.gain.value = 0.25;
    roll.connect(rollDepth).connect(rumbleLevel.gain);
    rumble.connect(rumbleTone).connect(rumbleLevel).connect(level);
    rumble.start(now, random() * noise.duration);
    roll.start(now);

    // The slats: each a short knock of filtered noise, scheduled a little ahead of time. Every
    // fourth lands a touch harder, like the seam of a shutter going past.
    let next = now + 0.02;
    let slat = 0;
    const knock = (at: number, loud: number) => {
      const source = context.createBufferSource();
      source.buffer = noise;
      const tone = context.createBiquadFilter();
      tone.type = 'bandpass';
      tone.frequency.value = 650 + random() * 650;
      tone.Q.value = 1.1;
      const gain = context.createGain();
      gain.gain.setValueAtTime(0.0001, at);
      gain.gain.exponentialRampToValueAtTime(loud, at + 0.002);
      gain.gain.exponentialRampToValueAtTime(0.0001, at + SLAT_DECAY);
      source.connect(tone).connect(gain).connect(level);
      source.start(at, random() * (noise.duration - 0.1));
      source.stop(at + SLAT_DECAY + 0.01);
    };
    const schedule = () => {
      while (next < context.currentTime + LOOKAHEAD) {
        knock(next, (slat % 4 === 0 ? 1 : 0.6) * (0.75 + random() * 0.25));
        slat += 1;
        next += (1 / SLATS_PER_SECOND) * (0.85 + random() * 0.3);
      }
    };
    schedule();
    const timer = setInterval(schedule, 40);

    this.whirr = {
      stop: at => {
        clearInterval(timer);
        level.gain.cancelScheduledValues(at);
        level.gain.setValueAtTime(Math.max(level.gain.value, 0.0001), at);
        level.gain.exponentialRampToValueAtTime(0.0001, at + 0.12);
        rumble.stop(at + 0.15);
        roll.stop(at + 0.15);
        setTimeout(() => level.disconnect(), 400);
      },
    };
  }

  stopWhirr(): void {
    if (!this.whirr || !this.context) return;
    this.whirr.stop(this.context.currentTime);
    this.whirr = undefined;
  }

  /** The lid shutting on a box that was open. */
  slam(): void {
    this.noiseHit(0.07, { volume: 0.22, filter: 'lowpass', freq: 900 });
    this.tone(150, 0.08, { type: 'triangle', volume: 0.2, slide: 0.6 });
  }

  /** The box springing open: a pop, the spring's boing, and a sparkle as the pieces fly out. */
  pop(): void {
    const now = this.now;
    this.noiseHit(0.12, { volume: 0.32, filter: 'bandpass', freq: 1400, sweep: 300 });
    this.tone(150, 0.16, { type: 'sine', volume: 0.45, slide: 0.4 });
    this.boing(now + 0.07);
    [0, 4, 7, 12, 16].forEach((step, i) =>
      this.tone(hz(84 + step), 0.18, { type: 'triangle', volume: 0.05, at: now + 0.24 + i * 0.05 })
    );
  }

  // ------------------------------------------------------------ building blocks

  private get now(): number {
    return this.context?.currentTime ?? 0;
  }

  private get ready(): boolean {
    return !this.muted && this.running;
  }

  /** A spring: a quick rise, a wobbling fall. */
  private boing(at: number): void {
    if (!this.ready || !this.context || !this.out) return;
    const context = this.context;
    const osc = context.createOscillator();
    const wobble = context.createOscillator();
    const depth = context.createGain();
    const gain = context.createGain();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(170, at);
    osc.frequency.linearRampToValueAtTime(480, at + 0.1);
    osc.frequency.exponentialRampToValueAtTime(240, at + 0.6);
    wobble.frequency.value = 13;
    depth.gain.setValueAtTime(45, at);
    depth.gain.exponentialRampToValueAtTime(2, at + 0.6);
    wobble.connect(depth).connect(osc.frequency);
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(0.3, at + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + 0.65);
    osc.connect(gain).connect(this.out);
    osc.start(at);
    wobble.start(at);
    osc.stop(at + 0.7);
    wobble.stop(at + 0.7);
  }

  private tone(
    freq: number,
    seconds: number,
    { type = 'sine', volume = 0.2, at = 0, slide = 0 }: ToneOptions = {}
  ): void {
    if (!this.ready || !this.context || !this.out) return;
    const start = Math.max(this.context.currentTime, at || this.context.currentTime + 0.001);
    const osc = this.context.createOscillator();
    const gain = this.context.createGain();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, start);
    if (slide)
      osc.frequency.exponentialRampToValueAtTime(Math.max(30, freq * slide), start + seconds);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
    osc.connect(gain).connect(this.out);
    osc.start(start);
    osc.stop(start + seconds + 0.03);
  }

  private noiseHit(
    seconds: number,
    { volume = 0.2, filter = 'highpass', freq = 1000, sweep }: NoiseOptions = {}
  ): void {
    if (!this.ready || !this.context || !this.out || !this.noise) return;
    const start = this.context.currentTime + 0.001;
    const source = this.context.createBufferSource();
    source.buffer = this.noise;
    const shaper = this.context.createBiquadFilter();
    shaper.type = filter;
    shaper.frequency.setValueAtTime(freq, start);
    if (sweep) shaper.frequency.exponentialRampToValueAtTime(sweep, start + seconds);
    const gain = this.context.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.003);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
    source.connect(shaper).connect(gain).connect(this.out);
    source.start(start);
    source.stop(start + seconds + 0.02);
  }
}

interface Whirr {
  stop(at: number): void;
}

/** Variety for the slats' knocks; nothing depends on it. */
function random(): number {
  // eslint-disable-next-line sonarjs/pseudo-random -- sound variety only
  return Math.random();
}

interface ToneOptions {
  type?: OscillatorType;
  volume?: number;
  /** When to start, on the audio clock. Default: now. */
  at?: number;
  /** Glide to this multiple of the frequency by the end. */
  slide?: number;
}

interface NoiseOptions {
  volume?: number;
  filter?: BiquadFilterType;
  freq?: number;
  /** Sweep the filter to this frequency by the end. */
  sweep?: number;
}

function readMuted(): boolean {
  try {
    return localStorage.getItem(MUTED_KEY) === '1';
  } catch {
    return false;
  }
}
