# Fuse

A word bomb for a room. The big screen shows a cartoon bomb in the middle of a ring of players,
with a few letters on it (a prompt, such as ING or THY). Whoever holds the bomb types a word
containing those letters on their phone, and the room watches them type it live. A good word passes
the bomb on round the ring. Its fuse is hidden and keeps burning from player to player, and whoever
is holding it when it goes off loses a life. The last player with lives left wins.

It's our own take on the classic word-bomb game (BombParty and its spin-offs), with its own art,
sounds and twists: letters that get harder as the match goes on, "It could have been…" examples when
the bomb goes off, and reactions from everyone without the bomb.

The house style that every game shares is in [docs/STYLE.md](../../docs/STYLE.md). This file covers
what is specific to Fuse.

## Where things are

| Path                                  | What                                                                                |
| ------------------------------------- | ----------------------------------------------------------------------------------- |
| `src/game/fuse/game.ts`               | The rules: seats, turns, the secret fuse, word checks, lives, results. The referee. |
| `src/game/fuse/prompts.ts`            | `PromptBank`: every 2–3 letter chunk sorted into tiers, and example words           |
| `src/game/fuse/typos.ts`              | `fixTypo()`: forgiving one slip onto a neighbouring key                             |
| `src/game/fuse/messages.ts`           | Types for every message between the game and the pages, both ways (types only)      |
| `src/game/fuse/shared.ts`             | What the rules and pages share: buddies, bonus letters, settings, reactions         |
| `client/fuse/index.html`, `play.ts`   | Phone page                                                                          |
| `client/fuse/host.html`, `host.ts`    | Big screen                                                                          |
| `client/fuse/common.ts`, `common.css` | Shared: DOM helpers, connection, clock, sound, the bomb, hearts, confetti, palette  |
| `client/fuse/phone.css`, `host.css`   | Per-screen styles                                                                   |

Fuse checks words against **Wobble's dictionary** (`src/game/wobble/dictionary.ts`, the ~275,000-word
Letterpress list). It's leased the same way (`leaseWobbleDictionary` in `src/game/partyGames.ts`),
and a peer-to-peer big screen fetches it before hosting Fuse.

Phones never import `game.ts` or `prompts.ts`, so they don't bundle the rules.

## How a session flows

Phases (`game.ts`): **lobby → countdown (3 s) → turn ⇄ boom (about 9 s) → results**. A word passes
the bomb to the next turn; the fuse running out is a boom. A boom is a little scene the game steps
through (`BoomStep`, timed by `BOOM_STEP_MS`), so every screen stays in step and a page that reloads
lands on the right moment: **boom** (1.8 s, the bang alone) → **life** (2.2 s, the life goes now,
not at the bang) → **examples** (3 s) → **played** (2.2 s, skipped when the match is over). From
the results, Play again goes straight to the countdown, and Back to lobby goes back to the lobby.

