# Mattbox Party Pack

Party games played like a game show. One **big screen** (a laptop on the TV) shows the game to the
room, and everyone plays on their own phone after joining with a 4-letter code or a QR code. Nothing
to install, no accounts.

**Direction: free, local, peer-to-peer play.**

- The site is static files.
- The big screen's browser tab runs the game.
- Phones connect straight to it over WebRTC. The same Wi-Fi is best, but phones on other networks can
  often join too: keep that working.
- There's no game server to host or pay for.

Prefer changes that keep it that way. Nothing is ruled out, but anything that needs a backend or an
online service is a bigger decision: raise it with the user rather than slipping it in. A Node server mode exists for playing
without internet. Optional Cloudflare hosting is a later idea. Both are in
[docs/ROADMAP.md](docs/ROADMAP.md).
Ideas we've tried and put away for now, with what's needed to pick them back up, are in
[docs/SHELF.md](docs/SHELF.md).

How it all fits together, how to run it, and the player-facing rules of each game are in
[README.md](README.md).

## The games

Each game has a short summary here and full docs in its folder. Read the game's `AGENTS.md` before
changing it, and [docs/STYLE.md](docs/STYLE.md) before changing how anything looks, sounds or reads.

### Wobble: [client/wobble/AGENTS.md](client/wobble/AGENTS.md)

A word hunt. The big screen deals a board of letter dice, and everyone drags across them on their
phone to spell words before the timer runs out. Then the big screen reveals every word found,
shortest to longest, with who found each, and ends on a podium. Theme: a toy-box tabletop, with
ultramarine and bone-white dice. Written in TypeScript, ported from the original standalone game.

### Gauntlet: [client/gauntlet/AGENTS.md](client/gauntlet/AGENTS.md)

A battle royale of 18 ten-second minigames played on phones: whack moles, pump a balloon, quick-draw
duels, and so on. Miss the round's bar and lose one of 3 lives. The bar rises every round, and the
last one standing wins. Every minigame has a scripted tutorial. Theme: a late-night arcade, with flat
vector shapes and chunky ink outlines. Written in TypeScript.

### Fuse: [client/fuse/AGENTS.md](client/fuse/AGENTS.md)

A word bomb. The bomb goes round a ring of players on the big screen with a few letters on it, and
whoever holds it types a word containing them on their phone, live for the room to see, to pass it
on. Its fuse is hidden and keeps burning from player to player: if it goes off in your hands you
lose a life, and the last one standing wins. Letters get harder as the match goes on, and everyone
without the bomb can heckle with reactions. Theme: a cartoon bomb on a velvet-plum stage. Checks
words against Wobble's dictionary. Written in TypeScript.

### Slapdash: [client/slapdash/AGENTS.md](client/slapdash/AGENTS.md)

Everyone's phones go face up on the table and together become the board. Each player is an icon in a
colour that can light up on any phone, and play starts once every phone's button is held down. Three
modes: Rush (tap your icon wherever it pops up), Echo (play back its hops from phone to phone, as a
team with 3 lives) and Elimination (slowest to spot theirs is out). Each starts with a scripted intro
on the big screen. Theme: phones on a dark walnut table, lit up like
arcade pads. Written in TypeScript.

### Mugshot: [client/mugshot/AGENTS.md](client/mugshot/AGENTS.md)

A police sketch game for 2 or more. The players split into groups, one for each suspect. Each player
gets 10 seconds with a different, partly hidden photo of their group's suspect, then a minute to draw
them. Then six faces line up on the big screen, and everyone else picks the culprit using the sketches
on their phones: more than half of the votes catches them. Theme: a police lineup in olive and cream.
Written in TypeScript.

### Squiggle: [client/squiggle/AGENTS.md](client/squiggle/AGENTS.md)

