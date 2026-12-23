/* Gauntlet's sound: synthesised effects and a little chiptune band. No audio files. */

/** What the big screen plays: music and effects, effects only, or nothing. Phones never play music. */
export type AudioMode = 'all' | 'sfx' | 'off';
const MODE_KEY = 'gauntlet.audio';
const MUSIC_VOLUME = 0.32;

const hz = (midi: number) => 440 * 2 ** ((midi - 69) / 12);

interface ToneOptions {
  type?: OscillatorType;
  volume?: number;
  at?: number;
  slide?: number;
  /** A low-pass filter's cutoff, for softer tones such as the bass. */
  cutoff?: number;
  bus?: 'sfx' | 'music';
}

interface NoiseOptions {
  volume?: number;
  at?: number;
  filter?: BiquadFilterType;
  freq?: number;
  /** The filter frequency to sweep to, for whooshes. */
  sweep?: number;
  /** Fade in over the whole sound instead of hitting at once, for swells. */
  swell?: boolean;
  bus?: 'sfx' | 'music';
}

function readMode(): AudioMode {
  try {
    const saved = localStorage.getItem(MODE_KEY);
    return saved === 'sfx' || saved === 'off' ? saved : 'all';
  } catch {
    return 'all';
  }
}

export class Audio {
  context?: AudioContext;
  private sfxBus?: GainNode;
  private musicBus?: GainNode;
  private noise?: AudioBuffer;
  mode: AudioMode = readMode();

  /** Starts sound. Browsers only allow it from a tap, click or key press. */
  unlock(): void {
    if (!this.context) {
      const context = new AudioContext();
      const compressor = context.createDynamicsCompressor();
      compressor.threshold.value = -16;
      compressor.ratio.value = 5;
      const master = context.createGain();
      master.gain.value = 0.95;
      compressor.connect(master).connect(context.destination);
      this.sfxBus = context.createGain();
      this.sfxBus.gain.value = 0.9;
      this.sfxBus.connect(compressor);
      this.musicBus = context.createGain();
      this.musicBus.gain.value = this.mode === 'all' ? MUSIC_VOLUME : 0;
      this.musicBus.connect(compressor);
      const noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
      const samples = noise.getChannelData(0);
      let seed = 1;
      for (let index = 0; index < samples.length; index += 1) {
        seed = (seed * 16_807) % 2_147_483_647;
        samples[index] = (seed / 2_147_483_647) * 2 - 1;
      }
      this.noise = noise;
      this.context = context;
    }
    // iOS also has 'interrupted' (after a call or locking the phone), which resume() recovers from too.
    if (this.context.state !== 'running') {
      this.context.resume().catch(() => {
        // Not allowed yet; the next tap tries again.
      });
      // Older iOS only lets sound out once something has played inside the tap itself.
      const primer = this.context.createBufferSource();
      primer.buffer = this.context.createBuffer(1, 1, 22_050);
      primer.connect(this.context.destination);
      primer.start(0);
    }
  }

  get running(): boolean {
    return this.context?.state === 'running';
  }

  get muted(): boolean {
    return this.mode === 'off';
  }

  setMuted(muted: boolean): void {
    this.setMode(muted ? 'off' : 'all');
  }

  setMode(mode: AudioMode): void {
    this.mode = mode;
    try {
      localStorage.setItem(MODE_KEY, mode);
    } catch {
      // Storage unavailable; the choice just isn't remembered.
    }
    if (this.context && this.musicBus) {
      this.musicBus.gain.setTargetAtTime(
        mode === 'all' ? MUSIC_VOLUME : 0,
        this.context.currentTime,
        0.1
      );
    }
  }

  private ready(bus: 'sfx' | 'music'): boolean {
    if (!this.running || this.mode === 'off') return false;
    return bus === 'sfx' || this.mode === 'all';
  }

