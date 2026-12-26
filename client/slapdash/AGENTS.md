# Slapdash

Everyone puts their phone face up on the table, and together the phones are the board. Each player is
an icon in a colour, and any player's icon can light up on any phone. One game, with several modes
that all come down to finding your icon and slapping it.

Inspired by [Mescla](https://mescla.com/en), with our own name, art, sounds and rules.

The house style that every game shares is in [docs/STYLE.md](../../docs/STYLE.md). This file covers
what is specific to Slapdash.

## Where things are

| Path                                                     | What                                                                         |
| -------------------------------------------------------- | ---------------------------------------------------------------------------- |
| `src/game/slapdash/game.ts`                              | Players, lobby, hold to start, countdown, results. Hands play over to a mode |
| `src/game/slapdash/mode.ts`                              | `Mode`, what each mode implements, and `Table`, what the game gives it       |
| `src/game/slapdash/rush.ts`, `echo.ts`, `elimination.ts` | The modes' rules                                                             |
| `src/game/slapdash/intros.ts`                            | Each intro's words and step lengths, which the game uses to time it          |
| `src/game/slapdash/board.ts`                             | `Board`: the phones on the table and what's lit on each half                 |
| `src/game/slapdash/messages.ts`                          | Types for every message, both ways (types only)                              |
| `src/game/slapdash/shared.ts`                            | The modes' names and words, and the 24 looks                                 |
| `client/slapdash/index.html`, `play.ts`                  | Phone page                                                                   |
| `client/slapdash/guard.ts`                               | Keeps the browser's bars and back button from interrupting a match           |
| `client/slapdash/host.html`, `host.ts`                   | Big screen                                                                   |
| `client/slapdash/introScript.ts`                         | What happens in each intro, as data: lights, taps, scores (no DOM)           |
| `client/slapdash/intro.ts`                               | Draws an intro on the big screen                                             |
| `client/slapdash/common.ts`, `common.css`                | Shared by both: connection, sound, the icons                                 |

## Flow

lobby → intro → ready → countdown → play → results.

- **Lobby.** Joining gives you a look (an icon in a colour) that nobody else has. The big screen or
  the VIP picks the mode and starts. Clicking a player on the big screen offers to kick them.
- **Intro: look at the big screen.** Every start, "Play again" included, begins with the mode's
  scripted how-to on the big screen, about 14 s long. Meanwhile every phone says "Look at the big
  screen" in big letters. The big screen (button or Enter) or the VIP can skip it.
- **Ready: phones on the table.** The big screen says "Back to your phones". Each phone shows one big button. The game moves on only while every
  connected phone has its button held, for 0.7 s together. Letting go calls it off. Someone who
  joins now has to hold too, and a phone that disconnects isn't waited for.
- **Countdown.** 3 seconds, with the mode's one-line how-to. Hands can come off.
- **Play**, then **results**, on the big screen and on every phone. When someone has won, their icon
  fills every phone, with "<name> wins!" under it. Players who tie share the screen. The VIP's
  buttons ignore taps for the first 1.5 s, as hands are still slapping.
- **Leaving.** Until play starts, the big screen or the VIP can go Back to lobby in one tap. After that
  only the big screen can, with Stop match, which takes two clicks.

## The rules

**A tap counts for the icon's owner, never the phone's.** The game can't tell whose finger it was, so
players and phones are separate things. A player whose phone drops off carries on with everyone
else's.

- **Rush** (from 1 player; 30, 60 or 90 s). Each phone is two halves. Every player has one icon in
  play, so at least half the pads are dark. Tap an icon and its owner scores, the pad goes dark,
  and the icon joins a queue to pop up on another dark pad, on a different phone when there is one.
  The wait shrinks from 0.55 s to 0.2 s over the match. Most taps wins, and ties share it.
- **Echo** (from 1 player). Everyone plays as one team, with no turns. Each phone is one pad with its
  own note. A run hops from phone to phone, as a different player's icon each time, then the room
  plays it back: each hop is for the player whose icon it was, and they work out between them who's
  next and where. The game only checks that it was the right phone. All correct, and the next run is a
  hop longer and slightly faster. A wrong phone, or 8 s without a tap, costs one of the team's 3
  lives, and they get a new run of the same length. A miss puts a
  red cross on both halves of every phone for 1.2 s, then shows whose icon it was and where. Runs start at 3 hops. The score is the longest
  run, shared by everyone, and nobody gets a win for it. With one phone its two halves are the pads.
- **Elimination** (from 2 players). Dark for 2 to 7.5 s, with tricks in most rounds: flashes of
  white, a colour with no icon, an icon in the wrong colours, or the look of someone who isn't in.
  Then everyone still in lights up at once. The slowest tapped is out, as is anyone not tapped in
  7 s, until one is left. Each round ends with whoever went out, crossed through and named, filling
  every phone. Two rounds with no taps at all end the match with no winner.

**Phones that drop out mid-match** (they lock, or lose the Wi-Fi): Rush moves their icons to other
phones; Echo starts a new run, without costing a life; Elimination plays the round again if an icon
was on the phone. With too few phones left (none, for Echo), Echo and Elimination pause until some are back.

## Look and feel

**Theme: phones on a dark walnut table, lit up like arcade pads.** Flat, loud tiles on black glass.

| Colour | Hex       | Used for                                                           |
| ------ | --------- | ------------------------------------------------------------------ |
| Walnut | `#54301f` | Page background (with a faint warm glow)                           |
| Deep   | `#38200f` | Cards and panels                                                   |
| Ink    | `#1c0f08` | Icons on tiles, shadows under display text, dark text              |
| Glass  | `#0d0806` | A dark pad                                                         |
| Paper  | `#fff4e3` | Text, the white trick (side `#e5cda8`)                             |
| Sun    | `#ffcb3d` | Primary and hold buttons, whose go it is (side `#d6950f`)          |
| Mint   | `#3ae3a4` | A held button, "Got it!", "Now!"                                   |
| Tomato | `#ff5a4e` | Going out, a miss in Echo, the last 10 seconds, armed stop buttons |

- **Looks** (`LOOKS`): the first 12 are an ink icon on a coloured tile. The second 12 use the same 12
  colours as a coloured icon and ring on black, with different icons, so no two are confusable.
  The colours are the family other games use, spread further apart, because here they're how you
  find yourself.
- **Mode icons** (`modeIconHTML`): ink on a badge in the mode's own colour. Rush is a stopwatch on
  pink, Echo is a dot echoing outwards on sky blue, and Elimination is a knocked-out face on tomato.
- **Lives** are pink hearts, faded once lost.
- **Icons** are one flat colour with cut-out details, to read from any side of the table.
- **Sound:** phones make the slaps, so you can hear where they land. The big screen does the rest:
  Echo's notes (one per pad, for each hop and each right tap) and its buzzer for a miss, the
  countdown, a steady heartbeat under the wait, "Now!", a "wup, wup, wuuup" for going out, and the
  fanfare. Anything the whole room has to hear belongs there, as phones may be on silent.

## Rules for changes

- **Never give the moment away.** `flashAt` never goes into a message, and the heartbeat is steady.
- **Tricks never look right.** A trick must not show the exact look of anyone still in. A test guards
  this.
- **Echo never says who's next**, on any screen or in any message, until it's missed.
- **Intros** follow the rules for Gauntlet's tutorials (`client/gauntlet/tutorial/README.md`): a few
  steps, one idea each, no exclamation marks. They use its hand and gesture timing. If a mode's rules
  change, change its intro.
- **Mind the flashing.** Tricks are at least 0.5 s apart, to stay under 3 flashes a second, the
  usual limit for people sensitive to flashing. Keep it that way in new modes.
- **Every lit pad has its own `n`**, and a tap names the one it was aimed at. The game drops taps on
  anything that has since changed.
- **Phones time taps** in Elimination from when their own screen lit up. The game believes them
  up to 0.3 s, and waits that long for a late tap before calling the round.
- **Rush sends scores alone, to the big screen only**, and each phone only its own pads. Don't
  broadcast the whole state on every slap: with 24 players that's a lot of traffic.
- **Phones say when they're hidden** (`awake`), because a dead link takes up to 15 s to notice. In
  play, that includes the browser covering a visible page, such as the address bar's keyboard. The
  phone then says "Tap to bring this phone back", and that tap does nothing else.
- **Keep slaps off the browser's bars.** A page can't block taps on them. Phones go full screen on the
  Join tap, and again on letting go of the hold button. iPhones can't, so without full screen the
  pads stop short of the top and bottom edges: keep that gap, and don't put anything to tap in it.
  Back is absorbed during a match by a spare history entry, which has to be added during a tap or
  browsers skip it. It's best effort: pressing Back repeatedly can still leave.
- **`pid` is the phone's private rejoin key** in `hello` and `you`, and a public id in `kick`.
- **Player names never go into `innerHTML` unescaped.** Use `esc()` or `textContent`.

## Adding a mode

1. Add its id to `ModeId` in `messages.ts` and its entry to `MODES` in `shared.ts`.
2. Write it in `src/game/slapdash/<mode>.ts` as a `Mode`. Light pads on `table.board` and call
   `flush()`, use `table.schedule`, `now` and `random` so tests can control them, and end with
   `table.finish`. Handle phones leaving (`phonesChanged`) and players being removed (`left`).
3. Create it in `createMode()` in `game.ts`.
4. Give any new stage its words in `renderStage()` in `host.ts`, and scores in `scoreText()` there
   and in `play.ts`.
5. Give it an icon in `MODE_ICONS` (`common.ts`) with a colour in `common.css`, words in `INTROS`
   (`intros.ts`) and a script in `INTRO_SCRIPTS` (`introScript.ts`).
6. Test it in `game.test.ts`, and add its rules here and in the README.
