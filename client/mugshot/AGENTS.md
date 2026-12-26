# Mugshot

A police sketch game. The players split into groups, one for each suspect. Each player glimpses a
different, partly hidden photo of their group's suspect, then draws them from memory. Then, one
suspect at a time, six faces line up on the big screen, and everyone outside that group uses the
sketches on their phones to pick out the culprit.

The house style that every game shares is in [docs/STYLE.md](../../docs/STYLE.md). This file covers
what is specific to Mugshot.

## Where things are

| Path                                   | What                                                                               |
| -------------------------------------- | ---------------------------------------------------------------------------------- |
| `src/game/mugshot/game.ts`             | The rules: groups, phases, votes, reveals, results. The referee.                   |
| `src/game/mugshot/faces.ts`            | `PARTS` of a face, the difficulty `LEVELS`, and `dealLineup()`                     |
| `src/game/mugshot/photos.ts`           | What each scene hides at each level, and `pickPhotos()`                            |
| `src/game/mugshot/sketch.ts`           | `Sketch`: checks and caps what a phone draws. `piecesOf()` splits it for sending   |
| `src/game/mugshot/messages.ts`         | Types for every message between the game and the pages, both ways (types only)     |
| `src/game/mugshot/shared.ts`           | What the rules and pages share: times, pad size, colours, reactions, feeling words |
| `client/mugshot/face.ts`               | Draws suspects from the rules' numbers, and makes them fidget                      |
| `client/mugshot/photo.ts`              | Draws the 12 scenes                                                                |
| `client/mugshot/pad.ts`                | The drawing pad, painting sketches, and the `Gallery` of sketches received         |
| `client/mugshot/index.html`, `play.ts` | Phone page                                                                         |
| `client/mugshot/host.html`, `host.ts`  | Big screen                                                                         |
| `client/mugshot/common.ts`, `.css`     | Shared: DOM helpers, connection, clock, sound, countdowns, reactions, palette      |

## How a session flows

**lobby → brief → memory (10 s) → sketch (60 s) → for each group: vote (60 s) → reveal → next round
or results.** The brief is 9 s in the first round and 5 s after that. A reveal has three steps
(`RevealStep`): **votes** (3.5 s) → **suspect** (4.5 s) → **gallery** (6 s, plus 1.5 s a sketch).

| Phase   | Big screen                                                                          | Phone                                                                                              |
| ------- | ----------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------- |
| Lobby   | Logo, QR and code, players (click one to kick them), settings, Start match                 | Your buddy, the settings, how to play; the VIP gets Start match                                    |
| Brief   | Who's in each group, by case letter                                                 | Your case, and who else is on it                                                                   |
| Memory  | The same                                                                            | Your photo                                                                                         |
| Sketch  | The same, with a green ring and name for everyone who's done                        | The pad, 15 colours and a picker, thin, thick, fill, undo, Done                                    |
| Vote    | The lineup, and a face for each voter: lit once they've picked, ringed once locked  | Voters: Sketches and Suspects tabs, reactions, Lock it in. Artists: the sketches and feeling words |
| Reveal  | Votes land under suspects; the culprit steps forward; then photos beside sketches   | Whether you got them, then the sketches, to react to                                               |
| Results | How many were caught, all the culprits, the sketches with the most of each reaction | The total, how your own suspects did, and any award                                                |

The sketch phase ends early once every artist who's connected is done, and a vote once every voter
who's connected has locked in. The big screen's Skip ahead ends any phase or step, and its Stop match
goes back to the lobby. From the results, the big screen or the VIP can Play again or go Back to lobby.

## Rules

- **2 to 24 players** (`minPlayers`). With two, each draws alone and the other is the only voter, so the
  suspect's caught if they're right. A match ends early if fewer than two are left.
- **Groups** (`groupCount`), dealt at random each round:

  | Players | Suspects |
  | ------- | -------- |
  | 2–3     | 2–3      |
  | 4–5     | 2        |
  | 6–8     | 3        |
  | 9–12    | 4        |
  | 13–18   | 5        |
  | 19–24   | 6        |

