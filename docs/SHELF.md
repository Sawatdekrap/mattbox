# On the shelf

Ideas we tried far enough to know they could work, then put away. Each entry says what the idea is,
how far it got, what it would take to pick back up and what's still undecided. Nothing here is in
the build. Prototypes are deleted once they're written up, so each entry holds what you'd need to
rebuild one.

To add an idea, copy the template at the bottom.

| Idea                          | Shelved     | Status                                            |
| ----------------------------- | ----------- | ------------------------------------------------- |
| [Mad libs rap](#mad-libs-rap) | 24 Dec 2026 | Prototype worked in Chrome on a Mac, then deleted |

---

## Mad libs rap

The room fills in the blanks of a rap, then the big screen raps it over a beat in a computer voice,
with the lyrics lit line by line. Without the voice, the room raps it karaoke-style.

**Why it's shelved:** parked rather than rejected. The one real blocker is a decision: the voice is
a 92 MB model downloaded from Hugging Face, which breaks the "no asset files" rule in
[STYLE.md](STYLE.md) and needs internet the first time.

### How it would play

1. **Fill in.** The big screen deals a rap template with typed blanks ("A food", "Famous person",
   "Verb ending in -ing", "Rhymes with 'head'"). The blanks are spread across the phones, so
   everyone writes a few without seeing the lines they belong in. Classic mad libs.
2. **The studio.** While the big screen generates the voice (about 90 seconds for 8 lines on a
   laptop's CPU), it fills the wait. Possible fillers: a reveal of who wrote what, a vote, or a
   countdown in a recording-studio theme. Each line can be generated as soon as its blanks are
   in, so most of the work happens during filling in.
3. **The drop.** Two bars of beat with a hype man ("Uh!", "Yeah, here we go!"), then the rap, one
   line per bar, then "Peace!". The current line lights up, with the players' words picked out.
4. **Rhyme bonus (optional).** Blanks meant to rhyme are checked against the fixed word, using the
   voice's phonemes (see below), and score "Rhymes", "Nearly rhymes" or "Doesn't rhyme".

Variants: each player gets their own verse and the room votes, or a rap battle between two teams'
versions of one template.

**Without the voice** (the host declines the download, or it fails), the same beat plays with the
lyrics on the big screen: a "Get ready…" bar, a 4-3-2-1 count-in, then the lit line moves on every
bar and the room raps it. This mode needs no download at all.

It works from 1 player and takes up to 24. With more players there are more blanks per template,
or more verses.

### Choosing a voice: what we tried

Every engine runs in the big screen's tab, with no server.

| Engine                              | Size             | Verdict                                                                                                                                                                                                                                              |
| ----------------------------------- | ---------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Web Speech API (`speechSynthesis`)  | Built in         | Unusable here. The voices are whatever the OS and browser have, so they differ between machines. The audio can't go through Web Audio, so it can't be timed to a beat or mixed. There's no SSML. Chrome cuts off its online voices after about 15 s. |
| SAM (`sam-js` 0.3.1)                | About 20 KB      | Fun 1982 robot, renders in milliseconds, but too crude to rap with.                                                                                                                                                                                  |
| eSpeak (`mespeak` 2.0.2)            | About 5 MB       | Robotic. Its spelling-to-sound rules handle any made-up word, and it takes exact phonemes. GPL, and the npm package needs bundling for browsers.                                                                                                     |
| **Kokoro 82M** (`kokoro-js` 1.2.1)  | 92 MB on the CPU | **The only one good enough.** A natural neural voice with 28 voices, a speed setting, and raw samples we can time and mix. Apache-2.0.                                                                                                               |
| Piper (`@diffusionstudio/vits-web`) | 20–75 MB a voice | Not tried. Usually much faster than Kokoro on the CPU, with lower quality. The fallback if Kokoro is too slow.                                                                                                                                       |

**Misspellings and made-up words** are fine in Kokoro. It turns spelling into sounds with eSpeak-NG's
rules, so anything gets a plausible pronunciation. "Teh qwick brown focks" came out as
`tˈeɪ kjˈuːwˈɪk bɹˈaʊn fˈɑːks` ("tay kyoo-wick"). Lowercase helps: the Web Speech voices tend to spell
all-caps words letter by letter.

### Kokoro in the browser

- **Library:** `https://cdn.jsdelivr.net/npm/kokoro-js@1.2.1/dist/kokoro.web.js` is a self-contained
  ES module (it bundles transformers.js 3.x and onnxruntime-web).
- **Model:** `onnx-community/Kokoro-82M-v1.0-ONNX` on Hugging Face.
  - CPU: `dtype: 'q8'`, `device: 'wasm'`. File `onnx/model_quantized.onnx`, 92.4 MB.
  - GPU: `dtype: 'fp32'`, `device: 'webgpu'`. File `onnx/model.onnx`, about 326 MB. Not tested.
  - Each voice is a 0.5 MB `.bin`, fetched the first time that voice is used.
- **Output:** 24 kHz mono `Float32Array`, along with the phonemes for each sentence.
- **Speed on a Mac laptop, CPU:**
  - Loading from cache: 0.7 s, plus about 7 s for the first download.
  - Each line: roughly 10 s, about 3× slower than playback.
  - 8 lines including fitting passes: 88 s.
- **Run it in a Web Worker.** On the main thread, the tab freezes for the whole generation, which
  would also stall the beat and the big screen's animation. A module worker can `import()` the
  library from the CDN.
- **Bug in 1.2.1:** passing `stream()` a plain string never finishes, because it doesn't close the
  sentence splitter it makes. The last sentence never comes out. Pass a closed one instead:

```js
// In the worker
const { KokoroTTS, TextSplitterStream } = await import(LIB);
const tts = await KokoroTTS.from_pretrained('onnx-community/Kokoro-82M-v1.0-ONNX', {
  dtype: 'q8',
  device: 'wasm',
  progress_callback: p => postMessage({ type: 'progress', ...p }), // p.file, p.loaded, p.total
});

const split = new TextSplitterStream();
split.push(text);
split.close();
for await (const { phonemes, audio } of tts.stream(split, { voice: 'am_puck', speed })) {
  // audio.audio is a Float32Array, audio.sampling_rate is 24000
}
```

#### Asking before downloading

transformers.js keeps the model in Cache Storage, so the big screen can check for it before
anything downloads:

- **Model files:** cache `transformers-cache`, keyed by their full Hugging Face URLs, such as
  `…/Kokoro-82M-v1.0-ONNX/resolve/main/onnx/model_quantized.onnx`.
- **Voice files:** cache `kokoro-voices`.

```js
async function voiceDownloaded(file = 'onnx/model_quantized.onnx') {
  try {
    const keys = await (await caches.open('transformers-cache')).keys();
    return keys.some(r => r.url.includes('Kokoro-82M-v1.0-ONNX') && r.url.endsWith(file));
  } catch {
    return false;
  }
}
```

Depending on the answer:

- **Found:** load it from the cache without asking.
- **Not found:** ask: "No rapper's voice on this computer yet. Download it once? It's 92 MB, and
  this browser keeps it for next time." Offer that with "No thanks, we'll rap it ourselves".
- **On download:** call `navigator.storage.persist()`, so the browser is less likely to evict the
  model.
- **To forget the voice:** delete the matching entries from both caches.

The other things it downloads (the library and the ONNX runtime's WASM) come from jsDelivr and are
only held in the browser's ordinary HTTP cache.

### Fitting each line to the beat

No engine raps, but deadpan speech that lands on the beat reads as rapping, and it's funnier for
being stiff. Kokoro's `speed` option (higher is faster) is what makes the fitting possible:

1. **Generate the line at speed 1,** then trim the silence Kokoro leaves at each end. Cut wherever
   the samples stay under 0.012, keeping 20 ms of padding.
2. **Pick the bars.** One bar lasts `240 / bpm` seconds (2.73 s at 88 BPM). A line gets one bar if it
   fits at up to about 1.35×, otherwise two.
3. **Set the target** to 92% of those bars, which leaves a breath before the next line.
4. **Regenerate** at `speed = clamp(duration / target, 0.75, 1.45)`, rounded to 0.01. Skip this step
   when the speed would be within 4% of 1.
5. **Nudge once more if needed.** Duration doesn't scale exactly with speed, so if the result
   overruns the target by more than 6%, scale the speed again by `duration / target` and regenerate.
6. **Start each line on its downbeat,** 15 ms after the bar starts.

```js
const barLen = bpm => 240 / bpm;
async function fitLine(text, voice, bpm) {
  const bar = barLen(bpm);
  let r = trim(await gen(text, voice, 1)),
    speed = 1;
  const bars = r.dur <= bar * 0.92 * 1.35 ? 1 : 2,
    target = bars * bar * 0.92;
  speed = Math.min(1.45, Math.max(0.75, r.dur / target));
  if (Math.abs(speed - 1) > 0.04) {
    speed = Math.round(speed * 100) / 100;
    r = trim(await gen(text, voice, speed));
    if (r.dur > target * 1.06 && speed < 1.45) {
      speed = Math.min(1.45, Math.round(((speed * r.dur) / target) * 100) / 100);
      r = trim(await gen(text, voice, speed));
    }
  }
  return { ...r, bars, speed };
}
```

**Cache the results.** Key each generated line by `voice|speed|text`, so a replay or a changed blank
only regenerates the lines that changed.

In testing at 88 BPM, all 8 lines of the template fitted one bar. They filled 2.43–2.63 s of the
2.73 s bar, at speeds from 0.79× to 1.33×.

Speed changes how fast Kokoro talks without changing its pitch. Changing `playbackRate` on the
audio instead would make the voice squeaky or slow and deep.

#### The rest of the mix

All of it is scheduled up front against the `AudioContext` clock. A 20-bar song is a few hundred
events.

- **Song structure:** 2 bars of intro (ad-libs on beat 3 of each bar), the lines, then 2 bars of
  outro.
- **Lyric highlight:** a `requestAnimationFrame` loop compares `ctx.currentTime` to each line's
  start and end.
- **Stopping:** close the `AudioContext`, which drops everything scheduled at once.
- **Mix:** the voice and the beat each get a gain, then go into a `DynamicsCompressor` (threshold
  −14 dB, ratio 4).
- **Echo on the voice:** a dotted-eighth delay (`0.75 × 60 / bpm`), feedback 0.32 through a 2.4 kHz
  lowpass, 28% wet.

**The beat**, synthesised, at 88 BPM with 16 steps a bar and 12% swing on the off-sixteenths:

| Part        | Steps         | Sound                                                                    |
| ----------- | ------------- | ------------------------------------------------------------------------ |
| Kick        | 0, 7, 10      | Sine dropping 150 → 42 Hz in 0.13 s, 0.45 s decay                        |
| Snare       | 4, 12         | Noise through a 1.8 kHz bandpass, plus a triangle 200 → 150 Hz           |
| Hats        | Every 2nd     | Noise through an 8 kHz highpass, 40 ms. Open hat on step 14 (180 ms)     |
| Bass        | With the kick | Triangle on the chord's root, two octaves down, through a 400 Hz lowpass |
| Chord stabs | 0, 6          | Quiet sawtooth triads through a 1.5 kHz lowpass                          |

The chords loop Am, F, C, G, one bar each.

### Checking rhymes

Kokoro returns phonemes with stress marks, for example `hˈɛd` for "head" and `flˈæpi` for "flappy".
To compare two words:

1. Take the last word of each line's phonemes, with punctuation removed.
2. From each word, keep everything after its last primary stress mark (`ˈ`), drop any remaining
   stress or length marks, and start at the first vowel. That's the rhyme key.
3. Equal keys mean "Rhymes". The same leading vowel means "Nearly rhymes". Anything else is
   "Doesn't rhyme".

In testing, "shy" rhymed with "cry", "do" with "shoe", and "flappy" didn't rhyme with "head".

### The test template

Written for the prototype. Blanks are in braces, and the ones that have to rhyme name their word:

```text
Yo, I wake up with a {thing} stuck to my head,
Eat {food} for breakfast, then I go back to {rhymes with head}.
My rhymes are so {describing word} that the {plural noun} all cry,
{Famous person} called me up like, "How you {verb ending in -ing} so {rhymes with cry}?"
Keep a {animal} in my pocket and a {thing} in my shoe,
Rolling into {place} with nothing to {rhymes with shoe}.
So shout out to my {relative} and my {describing word} crew,
This one's for {famous person}, and the {plural noun} too!
```

Lines of 10–13 syllables suit one bar at 80–95 BPM.

### Where it would go in Mattbox

- **Rules in `src/game/madlibs/`,** like any other game:
  - Templates.
  - Sharing blanks out across players.
  - Validating answers: trim them, cap them at about 30 characters and strip markup.
  - Phases.
  - Who's written what.
- **The voice and the beat in `client/madlibs/host.html`.** The referee shouldn't depend on the
  model: it sends the filled lines, and the big screen generates, fits and plays them. Phones never
  download the model.
- **The phone** shows each blank's type and a text box, then "Eyes on the big screen" during the
  drop.
- **A big-screen reload** loses the generated lines held in memory, but not the model, which stays
  cached. It just regenerates.

### Still to decide or test

- **The download.** Whether a 92 MB model, fetched once from Hugging Face with the host's say-so,
  is acceptable as an exception to "no asset files". Hosting it ourselves is awkward, because the
  file is close to GitHub Pages' 100 MB file limit.
- **Players' words are read out to the room.** A rude-word filter could be optional, or the host
  could get a skip button.
- **Testing:**
  - WebGPU speed, and whether its fp32 model sounds better.
  - Piper as a faster CPU option.
  - Safari and Firefox big screens. Only Chrome on a Mac was tried.

---

## Template

```md
## Idea name

One or two sentences: what it is, for the room.

**Why it's shelved:** what's in the way, or that it's just parked.

### How it would play

### What we tried

### How it works technically

### Still to decide or test
```