Draw and guess, for 2 or more. Players take turns to draw a word on their phone, which the big screen
shows as they draw, while everyone else types guesses. The sooner you get it the more you earn, and the
drawer earns by how many get it. Words are Easy, Medium or Hard, from our own list. Theme: an art class
with brick-red walls, with an easel, a register and a corkboard. Written in TypeScript.

## Commands

```bash
npm run dev:client:local # Vite dev server on :5173, peer to peer. Add `-- --host` for phones.
npm run dev:client       # The same through PeerJS's public server, as on the live site. Rate-limited.
npm test                 # vitest
npm run typecheck        # server and client tsconfigs
npm run format           # Prettier (TypeScript)
npm run build:static     # the site, into dist/
```

**Use `dev:client:local` for testing.** PeerJS's public server can block a whole network for about an
hour after too many connections: see [docs/SIGNALING.md](docs/SIGNALING.md). The plan for running our
own is in [docs/CLOUDFLARE.md](docs/CLOUDFLARE.md).

**To try a change in a browser,** run `npm run dev:client:local`. Open a game's big screen
(`/gauntlet/host.html`) in one tab and its player page (`/gauntlet/?code=ABCD`) in another. Peer to
peer works between two tabs on one computer.

## How the code is organised

| Where                                | What                                                                                                                              |
| ------------------------------------ | --------------------------------------------------------------------------------------------------------------------------------- |
| `src/game/protocol.ts`               | Messages, limits and `PARTY_KINDS` (the list of games), shared with the client                                                    |
| `src/game/hub.ts`                    | Lobby and parties, independent of transport. Runs in the big screen's tab or in Node                                              |
| `src/game/party.ts`                  | One running game: its code, connections and the `PartyGame` interface every game implements                                       |
| `src/game/partyGames.ts`             | Creates each kind of game                                                                                                         |
| `src/game/<game>/`                   | A game's rules. The referee: phones only draw what it says and send input                                                         |
| `src/game/sketch/`, `client/sketch/` | Drawing on a phone, for the games that do: Mugshot and Squiggle                                                                   |
| `client/party/`                      | How pages connect: `connection.ts`, `peer.ts` (phones), `localHost.ts` (big screen runs the game). `clock.ts` is the game's clock |
| `client/<game>/`                     | A game's pages: `index.html` (phone) and `host.html` (big screen)                                                                 |
| `client/index.html`, `games.ts`      | The landing page: turn through the games on the Mattbox, start one, or join by code                                               |
| `src/index.ts`, `src/game/server.ts` | Server mode only: Express and WebSockets into the same hub                                                                        |

## Rules for every change

- **Game rules run in the browser.** Everything under `src/game` (except `server.ts` and
  `wobble/dictionaryFile.ts`) runs in the big screen's tab:
  - No Node APIs: no `node:*` imports, `Buffer`, `process` or `timer.unref()`.
  - Use `random.ts` and `timers.ts` instead.
  - `src/game/browserSafe.test.ts` enforces this, because the client typecheck can't.
- **Players play on phones.** Touch is the only supported input for players. Don't build mouse,
  keyboard or desktop play, and don't rely on what exists of it. The big screen shows the game and
  takes the host's controls (clicks, plus optional keyboard shortcuts).
- **Phones are untrusted.** Every message from a page goes to the game's `handle()`. Check every
  field, clamp numbers, and whitelist ids. Only the big screen (or the VIP, where a game allows it)
  can start, stop or change settings.
- **Phones sleep and come back.** A player who reconnects must pick up where they were, as the same
  player. Test it: reload a player tab mid-round. The connection keeps phones' screens on while
  they're in a game (`client/party/phoneAwake.ts`), where the browser allows it.
- **Any join screen takes any game's code.** `connection.ts` sends the phone to the right game's page
  (`client/party/gamePage.ts`) with the name saved under `<game>.me`, so every game's phone page keeps
  its player there, with a `name`. The page needs a `#conn` banner too, for the way out of a lost game
  (`client/party/leaveGame.ts`).
