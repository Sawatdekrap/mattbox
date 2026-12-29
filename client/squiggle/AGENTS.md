# Squiggle

Draw and guess. Players take turns to draw a word on their phone, and the big screen shows the drawing
as it happens. Everyone else types guesses on their phones. The sooner you get it the more you earn,
and the drawer earns by how many get it.

The house style that every game shares is in [docs/STYLE.md](../../docs/STYLE.md). This file covers
what is specific to Squiggle.

## Where things are

| Path                                    | What                                                                                                                                                 |
| --------------------------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------- |
| `src/game/squiggle/game.ts`             | The rules: turns, hints, guesses, points, results. The referee.                                                                                      |
| `src/game/squiggle/words.ts`            | The word list, by difficulty. Only the rules import it                                                                                               |
| `src/game/squiggle/deck.ts`             | Deals words without repeats                                                                                                                          |
| `src/game/squiggle/guess.ts`            | `isRight()`: whether a guess is right                                                                                                                |
| `src/game/squiggle/messages.ts`         | Types for every message between the game and the pages, both ways (types only)                                                                       |
| `src/game/squiggle/shared.ts`           | What the rules and pages share: times, settings, reactions                                                                                           |
| `src/game/sketch/`                      | Shared with Mugshot: `Sketch` checks and caps what a phone draws                                                                                     |
| `client/sketch/`                        | Shared with Mugshot: the pad (`pad.ts`), its colours and brushes (`tools.ts`), and `live.ts`, which paints a drawing on the big screen as it's drawn |
| `client/squiggle/index.html`, `play.ts` | Phone page                                                                                                                                           |
| `client/squiggle/host.html`, `host.ts`  | Big screen                                                                                                                                           |
| `client/squiggle/seenWords.ts`          | The big screen's memory of words already dealt, in `localStorage`                                                                                    |
| `client/squiggle/common.ts`, `.css`     | Shared: DOM helpers, connection, clock, sound, drawings, palette                                                                                     |

## How a session flows

**lobby → for each turn: pick (10 s) → draw (45, 60 or 90 s) → reveal (7 s) → results.**

| Phase   | Big screen                                                                   | Drawer's phone                                                  | Everyone else's phone                                      |
| ------- | ---------------------------------------------------------------------------- | --------------------------------------------------------------- | ---------------------------------------------------------- |
| Lobby   | Logo, QR and code, players (click one to kick them), settings, Start match   | Your buddy, the settings, how to play; the VIP gets Start match | The same                                                   |
| Pick    | Who's up, on a blank sheet                                                   | Three words                                                     | Who's picking, and whether you're next                     |
| Draw    | The blanks, the drawing, the register by points, the corkboard of guesses    | The word, the pad, how many got it                              | The blanks and a text field. Once you've got it, reactions |
| Reveal  | The word, how many got it, and the points landing as the register reorders   | What you earned                                                 | The word, what you earned, reactions                       |
| Results | A podium, everyone else's places, and a gallery of the drawings, 8 at a time | Your place and points                                           | The same                                                   |

A drawing ends early once everyone who's connected has got it. The big screen's Skip ahead ends any
phase (in a pick, it picks for them), and its Stop match goes back to the lobby. From the results, the
big screen or the VIP can Play again or go Back to lobby.

## Rules

- **2 to 24 players** (`minPlayers`), best with 3 or more. A match ends early if fewer than two are left.
- **Settings:** 1 to 3 rounds (2 by default, or 1 with more than 8 players until the host picks), 45,
  60 or 90 seconds (60), and Easy (the default), Medium, Hard or Rising words. Rising is Easy in round
  1, Medium in round 2 and Hard in round 3.
- **Turns:** a round is one drawing each, in an order dealt at the start. The drawer picks from three
  words of the same difficulty. If they don't in 10 seconds, one is picked for them.
- **Points:** 100 for the first to get it, then 90, 80 and so on, never under 50. The drawer gets the
  share of guessers who got it, out of 100. Points land at the reveal.
- **Guesses:** capitals, accents, spaces, punctuation, a leading "a" or "the" and a plural "s" don't
  matter, and some words take more than one answer. Every other guess goes up on the corkboard, however close.
  Nobody's told they were close.
