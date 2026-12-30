# Gauntlet

A battle royale of ten-second minigames. Each round the big screen announces a minigame and the
score needed to survive it: **the bar**. Everyone then plays it on their own phone. Anyone below the
bar loses one of their 3 lives. The bar rises every round, and from round 8 every minigame plays a
harder variant. Players who are out keep playing, and coming first wins a life back. The last one
standing wins.

The house style that every game shares is in [docs/STYLE.md](../../docs/STYLE.md). This file covers
what is specific to Gauntlet. The player-facing rules table for every minigame is in the README
("### Gauntlet").

## Rules for changes

- Every minigame has a tutorial that plays on phones the first time it comes up. Before building or
  changing one, read `tutorial/README.md`: its rules are decided, and the shared hands, spotlights
  and words must stay the same for all of them.
- A new minigame needs a tutorial too, or it won't typecheck. The rest of what it needs is under
  "Adding a minigame" below and in the main `README.md`.
- If you change how a minigame plays or looks, check its tutorial still works at
  `/gauntlet/tutorial.html?game=<id>` with `npm run dev:client` running. Update its rows in the
  README and tutorial README tables.
- Runners take pointer capture through `capture()` in `games/context.ts`, never
  `setPointerCapture`, so tutorials can play them.
- Runners read time from `ctx.now()` relative to `ctx.startsAt`, never `Date.now()`. That keeps
  phones in sync and lets tutorials freeze the clock.
- **Shared rule files stay free of Node and DOM APIs:** `minigames.ts`, `tutorials.ts` and every
  `src/game/gauntlet/<id>.ts`. The server, the big screen (peer to peer) and phones all import them.
  `src/game/browserSafe.test.ts` checks for Node APIs.
- **Scores are clamped, not trusted.** Keep each minigame's `best`/`worst` range right, and
  whitelist result details in `DETAIL_FIELDS`. Messages are capped at 1024 characters.
- **Fractional scores round down** to tenths, so "nearly done" never reads as done.
- **Keep the shared tables in `MINIGAME_IDS` order:** `TUTORIALS`, `SCRIPTS`, `RUNNERS` and `ICONS`.
- **Player names only ever render as text** (`el()`). `svg()` only takes our own static drawings.
- **Each minigame's CSS uses its own short class prefix**, such as `wm-` for moles or `pz-` for pizza.
- **The bar never gets easier** as the level rises: a test checks this.

## Where things are