  tone(freq: number, seconds: number, options: ToneOptions = {}): void {
    const { type = 'square', volume = 0.22, at = 0, slide = 0, cutoff, bus = 'sfx' } = options;
    if (!this.ready(bus) || !this.context) return;
    const context = this.context;
    const start = Math.max(context.currentTime, at || context.currentTime + 0.001);
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(freq, start);
    if (slide)
      oscillator.frequency.exponentialRampToValueAtTime(
        Math.max(30, freq * slide),
        start + seconds
      );
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + 0.006);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
    let node: AudioNode = oscillator;
    if (cutoff) {
      const filter = context.createBiquadFilter();
      filter.type = 'lowpass';
      filter.frequency.value = cutoff;
      node = node.connect(filter);
    }
    node.connect(gain).connect(bus === 'sfx' ? this.sfxBus! : this.musicBus!);
    oscillator.start(start);
    oscillator.stop(start + seconds + 0.03);
  }

  noiseHit(seconds: number, options: NoiseOptions = {}): void {
    const {
      volume = 0.3,
      at = 0,
      filter = 'highpass',
      freq = 1000,
      sweep,
      swell,
      bus = 'sfx',
    } = options;
    if (!this.ready(bus) || !this.context || !this.noise) return;
    const context = this.context;
    const start = Math.max(context.currentTime, at || context.currentTime + 0.001);
    const source = context.createBufferSource();
    source.buffer = this.noise;
    const shaper = context.createBiquadFilter();
    shaper.type = filter;
    shaper.frequency.setValueAtTime(freq, start);
    if (sweep) shaper.frequency.exponentialRampToValueAtTime(sweep, start + seconds);
    const gain = context.createGain();
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(volume, start + (swell ? seconds * 0.8 : 0.004));
    gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
    source
      .connect(shaper)
      .connect(gain)
      .connect(bus === 'sfx' ? this.sfxBus! : this.musicBus!);
    // eslint-disable-next-line sonarjs/pseudo-random -- only where in the noise each hit starts
    source.start(start, Math.random() * 0.5);
    source.stop(start + seconds + 0.03);
  }

  /** Seconds on the audio clock, for scheduling. */
  get time(): number {
    return this.context?.currentTime ?? 0;
  }

  // ------------------------------------------------------------ effects

  blip(step = 0): void {
    this.tone(520 * 2 ** (step / 12), 0.08);
  }

  good(): void {
    this.tone(660, 0.09);
    this.tone(990, 0.16, { at: this.time + 0.07 });
  }

  bad(): void {
    this.tone(170, 0.28, { type: 'sawtooth', volume: 0.2, slide: 0.5 });
  }

  /** A wet squish: pitched high enough to carry on a phone speaker. */
  splat(): void {
    this.noiseHit(0.14, { filter: 'lowpass', freq: 3200, sweep: 300, volume: 0.45 });
    this.tone(760, 0.12, { type: 'triangle', volume: 0.32, slide: 0.3 });
    this.tone(320, 0.1, { type: 'triangle', volume: 0.3, slide: 0.25 });
  }

  /** A mallet bonking a mole on the head: a hollow knock with a squeak. */
  bonk(): void {
    this.tone(520, 0.09, { type: 'square', volume: 0.18, slide: 0.55 });
    this.noiseHit(0.05, { filter: 'bandpass', freq: 1800, volume: 0.3 });
    this.tone(1400, 0.08, { type: 'triangle', volume: 0.14, at: this.time + 0.05, slide: 1.4 });
  }

  /** A swing at nothing. */
  whiff(): void {
    this.noiseHit(0.12, { filter: 'bandpass', freq: 900, sweep: 2600, volume: 0.14 });
  }

  /** A candy landing in a glass jar: a clink that rises as the jar fills (`fill` from 0 to 1). */
  candyDrop(fill = 0): void {
    const pitch = 1100 + Math.min(1, fill) * 900;
    this.tone(pitch, 0.07, { type: 'triangle', volume: 0.3 });
    this.tone(pitch * 2.76, 0.04, { type: 'sine', volume: 0.1 });
    this.noiseHit(0.03, { filter: 'bandpass', freq: 3500, volume: 0.18 });
  }

  /** A stopwatch button: a sharp double click. */
  click(): void {
    this.noiseHit(0.025, { freq: 5000, volume: 0.35 });
    this.tone(2200, 0.03, { volume: 0.12 });
    this.tone(1500, 0.025, { volume: 0.1, at: this.time + 0.045 });
  }

  /** A blade slicing through. */
  snip(): void {
    this.noiseHit(0.18, { freq: 3000, sweep: 9000, volume: 0.25 });
    this.tone(1800, 0.2, { type: 'sine', volume: 0.12, slide: 1.4 });
  }

  clank(): void {
    this.tone(1180, 0.09, { volume: 0.14 });
    this.tone(1730, 0.07, { volume: 0.1 });
    this.noiseHit(0.05, { freq: 4000, volume: 0.2 });
  }

  crack(): void {
    this.noiseHit(0.18, { filter: 'bandpass', freq: 2500, sweep: 400, volume: 0.45 });
    this.tone(240, 0.2, { type: 'triangle', volume: 0.35, slide: 0.4 });
  }

  tick(): void {
    this.tone(1300, 0.05, { volume: 0.16 });
  }

  go(): void {
    for (const [index, note] of [440, 660, 880, 1320].entries()) {
      this.tone(note, index === 3 ? 0.35 : 0.09, { at: this.time + index * 0.07, volume: 0.22 });
    }
    this.noiseHit(0.35, { freq: 3000, volume: 0.15 });
  }

  slam(): void {
    this.tone(90, 0.5, { type: 'sine', volume: 0.7, slide: 0.45 });
    this.tone(110, 0.4, { type: 'sawtooth', volume: 0.16, slide: 0.5 });
    this.noiseHit(0.3, { filter: 'lowpass', freq: 900, volume: 0.35 });
  }

  whoosh(): void {
    this.noiseHit(0.7, { filter: 'bandpass', freq: 300, sweep: 5000, volume: 0.4, swell: true });
  }

  thud(): void {
    this.tone(70, 0.18, { type: 'sine', volume: 0.6, slide: 0.6 });
  }

  boom(): void {
    this.tone(55, 0.9, { type: 'sine', volume: 0.9, slide: 0.4 });
    this.noiseHit(0.6, { filter: 'lowpass', freq: 1200, sweep: 120, volume: 0.6 });
  }

  heartbreak(): void {
    this.tone(620, 0.12, { type: 'triangle', volume: 0.35, slide: 0.5 });
    this.noiseHit(0.12, { filter: 'bandpass', freq: 3000, volume: 0.3, at: this.time + 0.05 });
    this.tone(260, 0.45, { type: 'sawtooth', volume: 0.14, at: this.time + 0.12, slide: 0.45 });
  }

  freeze(): void {
    for (let index = 0; index < 4; index += 1) {
      this.tone(2400 + index * 380, 0.12, {
        type: 'triangle',
        volume: 0.12,
        at: this.time + index * 0.03,
      });
    }
    this.noiseHit(0.2, { freq: 6000, volume: 0.2 });
  }

  meow(): void {
    this.tone(500, 0.32, { type: 'triangle', volume: 0.3, slide: 1.6 });
    this.tone(800, 0.25, { type: 'triangle', volume: 0.2, at: this.time + 0.18, slide: 0.55 });
  }

  plink(step = 0): void {
    this.tone(900 + step * 40, 0.07, { type: 'triangle', volume: 0.25 });
  }

  spill(): void {
    this.tone(300, 0.35, { type: 'sawtooth', volume: 0.22, slide: 0.3 });
    this.noiseHit(0.2, { filter: 'lowpass', freq: 1500, volume: 0.3 });
  }

  /** A rising run of notes, longer for bigger streaks. */
  streak(size = 3): void {
    for (let index = 0; index < size; index += 1) {
      this.tone(hz(72 + [0, 4, 7, 12, 16, 19][index % 6]), 0.1, {
        at: this.time + index * 0.05,
        volume: 0.18,
      });
    }
  }

  chord(notes = [60, 64, 67, 72]): void {
    for (const note of notes) this.tone(hz(note), 0.4, { type: 'triangle', volume: 0.16 });
  }

  fanfare(): void {
    for (const [index, note] of [60, 64, 67, 72, 76, 79, 84].entries()) {
      this.tone(hz(note), index === 6 ? 0.7 : 0.12, { at: this.time + index * 0.08, volume: 0.2 });
    }
  }

  cheer(): void {
    this.noiseHit(1.6, { filter: 'bandpass', freq: 1400, volume: 0.35, swell: true });
    this.noiseHit(1.2, { filter: 'bandpass', freq: 2600, volume: 0.2, at: this.time + 0.4 });
  }
}