- **Hints:** one letter fills in at half time and another at three quarters, but never more than a
  third of the word.
- **A drawer who drops out** has 10 seconds to come back and carry on. After that the turn ends. If
  nobody had got it, it doesn't count, and they get one more go at the end of the round.
- **Late joiners** guess straight away and draw later in the round. Anyone away when their turn comes
  keeps it until the end of the round.
- **Reactions:** from anyone who's got the word, then from everyone but the drawer at the reveal, at
  most one every 300 ms. The drawing with the most is the Room's favourite.
- **Writing the word** isn't blocked. The pad asks for no words or letters, and the room can police it.

## Words

- They're sorted by how hard they are to **draw**, not to spell. **Easy:** one thing you can picture.
  **Medium:** more detail, or two words. **Hard:** ideas, sayings and long names.
- **Each one is a real thing, name, idea or saying,** never just words put together: "vending machine"
  or "hit the nail on the head", but not "big snail" or "delayed train". If you wouldn't expect to find
  it as an entry somewhere, or hear people say it as a set phrase, leave it out.
- `sofa|couch` shows blanks for "sofa" and takes "couch" too. Add the American word where it differs.
- Tests check that each level has at least 500 words and that no word or alternative is in the list
  twice, on any level.
- **Repeats:** a word only comes round again once its level has run out, oldest first. The rules can't
  store anything, so they send the big screen each deal (`dealt`), and it sends them all back when it
  connects (`seen`).

## Look and feel

**Theme: an art class with brick-red walls.** An easel in the middle, a class register on the left and
a corkboard on the right.

| Colour | Hex                   | Used for                                                       |
| ------ | --------------------- | -------------------------------------------------------------- |
| Brick  | `#8e3a2b`             | Page background                                                |
| Deep   | `#5f2218`             | Panels, register rows                                          |
| Ink    | `#2a0f09`             | Outlines, dark text, shadows under display text                |
| Paper  | `#fff7e3`             | Drawings, notes, the clock, whoever's drawing (side `#e2cfa8`) |
| Cork   | `#d8a263` / `#a8713a` | The corkboard and its side                                     |
| Wood   | `#c58a4c`             | The easel and frames                                           |
| Sun    | `#ffcb3d`             | Primary buttons, titles, letters that fill in, gold stars      |
| Mint   | `#3ae3a4`             | Getting it, points earned, the logo's brushstroke              |
| Tomato | `#ff5a4e`             | The last 5 seconds                                             |
| Pink   | `#ff6fb5`             | The heart, the Room's favourite                                |

- **Red on brick is hard to read,** so the clock is a paper badge whose background turns tomato.
- **Sound:** a pencil for a new turn, a thud for each note on the corkboard, two rising notes for
  getting it (higher for each player), a ping for a hint, and a tick for the last 5 seconds.

## Rules for changes

- **The word is secret until the reveal.** During a drawing it only goes to the drawer and to players
  who've got it, and the corkboard never shows a right guess. Tests check it.
- **Guesses go to big screens only** (`log`), not in the state, so a busy room doesn't flood phones.
- **The drawing goes to big screens step by step** (`draw`), and whole (`sketch`) to one that connects
  part way. After a reconnect the drawer's phone sends it all again.
- **Phones' messages are capped at 1,024 characters** (`MAX_MESSAGE_LENGTH`), and so are the big
  screen's. That's why `seen` goes in several.
- **The phone's own keyboard covers the bottom of the screen** while guessing, so keep what matters at
  the top. The field keeps the focus between guesses, so the keyboard stays up.
- **One timer runs a drawing.** `runTurn()` works out what's due next: a hint, everyone being done, the
  drawer being gone or the bell. Call it after anything that could change that.
- **The pad is shared with Mugshot.** Try both after changing `src/game/sketch/` or `client/sketch/`.
- **Player text never goes into `innerHTML` unescaped,** guesses included. Use `esc()` or `textContent`.
- **`pid` means two things.** In `hello` and `you` it's the phone's private rejoin key. Everywhere else
  it's the public id. Never broadcast the key: a test guards this.
- **Game rules must run in browsers** (`src/game/browserSafe.test.ts`).