- **A match takes every phone with it.** Someone changing their name when it starts goes into the
  match like everyone else, and what they'd typed is kept.
- **The big screen can reload too.** Peer to peer, that starts a fresh game under the same code and
  phones rejoin it. Don't assume game state survives a reload.
- **Idle big screens pause.** With no phones connected and nobody touching it for 10 minutes, a big
  screen leaves signalling and shows "Still there?" (`client/party/hostIdle.ts`). It's shared by every
  game, and its cover catches the key or click that brings the screen back.
- **Old and new pages meet.** After a deploy, a phone can have a different build from its big screen.
  They sort it out by reloading (`client/party/version.ts`), but only if they can still connect: keep
  `enter-party`, `party-entered` and `PEER_ID_PREFIX` working with older pages.
- **A room taps all at once.** Games tell everyone their state through `StateBatch`
  (`src/game/stateBatch.ts`), which sends changes that come close together as one. Give it a `moment`
  that changes whenever screens must hear straight away, such as a new phase or turn.
- **Log what connections do.** Anything new that can fail or drop a link says so through `netLog`
  (`client/party/netLog.ts`), which players copy from the "Connection log" button. Never log names, IP
  addresses or tokens. The button goes in `#s-join`, `#s-lobby` and `#h-lobby`, so every game's pages
  need those ids, and it never shows during a match.
- **No asset files.** Draw with SVG and CSS, synthesise sound, use the bundled fonts. See
  [docs/STYLE.md](docs/STYLE.md).
- **Keep docs current.** If a change alters how a game plays, looks or sounds, update that game's
  `AGENTS.md` and the README's rules for it in the same change.
- **Before finishing:** `npm test`, `npm run typecheck` and `npm run format`, and try it in two
  browser tabs.

## Adding a new game

1. **Design it for the room.**
   - The big screen shows the shared moment (the board, the reveal, the scores).
   - Phones take each player's input, by touch.
   - It takes up to 24 players, and its big screen reads well with all 24. Someone can join late
     or drop out.
   - It works from 1 player, unless the design needs others. Then it can set a minimum:
     `minPlayers` in `PARTY_KINDS`. The landing page shows it. The game has to refuse to start below
     it, and show "Waiting for N more players", as Mugshot does. (Slapdash has a minimum per mode,
     in its own `MODES`.)
   - Pick a one-line theme and a palette that fills the roles in [docs/STYLE.md](docs/STYLE.md).
2. **Rules:** `src/game/<game>/game.ts`, a class implementing `PartyGame` (`connect`, `disconnect`,
   `handle`, `stop`, `playerCount`). Keep it browser-safe and tested. Drive its timers through
   overridable methods, as both games do, so tests can control time.
3. **Register it:**
   - Add an entry to `PARTY_KINDS` in `src/game/protocol.ts` (label, path, max players, and min players if it has one).
   - Add a factory in `partyGameFactory` (`src/game/partyGames.ts`).
   - Add its landing page entry to `GAME_CARDS` in `client/games.ts`: one sentence, and what springs
     out of the Mattbox for it (the jack, the pieces that fly out). Give those their colours as
     `.jib-mid.<game>`, and the name its colours as `.info.<game>`, in `client/landing.css`.
4. **Pages:**
   - Add `client/<game>/index.html` (phone) and `client/<game>/host.html` (big screen), both
     connecting through `connectParty('player' | 'host', …)` in `client/party/connection.ts`.
   - On every state, the big screen calls `setBetweenMatches`, so it can update itself between matches.
   - Add both to `build.rolldownOptions.input` in `vite.config.mts`.
5. **Docs:**
   - Add `client/<game>/AGENTS.md`, covering what it is, the flow, rules, look and feel, and rules
     for changes, plus a `CLAUDE.md` containing `@AGENTS.md`.
   - Add a section here, a section in the README, and a row in the theme and colour tables in
     `docs/STYLE.md`.