// ---------------------------------------------------------------- music

export type Mood = 'silent' | 'lobby' | 'intro' | 'play' | 'urgent' | 'results' | 'winner';

interface Groove {
  bpm: number;
  chords: number[][];
  bass: 'none' | 'pulse' | 'octave';
  arp: 'none' | 'eighth' | 'sixteenth';
  kick: boolean;
  snare: boolean;
  hats: 'none' | 'eighth' | 'sixteenth';
  lead: boolean;
}

// A minor: Am F C G. C major: C G Am F. As MIDI note numbers.
const MINOR = [
  [57, 60, 64],
  [53, 57, 60],
  [48, 52, 55],
  [55, 59, 62],
];
const MAJOR = [
  [60, 64, 67],
  [55, 59, 62],
  [57, 60, 64],
  [53, 57, 60],
];

const quiet = {
  bass: 'none',
  arp: 'none',
  kick: false,
  snare: false,
  hats: 'none',
  lead: false,
} as const;

/** Each mood's groove. `speed` (the round number) makes play faster as the match goes on. */
function groove(mood: Exclude<Mood, 'silent'>, speed: number): Groove {
  const playBpm = Math.min(178, 138 + speed * 3);
  switch (mood) {
    case 'lobby': {
      return {
        ...quiet,
        bpm: 104,
        chords: MAJOR,
        bass: 'pulse',
        arp: 'eighth',
        kick: true,
        hats: 'eighth',
      };
    }
    case 'intro': {
      return { ...quiet, bpm: playBpm, chords: MINOR, kick: true, hats: 'sixteenth', snare: true };
    }
    case 'play': {
      return {
        bpm: playBpm,
        chords: MINOR,
        bass: 'octave',
        arp: 'sixteenth',
        kick: true,
        snare: true,
        hats: 'eighth',
        lead: false,
      };
    }
    case 'urgent': {
      return {
        bpm: playBpm + 22,
        chords: MINOR,
        bass: 'octave',
        arp: 'sixteenth',
        kick: true,
        snare: true,
        hats: 'sixteenth',
        lead: false,
      };
    }
    case 'results': {
      return { ...quiet, bpm: 96, chords: MINOR, bass: 'pulse', arp: 'eighth' };
    }
    case 'winner': {
      return {
        bpm: 132,
        chords: MAJOR,
        bass: 'octave',
        arp: 'sixteenth',
        kick: true,
        snare: true,
        hats: 'eighth',
        lead: true,
      };
    }
  }
}