| Path                                    | What                                                                                        |
| --------------------------------------- | ------------------------------------------------------------------------------------------- |
| `src/game/gauntlet/game.ts`             | The match: phases, lives, the bar, revives, dealing minigames, players                      |
| `src/game/gauntlet/minigames.ts`        | Every minigame's metadata, `threshold()`, `durationMs()`, formatting, events, seeded random |
| `src/game/gauntlet/<id>.ts`             | A minigame's seeded plan and scoring, where it needs more than a few lines                  |
| `src/game/gauntlet/tutorials.ts`        | Tutorial words and step lengths (the match uses these to time the tutorial phase)           |
| `client/gauntlet/host.html`, `host.ts`  | Big screen                                                                                  |
| `client/gauntlet/index.html`, `play.ts` | Phone                                                                                       |
| `client/gauntlet/common.ts`             | Shared: state types, clock, connection, SVG helpers, `ICONS`, avatars                       |
| `client/gauntlet/style.css`             | Palette, layout, motion classes (plus a few small minigames' styles)                        |
| `client/gauntlet/fx.ts`                 | Effects: burst, shockwave, shake, flash, big text, floating text                            |
| `client/gauntlet/audio.ts`              | Synthesised effects and the chiptune music                                                  |
| `client/gauntlet/games/`                | Each minigame's phone side (runner) and CSS; `context.ts` is the runner API                 |
| `client/gauntlet/tutorial/`             | The tutorial system: hands, spotlights, scripts, gallery ([README](tutorial/README.md))     |

## How a match flows

| Phase                 | Big screen                                                                                                                | Phone                                                                                            |
| --------------------- | ------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------ |
| Lobby                 | Logo, QR and code, players (click one to kick them), the minigame picker, Tutorials switch, Start match (or Enter)        | Join (name), then "You're in!". The VIP (first to join) can start the match                      |
| Announce (first time) | The intro's screen, with "Tutorial coming up on your phone!" in place of the bar, and no countdown                        | The same, with "Tutorial coming up!"                                                             |
| Tutorial (first time) | "Look at your phone!", and who has voted to skip                                                                          | A scripted demo of the real minigame, played by a drawn hand, and a quiet Skip button, top right |
| Intro (4 s)           | "Round N", icon, title slams in, the instruction, "Hard mode" tag, "To survive: …", 3-2-1                                 | The same, then the phone starts the minigame on the shared clock                                 |
| Play (~10 s)          | Roster cards with hearts, live counts or a tick when locked in, milestone pops, medals and crosses. Never the game itself | The minigame; then "Locked in" while others finish                                               |
| Results (6.5 s)       | Rows land best first, a dashed line for the bar, hearts break, "Out!" and "Back in!" stamps                               | "Safe!", "Ouch!", "Saved!", "Out!", "Back in!" or "Still out", with score and place              |
| Winner                | Crowned winner, "Last one standing after N rounds.", confetti                                                             | "You win!" or who won; the VIP gets Play again / Back to lobby                                   |

## Match rules

- **Lives:** 3.
- **Levels:** level = `floor((round − 1) × 0.75)`. Hard variants start at level 5, which is round 8.
- **The bar:** `threshold(id, level)`. It's "at most" for lower-is-better games and "at least" for
  higher-is-better ones. A score exactly on the bar passes. It tightens each level up to a cap.
- **Timing:**
  - Announce 3.5 s, before a tutorial only.
  - Intro 4 s, play 10 s (15 s for Candy Jar, Pack It, Birdwatching and Pizza Maker), results 6.5 s.
  - Scores arriving within 0.6 s after the buzzer count.
  - Once everyone connected has locked in, the round ends 2 s later.
- **Missing scores:** no score is a miss. A phone that drops out keeps its last progress score.
- **Comebacks:** players at 0 lives keep playing. Any who tie the round's best score get a life
  back.
- **Always a winner:** if everyone left would go out at once, the best of them (ties included) keep
  their last life ("Saved").
- **Solo:** a match started by one player is practice. It runs until they're out, with no revive or
  save.
- **Dealing:** the picked minigames are shuffled into a deck and reshuffled when it runs out. The
  same one never comes twice in a row, unless only one is picked.
- **Picking and tutorials:** the big screen picks which minigames play, and can select or deselect
  them all, but a match won't start with none. The picker scrolls past three rows, or sooner when a
  crowd needs the space. The big screen also switches
  tutorials on or off, and remembers both. A tutorial plays once per party, and counts as seen only
  when it plays to the end or is skipped.
- **Skipping a tutorial:** Skip on a phone votes, and tapping it again takes the vote back. It's skipped once
  every connected player in the match has voted, including those who are out. The big screen shows
  the votes.
- **Players:** up to 24. Phones rejoin as the same player after sleeping. One that reconnects
  mid-round resumes, and doesn't replay a minigame it already locked in. A score locked in while
  offline is sent once it's back, and counts if the round is still on. A page that reloads
  mid-minigame starts it again in the time left, and the better of the two scores counts
  (`scoreSender.ts`). Away players stay through the results, and drop out of the lobby after 90 s.

## The minigames

18, in `MINIGAME_IDS` order. How each plays, and its harder variant, is in the README table.

| id          | Name         | Score (better)              | Big screen during play             |
| ----------- | ------------ | --------------------------- | ---------------------------------- |
| `countdown` | Zero In      | Seconds off (lower)         | Tick                               |
| `split`     | Slice        | % off (lower)               | Tick                               |
| `tiles`     | Tile Dash    | Tiles (higher)              | Live count                         |
| `moles`     | Whack-a-Mole | Moles (higher)              | Live count                         |
| `candy`     | Candy Jar    | Seconds to full (lower)     | Live count                         |
| `count`     | Head Count   | % off (lower)               | Tick                               |
| `maths`     | Quick Maths  | Correct answers (higher)    | Live count                         |
| `quickdraw` | Quick Draw   | Seconds (lower)             | Tick                               |
| `cups`      | Cup Shuffle  | Found it or not             | Tick                               |
| `balloon`   | Balloon Pump | Pumps (higher)              | Live count                         |
| `packing`   | Pack It      | Crates (higher)             | Live count                         |
| `trace`     | Trace It     | % off (lower)               | Tick                               |
| `chess`     | Chess Sweep  | Boards (higher)             | Live count                         |
| `darts`     | Dart Wheel   | Darts (higher)              | Live count                         |
| `redlight`  | Red Light    | Metres (higher)             | Live count; phones see their place |
| `keeper`    | Goalkeeper   | Saves (higher)              | Live count                         |
| `birds`     | Birdwatching | Birds photographed (higher) | Live count                         |
| `pizza`     | Pizza Maker  | Pizzas (higher)             | Live count                         |

Results add extras for some games:

- Slice and Trace It: everyone's cut or drawing, in their colour.
- Zero In: everyone's tap on an early-to-late strip.
- Head Count and Cup Shuffle: what each player said or picked.
- Every game: a note of mistakes (misses, wrong whacks, spills).

## How a minigame is built

- **Fair by seed.** Each round the match picks one seed. Every phone builds the identical plan from
  `(seed, level)` (`seededRandom` in `minigames.ts`), so everyone gets the same shapes, moles and
  shuffles. The big screen rebuilds plans from the seed to draw results extras.
- **Phones play, the match judges.** Each phone runs the minigame itself, so taps never wait on the
  network, and reports its score. The match clamps it and compares it with the bar.
- **The runner** (`client/gauntlet/games/<id>.ts`) is
  `run<Id>(ctx: GameContext, plan = <id>Plan(ctx.seed, ctx.level)): RunningGame`.
  - The plan is a parameter so tutorials can pass a scripted one.
  - `ctx` gives the stage element, seed, level, the bar, `startsAt`/`endsAt`, `now()`, `report()`
    for progress and the final score, and `event()` for milestones the big screen cheers.
  - It returns `destroy()`, plus `rank()` if it shows a live place.
  - Helpers: `everyFrame()`, `svgPoint()`, `capture()`, and `keypad.ts` for typed answers.
- **Pattern:**
  1. Build the SVG.
  2. Drive everything from `ctx.now() - ctx.startsAt` in `everyFrame`.
  3. Report 0 at the start, then progress on each change.
  4. Report the final score at `endsAt` or on an early finish.
  5. Close with a `floatText` of the score, tinted good or bad against the bar.

### Adding a minigame

1. **`src/game/gauntlet/minigames.ts`:** add the id (type and `MINIGAME_IDS`), its `MINIGAMES` entry
   (title, instruction, hard instruction, which way is better, score range), `threshold()`,
   `durationMs()` if not 10 s, formatting, `DETAIL_FIELDS`, and any new `EVENT_KINDS`.
2. **Seeded plan:** put it in `src/game/gauntlet/<id>.ts`, browser-safe, with tests.
3. **Runner:** write it and its CSS in `client/gauntlet/games/`, and add it to `RUNNERS` in
   `games/index.ts`.
4. **Big screen:** add an intro icon to `ICONS` in `common.ts`, `EVENT_FX` for new events, and if
   relevant `COUNTED` (live numbers on the big screen; not type-checked) and `NOTES` (results note)
   in `host.ts`.
5. **Tutorial:** follow `tutorial/README.md`. Without one, it won't typecheck.
6. **Docs:** add rows to the README table and the tutorial README table.

TypeScript flags most missing places, because the tables are `Record<MinigameId, …>`.

**What makes a good Gauntlet minigame:**

- One clear action you can explain in one line.
- Playable in 10–15 seconds on a phone with one thumb.
- A score that sorts players fairly.
- A harder variant that adds a surprise (a fake-out, a swerve, a decoy), not just more speed.
- Drawn in the same flat, ink-outlined style, with a one-line scene of its own, for example "a
  dusky Western duel, all flat shapes and ink outlines".

## Look and feel

**Theme: a late-night arcade.** Flat vector shapes, chunky ink outlines, quick bouncy motion. Each
minigame is a little scene in that style: a town at night, a Western duel, a floodlit pitch.

| Colour | Hex       | Used for                                                           |
| ------ | --------- | ------------------------------------------------------------------ |
| Bg     | `#15122b` | Deep indigo page (with `#211b45`, and a `#2f2766` glow at the top) |
| Panel  | `#2b2458` | Cards, chips, roster cards (`#372e6e` for finished)                |
| Ink    | `#15122b` | Every outline, text on light fills                                 |
| Paper  | `#fff8ec` | Warm white: highlights, cards, flashes                             |
| Hot    | `#ff3d7f` | Hearts, the pink shadow under titles, accents                      |
| Sun    | `#ffd23f` | Titles, logo, buttons, the bar, shockwaves                         |
| Mint   | `#2ee6a6` | Success, the clock, the time bar, "Safe!"                          |
| Sky    | `#4dd8ff` | "Saved", cool tone                                                 |
| Lilac  | `#c9a7ff` | Eyebrow text                                                       |
| Bad    | `#ff4d5e` | Losses, the low clock, "Out!", tutorial "don't" rings              |

Effects and confetti use `#ff3d7f #ffd23f #2ee6a6 #4dd8ff #c9a7ff #ff8a3d`. There are 12 player
colours, in `COLORS` in `game.ts`.

- **Type:** Bagel Fat One for display: titles, codes, big numbers and effect text, in yellow with a
  pink offset shadow. Baloo 2 at 600 for the body and 800 for buttons, names and scores. Pages stay
  hidden until the fonts load (at most 1.5 s), so nothing jumps.
- **Drawing:**
  - Inline SVG with ink (`#15122b`) outlines and round joins and caps, flat fills, and one simple
    shine highlight.
  - Cartoon faces with ink eyes and a paper glint, and X-eyes when hit.
  - Dashed strokes for guides.
  - Hearts break in two.
  - Avatars are a colour disc with the initial in the display font.
  - Things that vary by phone, such as food emoji, are drawn instead of typed.
- **Big screen** sizes in em from `clamp(14px, 1.25vw, 30px)`. Text auto-fits so 24 players fit.
  The roster and results switch layout as players are added.
- **Phone:** full-height, no scrolling, safe-area aware. The minigame takes the whole stage below a
  small HUD.
- **Motion:** two easings, `--snap` (overshoot) and `--out`. Shared classes: `pop-in`, `slam`,
  `bump`, `shake`, `jolt`, `enter`, `stamp`, `land`, `cheer`. The same moments always get the same
  effects:
  - Intro title: slam, shake, shockwave and burst.
  - Play: "GO!" and a flash.
  - A milestone: words pop up from the player's card. A good one stamps a medal on it, which stays,
    with a count, until the round ends. A slip stamps a red cross on their badge for a moment.
    These come thick and fast with 24 players, so they never use bursts or shockwaves, and
    `animateSoon` (`host.ts`) starts them all together, once a frame.
  - A lost life: a red flash and a big shake.

  Use `fx.ts` and these classes rather than one-off animations.

- **Sound:** synthesised effects plus a little chiptune band on the big screen.
  - The music's mood follows the phase: calm C major in the lobby, driving A minor in play that
    speeds up each round, faster again in the last 3 seconds, and a major tune for the winner.
  - The sound button cycles "Music + sound", "Sound only" and "Muted".
  - Phones play effects only and buzz: short ticks for good taps, longer buzzes for mistakes.
- **Voice:** short, friendly and exclamatory in play, for example:
  - "Look at your phone!"
  - "Survive: 14+ tiles"
  - "Everyone cleared the bar!"
  - "Come first to get a life back!"
  - "Fooled! −1"

  Tutorial cards are calmer: sentence case, no "!", and they never mention the bar.

- **Reduced motion** cuts CSS animations and the screen shake. Motion drawn every frame inside the
  minigames isn't reduced yet.