| Phase     | Big screen                                                                                                                                                                   | Phone                                                                                                                                            |
| --------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------ |
| Join      | –                                                                                                                                                                            | Code (hidden when it's in the link), name, "Pick a buddy", Join the game                                                                         |
| Lobby     | Logo, QR and code, players (click one to kick them), settings, Start match, End game                                                                                                | Your buddy, rule pills, how to play, everyone's buddies; the VIP also gets Start match                                                           |
| Countdown | The ring of seats, 3-2-1 slams in                                                                                                                                            | The same                                                                                                                                         |
| Turn      | The bomb and its letters, an arrow to the holder, their word as they type it, verdicts                                                                                       | Holder: the letters, their word, a keyboard. Everyone else: who has it, their typing, bonus letters, reactions                                   |
| Boom      | Burst, quake, "Boom!"; then the victim's card with a heart draining, "Ada loses a life"; then "It could have been" with up to 3 words; then the first, big, "Played for Ada" | The same steps: the victim gets "Boom!" and a long buzz, then their hearts and "You lose a life"; everyone sees the examples and the played word |
| Results   | Winner with crown, everyone in place order, words played; cards for the longest word and up to 3 highlights                                                                  | Your place, words and longest word, any highlights you won; the VIP gets Play again / Back to lobby                                              |

The **VIP** is the longest-standing connected player. They can start matches and leave the results
from their phone. Only the big screen can stop a match early (Stop match).

## Rules

- **Seats:** everyone connected when the match starts, in join order. The bomb goes round clockwise.
  It starts with someone at random.
- **A word passes the bomb** if it contains the prompt's letters together and in order, is longer
  than the prompt (the prompt alone doesn't count), is in the dictionary, and hasn't been played
  yet this match. Wrong words cost only time: try again as often as you like.
- **Typos:** a word of 5 letters or more (`MIN_TYPO_LENGTH`) that isn't in the dictionary is
  accepted as the word it would be with one letter swapped for a neighbouring key on the keyboard,
  if exactly one such word passes (`src/game/fuse/typos.ts`). The game never chooses between two,
  never fixes a shorter word (one letter of three or four is a different word, not a slip), and
  never turns a real word into another. The phone shows the word it counted as (unless the bomb
  comes straight back, playing solo), and both screens show the slip ("Fixed a slip: STARFED →
  STARTED").
- **The fuse** is a secret random time, set when the bomb is lit (at the start, and after every
  boom). It keeps burning through every pass. Each word adds a bonus: all of it when the fuse is
  nearly out, shrinking as more is left, and nothing once the fuse's longest is left, so a run of
  words can't stack up minutes. Then, if less than a turn's minimum is left, it's topped up to that,
  so everyone gets a few seconds. The times are longer than in keyboard word bombs, because typing on
  a phone is slower.

  | Fuse    | Length (hidden) | Bonus per word (most) | Minimum turn |
  | ------- | --------------- | --------------------- | ------------ |
  | Short   | 8–20 s          | 2 s                   | 5 s          |
  | Classic | 15–40 s         | 3 s                   | 8 s          |
  | Long    | 25–60 s         | 4 s                   | 10 s         |

- **Boom:** the holder loses a life, a moment after the bang, and at 0 they're out. Then every
  screen shows up to 3 words that would have worked, so the next player always gets new letters.
  Unless the match is over, the first example is then played for the victim as a consolation, and
  the bomb moves on with it: it's used up, but it isn't theirs (no word count, no bonus letters). A
  victim removed during the bang loses nothing.
- **Letters** (prompts): every 2- and 3-letter chunk, sorted by how many dictionary words contain
  it. Easy chunks fit 1,500+ words, medium 500–1,500, hard 150–500 (`TIER_MIN_WORDS`). The
  dictionary counts every inflection, so these run high. **Rising** (the default) deals easy letters
  until `max(8, 2 × players)` words have been played, then medium until `max(20, 5 × players)`, then
  hard. The last 40 prompts aren't dealt again.
- **Bonus letters:** every word ticks off its letters on a 22-letter tracker (the alphabet without
  J, Q, X and Z). Tick them all and you earn a life, up to `MAX_LIVES` (3, or the starting lives if
  more), and the tracker starts again.
- **Phones that are away** are skipped when the bomb is passed. If the holder's phone drops, the
  bomb keeps burning in their hands, and a reload picks up the word where it was.
- **Late joiners** wait for the next match and can react meanwhile. A removed player who had the
  bomb passes it on with the same letters and fuse. A match started by one player is practice: the
  bomb keeps coming back to them until they're out, and nobody wins.
- **Reactions:** anyone without the bomb can send one of 6 emoji, at most one every 350 ms. They
  float up from their seat on the big screen.
- **Highlights** (`Award` in `messages.ts`): beside the longest word, the results show up to 3 of
  **Closest shave** (the word played with the least fuse left), **Quickest draw** (fastest after
  getting the bomb), **Hardest letters** (played on the letters fewest words have) and **Most
  heckled** (the most reactions while holding the bomb, at least 3). The game picks them at random
  from those the match had, each to a different player (and not whoever has the longest word) where
  it can, so the glory goes round and every match reads a little differently. Consolation words
  don't count. Solo, they're your own bests, shown without your name.
- **Settings** (big screen, lobby only): lives 1, 2 (default) or 3; fuse Short, Classic (default) or
  Long; letters Rising (default), Easy, Medium or Hard.
- **Players:** up to 24. A phone keeps a private key and rejoins as the same player after sleeping
  or reloading. In the lobby, away players drop off after 90 s.

## Look and feel

**Theme: a cartoon bomb on a velvet-plum stage.** An ink-black bomb with a glint, a fizzing fuse,
and sparks and bursts in sun and orange. Chunky and tactile: paper keys and buttons with a darker
side and flat offset shadows.

| Colour            | Hex                               | Used for                                                                           |
| ----------------- | --------------------------------- | ---------------------------------------------------------------------------------- |
| Plum              | `#3d1a4f`                         | Page background (with a faint orange glow in the middle)                           |
| Deep              | `#2a1038`                         | Seat cards, panels, pills                                                          |
| Ink               | `#1a0b22`                         | Outlines, shadows under display text, dark text, the QR code                       |
| Paper             | `#fff5e6`                         | Keys, prompt letters, example words (side `#e8cfae`)                               |
| Sun               | `#ffc93c`                         | Primary buttons, the holder's seat, the arrow, lit prompt letters (side `#d99a12`) |
| Spark             | `#ff8a3d`                         | The spark, the burst, "Boom!"                                                      |
| Mint              | `#3ae3a4`                         | A word that passed                                                                 |
| Tomato            | `#ff5a4e`                         | A word turned down, "Out!", armed destructive buttons                              |
| Pink              | `#ff6fb5`                         | Hearts, "+1 life!"                                                                 |
| Bomb / cap / cord | `#2b2236` / `#9d8fb5` / `#e9c58c` | The bomb itself                                                                    |

- **Type:** Bagel Fat One for display (logo, prompt, the typed word, countdown, "Boom!", titles),
  Baloo 2 for everything else.
- **Big screen sizes** scale with the window (`font-size: min(1.15vw, 1.85vh)`, then rem). Seats sit
  on an ellipse and shrink as the ring fills (`--seat`), so 24 fit.
- **Motion:** the bomb throbs while it's held, nudges when it's passed, and vanishes in a burst with a
  quake when it goes off. The arrow always swings clockwise. Prompts and examples slam in, good words
  hop, bad ones shake, and a hit seat shakes as its heart breaks.
- **Sound** is all synthesised: a steady tick-tock while the bomb is held, with a fizz now and then
  (it never speeds up, so it never gives the fuse away), a whoosh on each pass, an arpeggio for a
  good word, a buzz for a bad one, a big boom, a sad slide down for a life lost (with a thud when it
  was the last), a chime for a life earned, and a fanfare at the results. Phones play key clicks
  and effects, and buzz on their turn, on "You're next!", and on a boom.
- **Voice:** "Type a word with the letters on the bomb, then it's someone else's problem.", "Needs
  ING", "Already played", "You're next!", "It could have been", "Next match is yours."

## Input and accessibility

- The phone has its own keyboard, not the system one: nothing to tap to open it each turn, and no
  keyboard sliding over the page. Keys act on touch down, and every touch lands on the nearest key,
  so the gaps between keys aren't dead. The letter pops up above the finger. A dot on a key marks a
  bonus letter still needed. Holding delete clears the word, and a turned-down word clears itself
  after a moment. Slips onto a neighbouring key are forgiven (see Typos).
- Big screen keys (host shortcuts): Enter starts. Every one also has a button.
- Reduced motion cuts the CSS animations (throb, burst, quake, slams) and the confetti.
- Radio groups for settings and buddies, live regions for whose turn it is, verdicts and overlays,
  and visible 3 px focus outlines.

## Rules for changes

- **The fuse is secret.** `explodesAt` never goes into a message, and the tick never speeds up. A
  test checks that no message carries it. The one exception is after the match: Closest shave says
  how much was left on a fuse that's already been and gone, which gives nothing away.
- **Messages are typed on both sides** in `src/game/fuse/messages.ts`. The game still checks every
  field a page sends (`Unchecked<…>`): words are cut to letters, lowercased and capped at
  `MAX_WORD_LENGTH`, and a word or keystroke only counts from the holder, for the current `turn`.
- **Constants both sides need live in `shared.ts`**, never copied into the pages.
- **Player text never goes into `innerHTML` unescaped.** Use `esc()` or `textContent`. Words are
  letters only, but `wordHTML()` escapes them anyway.
- **`pid` means two things.** In `hello` and `you` it's the phone's private rejoin key; everywhere
  else it's the public id. Never broadcast the key: a test guards this.
- **Seats move with `translate`, not `transform`,** so a seat's own animations don't move it.
- **The prompt tiers are counted on the dictionary.** After changing Wobble's word list, check the
  tiers still read well (`PromptBank` tests check their sizes).
- **Game rules must run in browsers** (`src/game/browserSafe.test.ts`).