const LEAD = [12, 7, 4, 7, 12, 14, 16, 14];

/**
 * A tiny step sequencer: bass, arpeggio, drums and (for the winner) a lead, scheduled a moment ahead
 * on the audio clock so it stays in time. Changing mood keeps the beat going, so it never stutters.
 */
export class Music {
  private mood: Mood = 'silent';
  private speed = 0;
  private step = 0;
  private nextAt = 0;
  private timer = 0;

  constructor(private readonly audio: Audio) {}

  set(mood: Mood, speed = 0): void {
    if (mood === this.mood && speed === this.speed) return;
    this.mood = mood;
    this.speed = speed;
    clearInterval(this.timer);
    if (mood !== 'silent') this.timer = setInterval(() => this.schedule(), 25) as unknown as number;
  }

  private schedule(): void {
    if (this.mood === 'silent' || !this.audio.running) return;
    const now = this.audio.time;
    if (this.nextAt < now) this.nextAt = now + 0.05;
    const spec = groove(this.mood, this.speed);
    const sixteenth = 60 / spec.bpm / 4;
    while (this.nextAt < now + 0.15) {
      this.play(spec, this.step, this.nextAt, sixteenth);
      this.nextAt += sixteenth;
      this.step += 1;
    }
  }

  private play(spec: Groove, step: number, at: number, sixteenth: number): void {
    this.drums(spec, step % 16, at);
    this.tones(spec, step, at, sixteenth);
  }

  private drums(spec: Groove, beat: number, at: number): void {
    const audio = this.audio;
    if (spec.kick && beat % 4 === 0) {
      audio.tone(150, 0.16, { type: 'sine', volume: 0.9, slide: 0.3, at, bus: 'music' });
    }
    if (spec.snare && beat % 8 === 4) {
      audio.noiseHit(0.14, { freq: 1800, volume: 0.45, at, bus: 'music' });
      audio.tone(190, 0.08, { type: 'triangle', volume: 0.3, at, bus: 'music' });
    }
    const hat = spec.hats === 'sixteenth' || (spec.hats === 'eighth' && beat % 2 === 0);
    if (hat) {
      const volume = beat % 4 === 2 ? 0.22 : 0.12;
      audio.noiseHit(0.035, { freq: 8000, volume, at, bus: 'music' });
    }
  }

  private tones(spec: Groove, step: number, at: number, sixteenth: number): void {
    const audio = this.audio;
    const beat = step % 16;
    const chord = spec.chords[Math.floor(step / 16) % spec.chords.length];
    const root = chord[0] - 24;
    const music = { at, bus: 'music' } as const;
    if (spec.bass === 'pulse' && beat % 4 === 0) {
      audio.tone(hz(root), sixteenth * 3.5, {
        type: 'sawtooth',
        volume: 0.5,
        cutoff: 500,
        ...music,
      });
    }
    if (spec.bass === 'octave' && beat % 2 === 0) {
      const note = beat % 4 === 0 ? root : root + 12;
      audio.tone(hz(note), sixteenth * 1.8, {
        type: 'sawtooth',
        volume: 0.45,
        cutoff: 700,
        ...music,
      });
    }
    const arpStep = spec.arp === 'sixteenth' ? step : step / 2;
    if (spec.arp !== 'none' && Number.isInteger(arpStep)) {
      const note = chord[arpStep % 3] + 12 * (Math.floor(arpStep / 3) % 2);
      audio.tone(hz(note), sixteenth * 0.9, {
        type: 'square',
        volume: 0.07,
        cutoff: 3000,
        ...music,
      });
    }
    if (spec.lead && beat % 2 === 0) {
      const note = chord[0] + LEAD[(beat / 2 + Math.floor(step / 16) * 3) % LEAD.length];
      audio.tone(hz(note), sixteenth * 1.7, { type: 'triangle', volume: 0.12, ...music });
    }
  }
}

export const sound = new Audio();
export const music = new Music(sound);