- **Votes:** everyone who's connected and isn't one of the case's artists. You can change your mind
  until you lock in, and a pick that isn't locked still counts when time runs out. **More than half**
  of the votes cast catches the suspect: a tie, or no votes, and they get away.
- **Levels:** Rising (the default) is level 1, 2 then 3. Harder levels vary fewer parts between the six,
  over values closer together on their scale, and photos hide more, up to level 3.
- **Photos:** each artist in a group gets a different scene, picked so that together they show most of
  the parts that differ. Someone working alone can't see everything.
- **Reactions:** anyone, to any sketch in the case, at most one every 300 ms, from the vote until the
  end of the reveal. **Feeling words:** the case's artists only, about any of its sketches.
- **Late joiners** vote straight away and draw from the next round. Someone who reconnects carries on
  with their sketch or vote.
- **There are no points.** The room catches suspects together.

## Look and feel

**Theme: a police lineup in olive and cream.** Suspects in striped shirts stand against a ruled wall
holding numbers. Photos and sketches are paper prints.

| Colour | Hex                   | Used for                                                     |
| ------ | --------------------- | ------------------------------------------------------------ |
| Olive  | `#39401c`             | Page background                                              |
| Deep   | `#262b11`             | Panels, trays, tabs                                          |
| Ink    | `#1b1d0e`             | Outlines, dark text, shadows under display text              |
| Paper  | `#fff7e3`             | Sketches, prints, the picked tab (side `#dfd3ae`)            |
| Wall   | `#e9dfb4` / `#c9bd86` | The lineup's wall and its lines                              |
| Sun    | `#ffcb3d`             | Primary buttons, titles, number cards, your pick             |
| Mint   | `#3ae3a4`             | The culprit's card at the reveal, "Caught!", done and locked |
| Tomato | `#ff5a4e`             | "They got away", the last 5 seconds                          |
| Pink   | `#ff6fb5`             | The heart                                                    |

- **Skin is cartoon-coloured** (red, teal, purple and so on), so nobody ends up describing a real
  person's race.
- **Movement is small and patchy.** Everyone breathes and blinks now and then, and three of the six
  have a trait (sway, twitch, shake, talk, shifty eyes, yawn, chew, wink), each played once and then
  rested. Reduced motion turns it all off.
- **Sound:** a shutter for the memory, footsteps for a lineup, a stamp then a siren (caught) or a slide
  down (got away), and a tick for the last 5 seconds.

## Rules for changes

- **The answer is secret until the reveal.** `answer` only goes into a message from the reveal's
  suspect step on, and a memory only goes to its own artist. Tests check it.
- **Nothing else may give the culprit away.** All six are dealt the same way, and the culprit is one of
  them at random. Height, overall size and traits are decoration: dealt at random, never in a photo.
  A test checks that guessing the most average or oddest face does no better than chance.
- **Parts run along a scale,** so neighbours look alike. Keep that order in `PARTS` when adding a value,
  and add its drawing in `face.ts`, whose `DRAWN` maps the scale onto the order things are drawn in.
- **Scenes and what they hide go together.** `photos.ts` says where the edge is, and `photo.ts` draws
  up to it. A new scene needs both.
- **Phones' messages are capped at 1,024 characters** (`MAX_MESSAGE_LENGTH`), so sketches are sent as
  they're drawn, in numbered steps, at most `POINTS_PER_MESSAGE` points at a time. A step out of order
  is ignored. After a reconnect the phone sends the whole sketch again, and after a reload the game
  sends the phone its sketch back.
- **Player text never goes into `innerHTML` unescaped.** Use `esc()` or `textContent`.
- **`pid` means two things.** In `hello` and `you` it's the phone's private rejoin key. Everywhere else
  it's the public id. Never broadcast the key: a test guards this.
- **Game rules must run in browsers** (`src/game/browserSafe.test.ts`).
