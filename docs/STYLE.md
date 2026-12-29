# House style

Every game shares one house style and has **its own palette and theme**. Players should feel they're
in the same collection when they switch games, and each game should still have its own personality.

This file is the shared part. Each game's own palette, theme and details live in its
`client/<game>/AGENTS.md`. When a game does something differently from this guide, the game's doc
says so and why.

## Decided

- **No target audience beyond "party games".** Write for a room of people playing together.
- **Nothing is off-limits up front.** Accounts, payments, player-written text shown to the room and
  online services during play aren't ruled out. Each is a design decision to make on its merits,
  bearing in mind the project's direction (free, serverless, peer to peer; see `AGENTS.md`).
- **Up to 24 players, with an optional minimum.** Every game takes up to 24 players
  (`maxPlayers` in `PARTY_KINDS`), and its big screen must stay readable with all 24. A game whose
  design needs other people (voting, bluffing, teams) may set a minimum. Otherwise it should work
  from 1 player, as Wobble, Gauntlet and Fuse all do, and Slapdash in two of its three modes.
  Mugshot and Squiggle need 2 (`minPlayers`).
- **Players play on phones.** Touch on a phone is the only supported way to play. Mouse, keyboard
  and desktop play aren't guaranteed, or even supported, so don't design for them. The big screen
  is for showing the game and for the host's controls.
- **House style, own palette.** Shared fonts, shapes, motion, sound approach and voice. Each game
  picks its colours and a one-line theme.
- **No asset files.** Art is SVG and CSS drawn in code, sound is synthesised with WebAudio, and the
  fonts are the bundled `@fontsource` packages. No images, audio files, icon fonts or web fonts from
  a CDN. This keeps the site tiny for phones, works offline once loaded, and keeps the look
  consistent.

## The feel

**Chunky, tactile, bouncy, bright on dark.** Things look like toys or arcade cabinets you could
press: thick shapes, flat colour, a solid "side" under buttons, and motion that overshoots and
settles. Nothing is thin, grey, glassy or corporate.

| Game     | Theme in one line                                                                           |
| -------- | ------------------------------------------------------------------------------------------- |
| Wobble   | A toy-box tabletop: one ultramarine table, bone-white plastic dice                          |
| Gauntlet | A late-night arcade: flat vector shapes, chunky ink outlines, bouncy motion                 |
| Fuse     | A cartoon bomb on a velvet-plum stage: a fizzing fuse, sparks and bursts                    |
| Slapdash | Phones on a dark walnut table, lit up like arcade pads                                      |
| Mugshot  | A police lineup in olive and cream: a ruled wall, striped shirts, paper prints              |
| Squiggle | An art class with brick-red walls: an easel, a register and a corkboard                     |
| Landing  | A game-show stage: spotlights, a marquee sign with a Party Pack ribbon, one jack-in-the-box |

A new game starts by writing its line, in the header comment of its main CSS file and in its
`AGENTS.md`.

## Typography

- **Display: Bagel Fat One 400.** Logos, titles, game codes, clocks, countdowns, big numbers,
  overlays and effect text. Never for running text.
- **UI: Baloo 2.** 600 for body text, 800 for buttons, chips, names, scores and dice letters (500
  and 700 exist if needed).
- Import both from `@fontsource` in the game's shared client module. Big display text usually
  carries a flat offset shadow in a contrasting colour from the palette, never a blur.

## Colour

Each game chooses its own colours, but **fills the same roles**:

