# Mattbox Party Pack

A box of party games, and a landing page to start and join them, played like a game show: one **big screen**
shows the game to the room, and everyone plays on their own phone after joining with a
4-letter code.

- **Wobble:** a word hunt.
- **Gauntlet:** a battle royale of quick minigames.
- **Fuse:** a word bomb, passed round the room before it goes off.
- **Slapdash:** every phone goes on the table, and you hunt for your icon and slap it.
- **Mugshot:** glimpse a suspect, sketch them from memory, and see if the room can pick them out.
- **Squiggle:** take turns to draw a word while everyone else races to guess it.

## How it connects

By default the games are **peer to peer**: there is no game server to run or pay for.

- The site is plain static files. Any static host works (GitHub Pages, Cloudflare Pages, Netlify, a
  laptop running `npm run preview:static`).
- The **big screen's browser tab runs the game**. It's the same game code the Node server runs
  (`src/game/hub.ts`), loaded into the page (`client/party/localHost.ts`).
- **Phones connect straight to the big screen** over WebRTC data channels (`client/party/peer.ts`).
  On the same Wi-Fi, game traffic stays on the local network. That's the best way to play, but not
  required: a phone on another network can often join over the internet, if both networks allow it.
- WebRTC needs a matchmaker to introduce the two ends. This uses the free public
  [PeerJS](https://peerjs.com) signaling server: the big screen registers under its game code, and a
  phone that knows the code asks for it. Only a few KB of setup per phone goes through it, so the big
  screen and the phones need internet access to connect, but not to play.
- That server is **rate-limited**: too many phones joining at once from one network can block new ones
  for about an hour. See [docs/SIGNALING.md](docs/SIGNALING.md), and
  [docs/CLOUDFLARE.md](docs/CLOUDFLARE.md) for the plan to run our own.

There is also a **server mode** (`VITE_NET=server`). Every page connects to the Node server over a
WebSocket, which runs the games, as before. Use it to play with no internet access at all. See
[docs/ROADMAP.md](docs/ROADMAP.md) for where this is heading, including optional Cloudflare hosting.

### Staying up to date

Each deploy can change the pages, so every built page is stamped with its build
(`client/party/version.ts`):

- **Phones:** the big screen tells each phone which build it's running. A phone on an older page
  reloads once and rejoins by itself.
- **The big screen** looks for a newer build between matches. With nobody in the game it reloads by
  itself. Otherwise it shows an **Update ready** button, which restarts the game under the same code
  for phones to rejoin. It never interrupts a match.

The dev server doesn't stamp pages, so try this with `build:static` and `preview:static`. In server
mode only the big screen checks.

### When a connection fails

The landing page, the join screens and the lobbies have a small **Connection log** button. It shows what
this browser's connections did, with a **Copy log** button for sending it to whoever is fixing the game.
See [docs/SIGNALING.md](docs/SIGNALING.md#reading-a-connection-log) for how to read one.

- It covers the last 12 pages that connected, for up to a week, so it still works after the game is over.
- It has the build and commit, the browser, game codes, why each link failed or dropped, retries, and
  when the page was hidden or the network changed. It leaves out player names and IP addresses.
- It stays in the browser: nothing is sent anywhere.

## Run it

You need [Node.js](https://nodejs.org) 22.12 or later.

### Peer to peer (default)

```bash
npm install
npm run build:static     # the site, in dist/
npm run preview:static   # serves dist/ on your network at :4173
```

Or put `dist/` on any static host. Every push to `main` publishes it to GitHub Pages, at
<https://sawatdekrap.github.io/mattbox/> (`.github/workflows/pages.yml`). Open the site on the big screen, pick a game and press **Show on
this screen**. The QR code points at whatever address the big screen was opened at, so on a laptop,
open it at the laptop's network address (such as `http://192.168.1.20:4173`), not `localhost`. On a
hosted site, the public address just works.

**Keep the big screen's tab open, visible and awake: it is the game.** It holds a screen wake lock
where the browser allows it (only on `https://` or `localhost`), and asks before closing or
reloading while phones are connected. Host from a laptop or desktop browser (cast or plug into the
TV). Many smart-TV browsers have weak WebRTC support.

**A big screen nobody is using pauses itself.** After 10 minutes with no phones connected and no click
or key press, it asks "Still there?", stops taking new phones and lets the screen sleep. Any click or
key brings it back, normally with the same code.

**Networks that keep devices apart** (common on office, hotel and guest Wi-Fi, and possible on phone
hotspots): phones can't reach the big screen directly. The same goes for some mobile networks
and VPNs. A TURN relay would cover this, but we don't have a working one: the addresses of PeerJS's
public relays, in its default settings, no longer resolved in December 2026. If phones can't connect,
the join page says "Can't reach that game's big screen". Put both on the same normal Wi-Fi, or use server mode with a
tunnel (below).

### Server mode (offline, or as before)

```bash
npm install
npm run build      # the Node server, and the site built for server mode
npm start          # http://localhost:3000, or set PORT
```

Open the address on the big screen as above, using the computer's network address for phones. If the
network blocks traffic between devices, use a tunnel, such as
`cloudflared tunnel --url http://localhost:3000` or `ngrok http 3000`, and open the big screen at
the `https://` address it prints.

Or with Docker (server mode):

```bash
docker build -t party-games .
docker run --rm -p 3000:3000 party-games
```

**There is no login.** Anyone who can reach the server can start and join games, so put your own
access control in front of it if you host it somewhere public. Games live in memory: run exactly one
instance, and expect a restart to end them. Behind a path prefix, open it with a trailing slash.

## Playing

- **Start a game** from the landing page (`/`). Turn through the games with the arrows, the arrow
  keys, a swipe or the scroll wheel; each shows its name, a sentence and its player count. Turning
  shuts the Mattbox, a jack-in-the-box, and winds its crank with a clatter; stay on a game for a
  second and it springs open with a boing and something from that game (the sound button in the
  corner mutes it). **Start** (or Enter) turns that tab into the game's big
  screen. The Wi-Fi button explains how to play and why the same Wi-Fi works best, and the
  full-screen button hides the browser on the TV. The big screen shows a QR code, the address to
  type, and the game's **4-letter code**.
- **Join** by scanning the QR code, which opens the player page with the code filled in, or by
  opening the address and typing the code. On the landing page, **Got a code?** takes a code and
  opens the right game's page. So does a game's own join screen: a code for another kind of game takes
  the phone to that game's page, keeping the player's name. There's no public list of running games,
  in either network mode: you join by code.
- **Phones stay awake** while they're in a game, lobby included, where the browser allows it (it needs
  https).
- **Phones sleep and reload.** The player page reconnects by itself and rejoins as the same player.
  Once its "Reconnecting…" banner has been up for 5 seconds, it gets a **Join another game** button,
  which goes back to the join screen for a new code.
- **Reloading the big screen:**
  - Peer to peer: the game ran in that tab, so a reload starts a **fresh game of the same kind under
    the same code**, and phones rejoin it by themselves within a few seconds. Scores and rounds in
    progress are lost.
  - Server mode: the game lives on the server, so the big screen comes back to it unchanged (the code
    is in its address).
- **Kick a player** from the big screen's lobby, connected or not: click them, then **Kick**. Clicking
  them again lets them go. A kicked phone goes back to the join screen, and is only let back in if they
  join again.
- A party game **ends when its big screen leaves**: either straight away from the big screen's
  **End game** button (in the lobby and on the results), or once the big screen has been gone for
  `PARTY_HOST_GRACE_SECONDS` (30), so a reload or a Wi-Fi blip doesn't end it. Peer to peer, each
  phone keeps trying to reach the big screen for that long. Phones still in the game go back to the
  join screen and are told it ended. Phones coming and going never end a game.
- Each kind sets its own player limit (24 for every game), and can let in more connections than
  players (`maxConnections`), because a phone that reconnects keeps its old connection until the
  heartbeat drops it. Server mode runs at most `MAX_GAMES` (10) at once; peer to peer, each big screen
  runs one.
- Only the screen that started a game can be its big screen. Peer to peer, that's built in: phones
  can only ever join as players. In server mode the server gives that screen a secret host token,
  which the browser keeps in `localStorage`, so reloading the big screen or reopening its address
  (`<path>host.html?code=ABCD`) in the same browser brings it back. Opening that address anywhere else
  shows "Only the screen that started this game can show it", so knowing the code isn't enough to run
  or end someone's game.

### Wobble

A word hunt, ported from [Wobble](https://github.com/sawatdekrap/wobble-game). The big screen deals
a board of letter dice and everyone drags across them on their phone to spell words. When time's up, the big screen reveals every word found, shortest to longest,
with who found each, then shows a podium and the longest words nobody spotted.

- **Big screen:** settings (board size 3×3 to 10×10, timer, shortest word, and whether shared words
  score for everyone, score double when only one player found them, or cancel), the live round, and
  the reveal with pause, speed and skip. **End round now** goes on to the reveal, and **Stop match** (two clicks) goes back to the lobby. Click a player in the lobby to kick them. Keys: Enter starts, Space
  pauses the reveal, F changes its speed, S skips to the results.
- **Players:** drag from die to die, diagonals included, and let go to submit. Slide back to undo a
  letter. The first player to join can also start rounds from their phone. On big boards, pinch to
  zoom.
- **Scoring:** 3–4 letters score 1, 5 score 2, 6 score 3, 7 score 5, 8 score 11, then +4 per letter.
  The server checks every word: real (the ~275,000-word Letterpress list plus a few house words in
  `EXTRA_WORDS`), connected and long enough.
- **Pages:** `client/wobble/index.html` (players) and `host.html` (big screen), in TypeScript
  (`play.ts`, `host.ts` and the shared `common.ts`). Their messages to and from the game are typed
  in `src/game/wobble/messages.ts`. The connection is shared TypeScript in
  `client/party/connection.ts`.
- **Server:** `src/game/wobble/` (rules, board solver and dictionary).

#### Wobble's dictionary

The word list is stored as a DAWG: a trie whose identical branches are stored once, so shared
endings like "-ings" and "-ed" cost nothing per word. `Dictionary` in
`src/game/wobble/dictionary.ts` holds it as a `Uint32Array` with one entry per edge (letter,
end-of-word flag, last-in-node flag and the child node's index). The board solver walks it
alongside the board and stops as soon as no word starts with the letters so far.

- **Built ahead of time and committed.** `npm run build:dictionary` (`scripts/buildWobbleDictionary.ts`)
  builds `src/game/wobble/words.dawg` from `an-array-of-english-words` plus `EXTRA_WORDS`, and
  `npm run build` copies it into `out/`. After changing either list, run it and commit the new file. A
  unit test rebuilds the dictionary from the lists and fails while the committed file is out of
  date.
- **Why a committed binary:** dev, tests and production all load the same file, with no fallback
  that builds it at runtime. The cost is a ~750 KB binary in the diff whenever the word lists
  change, which is rare. The word list package is a dev dependency, so it isn't in the image.
- **Size:** 274,932 words in ~188,000 edges, 753 KB on disk. In a local run, hosting Wobble and
  playing three 10×10 rounds raised the server's memory by 13–17 MB. The previous version (a `Set`
  and a sorted array of strings, built from the JSON word list at runtime) took 86–95 MB, and
  needed a higher memory limit. The new one also loads in about 15 ms instead of 130 ms, and solves
  boards about 3× faster (about 2 ms for a 10×10 board).
- **Loaded only while Wobble or Fuse is played.** Fuse checks words against the same list. The
  dictionary itself holds about 1.5 MB. Wobble games share one copy (`leaseWobbleDictionary`): it
  loads when the first one starts and is dropped when the last one ends.

### Gauntlet

A battle royale of ten-second minigames. Everyone starts with **3 lives**. Each round the big screen
shows a minigame's title and a one-line instruction for 4 seconds, then everyone plays it on their
phone. Anyone who misses the round's **bar** loses a life, and at 0 lives they're out. Players
who are out keep playing, and one who comes first in a round, ties included, gets a life back. The bar rises slowly, round by round, and from round 8 every minigame plays a harder variant, so
the first rounds are easy and lives go faster and faster. The last player standing wins.

| Minigame     | How to play                                                                                                                                                                                                                                                                                                                                                                                                                                                          | Score (better)              | Harder variant (round 8 on)                                                                                                                                                                                           |
| ------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | --------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Zero In      | A timer counts down from 5 and fades out after 2 seconds. Tap when it reads zero.                                                                                                                                                                                                                                                                                                                                                                                    | Seconds off (lower)         | The time jumps (a pop such as "+1s" or "−0.5s"), and later it fades sooner.                                                                                                                                           |
| Slice        | Drag two dots so the line through them cuts off the share shown (such as 37%) of a shape. Shares are odd numbers after round 1, and dented shapes (an L, a star, a heart) mix in.                                                                                                                                                                                                                                                                                    | % off (lower)               | Stranger shapes, squashed or stretched: long arms (a splat), caves (a C, a snail) or holes (a ring, a cheese).                                                                                                                |
| Tile Dash    | Tap the dark tile in the bottom row, as fast as you can. A wrong lane freezes you for 0.6s.                                                                                                                                                                                                                                                                                                                                                                          | Tiles tapped (higher)       | Some rows have two dark tiles, and a wrong tap freezes you for 0.9s.                                                                                                                                                  |
| Whack-a-Mole | Moles pop up out of six holes in a garden. Tap one to whack it before it sinks back down. Bunnies (and garden gnomes from round 4) pop up too: whacking one costs a point. Each round more pop up at once (2, then 3, then 4), they stay up for less time (1.15s down to 0.5s), and the bar rises to 18. From round 5 moles fake out: one peeks out and ducks back down (it can't be whacked), and something, often a non-mole, pops up in that hole straight after. | Moles (higher)              | Bombs join in, and whacking one costs two points. Bunnies and gnomes can come up in a mole mask (button eyes, ears or hat still showing), and more of them do each round. Up to a third of what pops up isn't a mole. |
| Candy Jar    | Each tap drops a candy in. The jar's done once it sits at 100 for 0.6s. Each tap past 100 spills and adds a whole second, which runs down before the jar counts. The lid rattles then slams shut now and then, and a tap on it knocks a candy out. It runs for 15 seconds.                                                                                                                                                                                           | Seconds (lower)             | The lid shuts more often with less warning, every couple of seconds by the hard rounds.                                                                                                                               |
| Head Count   | A crowd of shapes flashes up for about 1.5s, then vanishes. Punch in how many on the keypad.                                                                                                                                                                                                                                                                                                                                                                         | % off (lower)               | More shapes (up to 40) in three sizes and mixed kinds, flashed for under a second.                                                                                                                                    |
| Quick Maths  | Solve primary-school sums one after another on the keypad: within 20, and the 2, 5 and 10 times tables. A wrong answer locks the keypad for 0.4s.                                                                                                                                                                                                                                                                                                                    | Correct (higher)            | Mostly the bar rises. Now and then a tricky one: a takeaway that borrows (83 − 7) or a table from 3 to 9.                                                                                                             |
| Quick Draw   | A gunslinger duel. Wait for "DRAW!", then tap to fire. Firing early costs 0.5s and jams your gun.                                                                                                                                                                                                                                                                                                                                                                    | Seconds (lower)             | Twitches (a hand, a tumbleweed, a crow, a bell) bait early shots, and the wait is sometimes very short or very long.                                                                                                  |
| Cup Shuffle  | A ball hides under a cup, the cups shuffle (the ball hidden until they stop), and you tap the one hiding it.                                                                                                                                                                                                                                                                                                                                                         | Found it or not             | More swaps, faster, with fake-out swaps of the same pair. Hard mode has 4, then 5 cups.                                                                                                                               |
| Balloon Pump | Tap the left and right pumps in turn to blow up a balloon that grows absurdly large. The same side twice stalls you.                                                                                                                                                                                                                                                                                                                                                 | Pumps (higher)              | The bar rises. Hard mode adds a slow leak and longer stalls.                                                                                                                                                          |
| Pack It      | Drag boxes into a crate until it's full, then the next crate arrives. Tap a box to turn it. Lasts 15 seconds.                                                                                                                                                                                                                                                                                                                                                        | Crates (higher)             | Bigger crates with more pieces of similar sizes. Hard mode starts some pieces turned the wrong way.                                                                                                                   |
| Trace It     | A shape shows, then vanishes as soon as you start drawing it from memory in one stroke.                                                                                                                                                                                                                                                                                                                                                                              | % off (lower)               | Trickier shapes: stars, spirals, lightning bolts. Hard mode turns them any way and shows them off-centre.                                                                                                                        |
| Chess Sweep  | One white piece on a 4 × 4 board takes black pawns; every move must capture, and legal captures light up. Clear the board and the next one slides in; get stuck and it resets.                                                                                                                                                                                                                                                                                       | Boards (higher)             | None: only the bar rises (a few more pawns come in over the first rounds).                                                                                                                                            |
| Dart Wheel   | Tap to throw darts into a spinning wheel. Hitting another dart or a pin stuns you for 0.8s; fill a wheel and the next arrives.                                                                                                                                                                                                                                                                                                                                       | Darts (higher)              | The spin gets wilder a level at a time: its speed drifts, then it slows and turns back, more often and more sharply. More darts per wheel, more and bigger pins.                                                      |
| Red Light    | Hold anywhere to run while the watcher looks away; let go when it turns. Still moving 0.4s into red and you're caught (0m). Phones show your place live.                                                                                                                                                                                                                                                                                                             | Metres (higher)             | Fake-out turns, shorter warnings and a shorter grace (0.2s).                                                                                                                                                          |
| Goalkeeper   | Strikers blast balls at your goal. Tap the left or right of the screen to dive a slot that way (left, centre, right) and be in the ball's slot when it reaches the line. Each round brings more shots, flying faster and closer together, and early rounds mark where each ball will land.                                                                                                                                                                           | Saves (higher)              | Some shots swerve late into the next slot, more of them every round.                                                                                                                                                  |
| Birdwatching | Drag to look around a big tree, turn the focus ring until a bird is sharp, and press the shutter. A bird counts once, when it's perched, wholly in frame, not behind leaves and in focus: one bird per photo. More birds, smaller, over more depths and with a tighter focus as rounds go on. Lasts 15 seconds.                                                                                                                                                      | Birds photographed (higher) | Birds come and go: they land for a few seconds, fly off and may come back elsewhere. No focus-confirm light.                                                                                                          |
| Pizza Maker  | Order tickets hang on a rail; tap the topping bins to put each portion on the pizza. An exact match is served and the next order comes up; a topping not on the order, or one too many, bins the pizza and locks the tray for 0.65s. Orders grow from one or two toppings to up to 8 taps, with doubles from round 4. Lasts 15 seconds.                                                                                                                              | Pizzas, to a tenth (higher) | Tickets are words only, and triples come in. The tray holds 8, and every order one bin swaps its topping for a new one (it glows, tagged "New!").                                                                     |

- **Rounds:** intro (4s), play (about 10s), results (6.5s). Play ends early once every connected
  player still in has locked in a score, so Zero In and Slice rounds are often much shorter.
- **The bar** for each minigame is `threshold()` in `src/game/gauntlet/minigames.ts`. Players exactly
  on the bar are safe. A player who sends no score (a phone asleep or offline) misses it, but the
  last score a phone sent counts, so dropping out late in a round can still pass.
- **There's always a winner:** if everyone still in would lose their last life in the same round,
  the best of them (ties included) keep it and are shown as "Saved". A match started by one player
  is practice: it runs until they're out.
- **The big screen picks the minigames** in the lobby, one at a time or all at once, and remembers the
  pick for next time. A match needs at least one.
- **Tutorials:** with the lobby's **Tutorials** switch on (it is at first, and the big screen remembers
  it), the first time a minigame comes up in a party its round starts with a tutorial. Its title and
  instruction come up first, saying a tutorial is on its way. Then phones play a scripted demo of it while
  the big screen says "Look at your phone!", and the title comes back with the countdown to play. Players
  can vote to skip it with the Skip button on their phones: the big screen shows the votes, and it's
  skipped once everyone connected has voted. Every minigame
  has one, listed in `TUTORIALS` in `src/game/gauntlet/tutorials.ts`. It's the same in every round and
  covers the harder rounds' surprises too.
- **Minigames are dealt** from a fresh shuffle of the picked ones each pass, never the same one twice in a
  row.
- **Who plays where:** the server runs the match: it picks the minigame, its seed and the bar, keeps
  time and takes lives. Each phone plays the minigame itself, so taps aren't delayed by the network,
  and reports its score. Every phone builds the same shape, tiles, moles and time jumps from the
  round's seed. Scores are clamped to each minigame's range, but a modified client could still send
  a good one. That's fine for a party game.
- **Big screen:** live counts for Tile Dash, Whack-a-Mole, Candy Jar, Quick Maths, Balloon Pump, Pack It,
  Chess Sweep, Dart Wheel, Red Light, Goalkeeper, Birdwatching and Pizza Maker, and a tick for each
  player who has locked in. Phones also send milestones (every 10 tiles, a freeze, a wrong whack or a
  bomb, a half-full or full jar, a spill, a goal let in, a bird snapped, a pizza
  served or binned), which pop up on that player's card with a sound. Good ones stamp a medal on the card
  for the rest of the round, and slips stamp a red cross. Results land row by row with a dashed line for the bar, then lost hearts break and anyone
  knocked out is stamped "Out!". Results also show how each player got there: everyone's cut on a
  small copy of Slice's shape, everyone's Zero In tap on an early-to-late line, and misses, wrong whacks
  or candies spilled. **Stop match** (top right, two clicks) goes back to the lobby. Enter starts a match.
- **Sound:** everything is synthesised in `client/gauntlet/audio.ts`, with no audio files. The big
  screen plays music that changes with each phase and speeds up as rounds go on, plus effects.
  Browsers only start sound after a click or key press, so the big screen asks for one; the sound
  button (top right) switches between music and sound, sound only, and muted. Phones play effects
  only.
- **Phones:** the first player to join (the VIP) can also start a match. Players who join during a
  match wait for the next one. A phone that reconnects mid-round picks up where the round is, and
  doesn't replay a minigame it has already locked in.
- **Pages:** `client/gauntlet/index.html` (players) and `host.html` (big screen), in TypeScript.
  Everything is drawn as SVG and CSS, and the sounds are synthesised, so there are no asset files.
- **Adding a minigame:** add its id and `MINIGAMES` entry (title, instruction, which way is better,
  score range), its `threshold()`, `durationMs()` and formatting, and a seeded plan if it needs one,
  in `src/game/gauntlet/minigames.ts`. Then add its phone side to `RUNNERS` in
  `client/gauntlet/games/index.ts` and its intro icon to `ICONS` in `client/gauntlet/common.ts`.
  Then build its tutorial. TypeScript flags each place that's missing.
- **Tutorials for minigames:** every minigame must have one. The rules, the hand gestures and how to
  build one are in [`client/gauntlet/tutorial/README.md`](client/gauntlet/tutorial/README.md).

### Fuse

A word bomb. The big screen shows a bomb in the middle of a ring of players, with a few letters on it
(a prompt, such as ING or THY). Whoever holds the bomb types a word containing those letters,
together and in order, on their phone. The room watches them type it, and a good word passes the
bomb to the next player round the ring. Wrong words cost only time. The bomb's fuse is hidden and keeps
burning from player to player: whoever holds it when it goes off loses a life, and the last player
with lives left wins.

- **Words:** must contain the prompt, be longer than it (the prompt alone doesn't count), be in
  Wobble's dictionary, and not have been played yet this match. In words of 5 letters or more, one
  slip onto a neighbouring key is forgiven, when only one real word fits, and the phone and big
  screen show the word it counted as. A real word is never changed into another.
- **The fuse:** a secret random time (Short 8–20 s, Classic 15–40 s, Long 25–60 s), lit at the start
  and after every explosion. Each word adds up to 2, 3 or 4 s, less the more is left, and never past
  the fuse's longest. A word that leaves less than a turn's minimum (5, 8 or 10 s) tops it up, so
  everyone gets a few seconds with the bomb.
- **Explosions** play out in steps, about 9 seconds in all, on the big screen and phones together:
  the bang, then the holder loses a life (or is out), then "It could have been" with up to three
  words that fit, then the first is played for them as a consolation. Then the next player gets new
  letters.
- **Letters:** every 2- and 3-letter chunk, sorted by how many words contain it. **Rising** (the
  default) starts easy and gets harder as words are played; Easy, Medium and Hard stay put.
- **Bonus lives:** use every letter of the alphabet except J, Q, X and Z, over as many words as it
  takes, to earn a life, up to 3. The phone's keyboard marks the letters you still need.
- **Reactions:** everyone without the bomb, including players who are out, can send emoji that float
  up from their seat on the big screen.
- **Results:** the longest word, and up to three highlights picked from Closest shave (the least
  fuse left), Quickest draw, Hardest letters (the rarest ones played) and Most heckled (the most
  reactions while holding the bomb), shared round different players where possible. Phones show any
  you won.
- **Big screen:** settings (lives 1–3, fuse, letters), the ring of players, the bomb, the holder's
  word as they type it, and the results. Click a player in the lobby to kick them. **Stop match** goes back to
  the lobby. Enter starts a match.
- **Phones:** their own keyboard on your turn (keys act on touch down, a touch between keys takes
  the nearest, and holding delete clears the word), and
  your bonus letters and reactions otherwise. The VIP can start matches. Players who join mid-match
  wait for the next one, a phone that's away is skipped, and a phone that reloads mid-turn still has
  the bomb. One player plays solo until the bomb gets them.
- **Pages:** `client/fuse/index.html` (players) and `host.html` (big screen), in TypeScript. Rules in
  `src/game/fuse/`.

### Slapdash

Everyone puts their phone face up in the middle of the table, and together the phones are the board.
Each player is an icon in a colour, which can light up on **any** phone. Joining gives you yours.
Once a match is started, the big screen acts out how to play, which can be skipped. Then every phone
shows a big button, and it begins when all of them are being held down at once.

| Mode        | How to play                                                                                                                                                                                                                                  | Players |
| ----------- | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | ------- |
| Rush        | Each phone is two halves, lit with someone's icon or dark. Tap yours and it goes dark, then pops up somewhere else, faster and faster. Tap someone else's and they get the point. Most taps in 30, 60 or 90 seconds wins.                    | 1–24    |
| Echo        | Everyone plays as a team. Icons hop from phone to phone, a different player's each time. Then play it back together, each tapping the phone where their icon was, in order. Each run is a hop longer. A mistake costs one of 3 shared lives. | 1–24    |
| Elimination | Dark phones, and maybe a few tricks, for a few seconds or more. Then everyone's icons light up at once. The slowest to be tapped is out, until one is left.                                                                                  | 2–24    |

- **Big screen:** the mode and match length, who's holding their phone, then a card for each player
  with their score, whose go it is and who's out. Click a player in the lobby to kick them.
  **Stop match** goes back to the lobby. Enter starts a match.
- **Phones:** the first player to join can pick the mode and start from theirs. Phones ask the screen
  to stay on, where the browser allows it (`https://` only). One that locks or drops out has its
  icons moved to the others, and its owner plays on. They go full screen where the browser can.
  iPhones can't, so there the pads keep clear of the browser's bars.
- **Shared moments fill every phone:** the winner's icon and name, a red cross when Echo's team gets
  one wrong, and whoever just went out in Elimination.
- **Pages:** `client/slapdash/index.html` (players) and `host.html` (big screen), in TypeScript.
  Rules in `src/game/slapdash/`, with a file for each mode.

### Mugshot

A police sketch game for 2 to 24 players. Everyone is split into groups, one for each suspect.

1. **Remember:** you get 10 seconds with a photo of your group's suspect, partly hidden. Everyone in
   the group sees them from a different spot, so each sketch adds something.
2. **Sketch:** you have a minute to draw them, with thin and thick brushes, fill, undo and any colour.
3. **Lineup:** one suspect at a time, six faces line up on the big screen. Everyone who wasn't in that
   group has a minute to look through the sketches on their phone and pick who it is.
4. **Reveal:** more than half of the votes catches the suspect. A tie, or less, and they get away.
   With two players, it's just whether the other one gets it right.
   Then the big screen shows what each artist saw beside what they drew.

- **Rounds:** 1 to 3 (default 3), with new groups each round.
- **Suspects:** Rising (the default) starts with six strangers, and each round they look more alike and
  the photos hide more. Or stay on one level: Obvious, Clear, Tricky, Sly or Fiendish.
- **Reactions:** anyone can react to a sketch (heart, surprise, thinking, ??). The artists also pick a
  word for "This sketch made me feel…", shown at the reveal. The sketches with the most of each
  reaction are shown in the results.
- **Only the faces count.** Height, size and how they fidget are different for each suspect in the
  lineup, but they're never a clue.
- **Big screen:** Skip ahead ends the current step, and Stop match goes back to the lobby.
- **Pages:** `client/mugshot/index.html` (players) and `host.html` (big screen), in TypeScript. Rules
  in `src/game/mugshot/`.

### Squiggle

Draw and guess, for 2 to 24 players, and best with 3 or more.

1. **Pick:** when it's your turn, pick one of three words on your phone. You have 10 seconds.
2. **Draw:** draw it on your phone, with thin and thick brushes, fill, undo and any colour. The big
   screen shows it as you go. No words or letters.
3. **Guess:** everyone else types guesses on their phone. Wrong ones go up on the big screen for
   everyone to see. A letter or two fills in as time runs down.
4. **Score:** the first to get it earns 100, then 90, 80 and so on, down to 50. The drawer earns up to
   100, by the share of players who got it.

- **Rounds:** 1 to 3, and everyone draws once a round. The default is 2, or 1 with more than 8 players.
- **Drawing time:** 45, 60 (the default) or 90 seconds. It ends early if everyone gets it.
- **Words:** Easy (the default), Medium, Hard, or Rising, which gets harder each round. There are over
  500 of each, and the big screen remembers which it has used, so they don't repeat until they run out.
- **Dropping out:** a drawer has 10 seconds to come back. If nobody had got it, they get another go at
  the end of the round.
- **Reactions:** once you know the word you can react to the drawing. The results show every drawing,
  with the room's favourite first.
- **Big screen:** Skip ahead ends the current step, and Stop match goes back to the lobby.
- **Pages:** `client/squiggle/index.html` (players) and `host.html` (big screen), in TypeScript. Rules
  in `src/game/squiggle/`.

## Development

```bash
npm run dev:client:local    # peer to peer: Vite on :5173 with hot reload, and its own signaling server.
npm run dev:client          # the same, with PeerJS's public signaling server (rate-limited), as when live.
npm run dev                 # server mode: game server on :3000 (restarts on change)...
npm run dev:client:server   # ...and Vite on :5173 in server mode (proxies /ws to :3000)
npm run typecheck
npm test
```

Add `-- --host` to a `dev:client` command for phones to reach it. To try peer to peer on one
computer, open the big screen in one tab and the player page (`/gauntlet/?code=ABCD`) in another.

| Path                              | Purpose                                                                                       |
| --------------------------------- | --------------------------------------------------------------------------------------------- |
| `src/index.ts`, `app.ts`          | HTTP server (server mode): the built client and `/health`                                     |
| `src/game/hub.ts`                 | Lobby, hosting and entering games: the same code on the server and in a big screen            |
| `src/game/server.ts`              | Server mode: WebSockets into the hub, heartbeat                                               |
| `src/game/protocol.ts`            | Messages, limits and the list of games, shared with the client                                |
| `src/game/party.ts`               | One running game's code, connections and host token                                           |
| `src/game/random.ts`, `timers.ts` | Web Crypto randomness and timer helpers, so game rules run in browsers                        |
| `src/game/wobble/`                | Wobble's rules, board solver and dictionary (`dictionaryFile.ts` reads it in Node)            |
| `src/game/gauntlet/`              | Gauntlet's match rules, and its minigames' plans, bars and scoring                            |
| `src/game/fuse/`                  | Fuse's rules, and its prompts (sorted by how many words fit) and example words                |
| `src/game/slapdash/`              | Slapdash's players, table of phones, and a file of rules for each mode                        |
| `src/game/mugshot/`               | Mugshot's rules, its suspects and lineups, and what each photo hides                          |
| `src/game/squiggle/`              | Squiggle's rules, words and guess checking                                                    |
| `src/game/sketch/`                | Checking what phones draw, for Mugshot and Squiggle                                           |
| `client/index.html`               | The landing page: `main.ts` and the modules it imports, and `landing.css`                     |
| `client/party/connection.ts`      | The game pages' link: host or enter by code, reconnects, gives up when the big screen is gone |
| `client/party/localHost.ts`       | Peer to peer: the game server inside the big screen's tab                                     |
| `client/party/peer.ts`            | Peer to peer: PeerJS settings, phones' data channels, heartbeat                               |
| `client/party/gamePage.ts`        | Taking a phone to the right page when its code is for another kind of game                    |
| `client/party/leaveGame.ts`       | The Join another game button, for phones that have lost their big screen                      |
| `client/party/version.ts`         | The page's build, and reloading when a newer one is published                                 |
| `client/party/hostUpdates.ts`     | When a big screen updates itself, and its Update ready button                                 |
| `client/party/socket.ts`          | The link types, and server mode's WebSocket                                                   |
| `client/wobble/`                  | Wobble's player page (`index.html`) and big screen (`host.html`)                              |
| `client/gauntlet/`                | Gauntlet's player page, big screen, and each minigame's phone side                            |
| `client/fuse/`                    | Fuse's player page (`index.html`) and big screen (`host.html`)                                |
| `client/slapdash/`                | Slapdash's player page (`index.html`) and big screen (`host.html`)                            |
| `client/mugshot/`                 | Mugshot's player page, big screen, and the drawing of faces, photos and sketches              |
| `client/squiggle/`                | Squiggle's player page (`index.html`) and big screen (`host.html`)                            |
| `client/sketch/`                  | The drawing pad, for Mugshot and Squiggle                                                     |