| Role          | What it's for                                           | Wobble    | Gauntlet  | Fuse      | Slapdash  | Mugshot   | Squiggle  | Landing   |
| ------------- | ------------------------------------------------------- | --------- | --------- | --------- | --------- | --------- | --------- | --------- |
| Background    | One saturated or deep field the whole game sits on      | `#3046e8` | `#15122b` | `#3d1a4f` | `#54301f` | `#39401c` | `#8e3a2b` | `#0d3b45` |
| Deep / panel  | Cards, trays, panels, pills, a step from the background | `#1f2fb8` | `#2b2458` | `#2a1038` | `#38200f` | `#262b11` | `#5f2218` | `#0a2b33` |
| Ink           | Outlines, dark text on light surfaces, shadows          | `#1d1b3a` | `#15122b` | `#1a0b22` | `#1c0f08` | `#1b1d0e` | `#2a0f09` | `#0b1c21` |
| Paper         | A warm white (never pure `#fff`) for light surfaces     | `#fff7e8` | `#fff8ec` | `#fff5e6` | `#fff4e3` | `#fff7e3` | `#fff7e3` | `#fff7ea` |
| Sun (primary) | Primary buttons, highlights, the thing to look at       | `#ffc93c` | `#ffd23f` | `#ffc93c` | `#ffcb3d` | `#ffcb3d` | `#ffcb3d` | `#ffcf3c` |
| Good          | Success, accepted, safe                                 | `#34e0a1` | `#2ee6a6` | `#3ae3a4` | `#3ae3a4` | `#3ae3a4` | `#3ae3a4` | `#3ae3a4` |
| Bad           | Rejected, lost, hurry, destructive (armed)              | `#ff5a4e` | `#ff4d5e` | `#ff5a4e` | `#ff5a4e` | `#ff5a4e` | `#ff5a4e` | `#ff5a4e` |
| Accent        | A pink for personality: shadows, hearts, defaults       | `#ff5da2` | `#ff3d7f` | `#ff6fb5` | `#ff6fb5` | `#ff6fb5` | `#ff6fb5` | `#ff5da2` |

- Keep the meanings: **yellow is "do this / look here", green is good, red is bad.** A new game
  shouldn't make red its primary button or green its warning.
- **Player colours** are 12 bright colours assigned in join order, and the same family in every game
  (see `COLORS` in each game's `game.ts`). Pick ink or paper text for a player colour by its
  lightness.
- **Confetti and bursts** use the palette's bright colours plus orange (`#ff8a3d`) and lilac
  (`#c9a7ff`).
- Use pure white only for focus outlines.

## Shapes

- **Rounded and thick.** Generous corner radii, pill-shaped chips, chunky strokes with round caps
  and joins.
- **Buttons have a side:**
  - A darker inset bottom edge, in a darker shade of the button's own colour (for example
    `#d99a12` under Wobble's sun), and a flat offset drop shadow.
  - They sink a little on press.
  - The primary button is sun yellow with ink text.
- **Flat colour with at most one simple highlight.** No gradients on objects (a soft glow on the
  page background is fine), no glassmorphism, no thin hairline borders.
- **Drawings** (SVG): flat fills, ink outlines in the game's ink colour, cartoon faces with ink eyes
  and a paper glint. Draw things that look different on different phones (emoji food, symbols)
  rather than typing them. Emoji are fine where the exact look doesn't matter, like Wobble's buddies.

## Layout

- **Big screen: readable from the sofa.**
  - Size everything from the window (`vw`/`vh` into rem or em, as both games do).
  - Text auto-fits when 24 players crowd it.
  - Nothing important sits in small type.
  - The big screen shows the room what's happening. Players' real input happens on phones.
- **Phone: one thumb, one screen.** Phones are the controllers: design every player action for touch.
  - Full height (`100dvh`), no page scroll, no text selection.
  - Safe-area aware, with `touch-action: none` on play areas.
  - Big tap targets.
  - The game takes the space, and status sits in a small bar at the top.
- **Shared lobby pattern:**
  - The big screen shows the logo, a QR code, the address and the 4-letter code, then the players
    as they join.
  - The first player to join (the VIP) can start from their phone.
  - The big screen has a Start button; Enter is a shortcut for it.
  - "Nobody's here yet. Scan the code to be first in."
  - Clicking a player on the big screen picks them and shows **Kick** on their tile. Clicking them again
    lets them go (`client/party/lobbyPlayers.ts`; each game draws its own tiles).
- **Shared way out of a lost game:** once a phone's "Reconnecting…" banner has been up for 5 seconds,
  it gets a **Join another game** button (`client/party/leaveGame.ts`).
- **Shared way to end a match**, with the same names in every game. The behaviour is in
  `client/party/matchControls.ts`, and each game brings the buttons and their looks:

  | Button        | Where                                 | Who                     | Two clicks | What it does                            |
  | ------------- | ------------------------------------- | ----------------------- | ---------- | --------------------------------------- |
  | Play again    | Final results                         | Big screen (Enter), VIP | No         | A new match with the same settings      |
  | Back to lobby | Final results, and before play starts | Big screen, VIP         | No         | The lobby, keeping players and settings |
  | Stop match    | During a match                        | Big screen only         | Yes        | The lobby, throwing the match away      |
  | End game      | Lobby and final results               | Big screen only         | Yes        | Closes the game for everyone            |
  - Without enough players, Play again is greyed out and says "Waiting for N more players".
  - Phones that aren't the VIP's say "The host will start the next match."
  - The VIP's results buttons ignore taps for the first 1.5 s, as fingers may still be playing.
  - Away players stay through the results, and drop out of the lobby after 90 s.
  - "Lobby" always means the game's own. The link to the landing page says "Back to Mattbox".

## Motion

- **Bouncy and quick.** Overshooting easings such as `cubic-bezier(0.34, 1.56, 0.64, 1)` or
  `cubic-bezier(0.2, 1.6, 0.4, 1)`.
  - Entrances pop or slam in, in roughly 0.2–0.7 s.
  - Celebrations are big: confetti, bursts, shockwaves.
  - Failures shake.
- **The same moment gets the same effect** within a game. Build a small effect vocabulary (like
  Gauntlet's `fx.ts`) and reuse it rather than inventing one-off animations.
- **Reduced motion is required.** Under `prefers-reduced-motion: reduce`, cut CSS animations and
  transitions, and skip motion driven from JS too: screen shakes, confetti, rattles, path drawing.
  Sounds can stay.

## Sound and haptics

- **Synthesised with WebAudio.** Short, bright, musical effects: rising notes for good things,
  falling or buzzy ones for bad, a fanfare for winners.
- **The big screen can have music** (as Gauntlet does). Phones play effects only, never music.
- Browsers start audio only after a tap or key, so the big screen shows a pill asking for a click,
  and that pill becomes the mute control. Remember the choice in `localStorage`.
- **Phones buzz** (`navigator.vibrate`): a short tick for a good action, a longer buzz or pattern for
  a mistake, and a pattern for winning or losing a life.

## Voice

- **Plain, warm, short.** Contractions everywhere, no jargon, British English.
- Talk to the player as "you". Name the action: "Tap the moles", "Look at your phone!".
- Exclamations are fine in play ("Safe!", "Fooled! −1"). Keep instructions and explanations calm, as
  in the tutorial cards: sentence case, no "!".
- Be kind about losing: "Next round is yours", "Nobody scored. Rematch?". Never mock a player.
- Examples to match:
  - "Nobody's here yet. Scan the code to be first in."
  - "Eyes on the big screen"
  - "Everyone cleared the bar!"
  - "The ones that got away"
  - "You joined first, so you can start the round from here too."

## Interaction rules every game keeps

- **Destructive big-screen actions** (end the game, end the round) need confirming: two
  clicks within 3 seconds ("Click again to end"), with `twoClicks` in `client/party/matchControls.ts`.
  Never `confirm()`, which blocks the page.
- **Player text** (names) only ever reaches the page as text (`textContent`, or escaped), never as
  HTML. Names are at most 16 characters.
- **Phones sleep.** Every screen has to cope with a phone that disappears and comes back mid-game.
- **Accessibility:**
  - Visible focus outlines.
  - Labelled controls; radio groups for choices.
  - Live regions for announcements such as the current word or results.
  - Keyboard shortcuts on the big screen are optional extras for the host. Everything must also
    work by clicking or tapping.
