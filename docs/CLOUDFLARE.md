# Moving to Cloudflare

**Status: planned, not started.** The site is on GitHub Pages and signalling is PeerJS's public
server. This is what we'd move, in what order, and what's ready for it.

**Why:** PeerJS's public server is rate-limited in a way a full room may run into, and we can't see or
change it ([SIGNALING.md](SIGNALING.md)). Running our own fixes that.

**What stays the same:** the game still runs in the big screen's tab and phones still talk straight to
it. Cloudflare only serves the files and makes the introductions, so play stays free and local.

## The shape of it

One Worker on one domain:

| Path       | Served by                                                          |
| ---------- | ------------------------------------------------------------------ |
| `/signal/` | The Worker, passing each game to its own Durable Object            |
| The rest   | Static assets: `dist/`, exactly as `npm run build:static` makes it |

**Signalling needs Durable Objects** even though the games don't. The big screen and a phone each hold
their own WebSocket, and separate Worker requests don't share memory, so something has to pass messages
between them. The way round it is a stock PeerServer on an always-on machine, behind a Cloudflare Tunnel.

It's a Worker with static assets rather than Cloudflare Pages because Durable Objects need a Worker,
and Cloudflare's own guides now move Pages projects this way. Requests for static files are free and
don't count towards the Worker's limits.

The site and signalling share an address, so the build needs only `VITE_SIGNALING=/signal/`. That's
the same setting and path `npm run dev:client:local` uses, so local play already exercises the pages'
half of this.

## The signalling Worker

It speaks PeerJS's protocol, so the pages keep using the PeerJS library.

| Request                                       | Answer                                               |
| --------------------------------------------- | ---------------------------------------------------- |
| `GET /signal/peerjs/id`                       | A random id, as text (not needed after step 2 below) |
| WebSocket `/signal/peerjs?key=…&id=…&token=…` | `OPEN`, or `ID-TAKEN` if another token holds that id |

| Message in                              | What to do                                                                               |
| --------------------------------------- | ---------------------------------------------------------------------------------------- |
| `OFFER`, `ANSWER`, `CANDIDATE`, `LEAVE` | Set `src` to the sender's id and pass it to `dst`                                        |
| An `OFFER` for an id that isn't there   | Send back `EXPIRE` with `src` set to that id: phones show it as "no game with that code" |
| `HEARTBEAT`                             | Nothing                                                                                  |

- **One Durable Object per game code.** Big screens are `mattbox-party-v1-ABCD`. Phone ids need the
  code in them too, such as `mattbox-party-v1-ABCD-<random>`, so the Worker can pick the object from
  the URL alone.
- **The same id with the same token** is a big screen reconnecting: it replaces its old connection. With
  a different token it gets `ID-TAKEN`. A reloaded big screen has a new token, and tries for 8 seconds
  to get its code back, so drop dead connections promptly.
- **Use WebSocket hibernation.** Memory is lost while an object sleeps, so keep each socket's id and
  token in its attachment. Answer heartbeats with `setWebSocketAutoResponse`, so they don't wake it.
- **Limits:** cap message size and connections per game, check `Origin` against our own site, and use
  the Workers rate-limiting binding keyed by game code and IP address together. It counts over 10 or 60
  seconds, so nobody would be shut out for an hour.
- **Say why.** Accept the WebSocket and send PeerJS's `ERROR` message with a reason before closing,
  because browsers hide the status of a refused one. The pages would need to read it.

## Who stays connected

Game traffic doesn't go through the signalling server, but one side does stay connected to it:

| Who        | WebSocket to the signalling server                                                                                                  |
| ---------- | ----------------------------------------------------------------------------------------------------------------------------------- |
| Phone      | Brief: it swaps a few KB of setup, then disconnects once its data channel opens                                                     |
| Big screen | Open for the whole game, so late joiners and phones that reconnect can find it. When idle it only sends a heartbeat every 5 seconds |

A big screen left with no phones and nobody touching it disconnects after 10 minutes, until someone
comes back to it ([SIGNALING.md](SIGNALING.md#what-we-use)).

If signalling goes down mid-game, play continues but nobody can join or rejoin. Networks that block
device-to-device links need a relay (TURN), which is separate: see [To decide](#to-decide).

## Cost

**Signalling should be free up to about 4,000 one-hour games a day. Hosting the games too would be free
up to about 28.**

Prices are from Cloudflare's docs in December 2026. Check the current
[Durable Objects](https://developers.cloudflare.com/durable-objects/platform/pricing/) and
[Workers](https://developers.cloudflare.com/workers/platform/pricing/) pricing first.

| What                    | Free plan         | Paid plan, $5 a month minimum                 |
| ----------------------- | ----------------- | --------------------------------------------- |
| Worker requests         | 100,000 a day     | 10 million a month, then $0.30 per million    |
| Durable Object requests | 100,000 a day     | 1 million a month, then $0.15 per million     |
| Durable Object duration | 13,000 GB-s a day | 400,000 GB-s a month, then $12.50 per million |
| Static files, bandwidth | Free              | Free                                          |

- A new WebSocket is one request, and 20 messages in count as one. Messages out are free.
- Past a free limit, requests fail until 00:00 UTC rather than costing money.
- Paid overages round up to the next million units.

### By traffic

**These are estimates, not measurements.** They assume one-hour games with 8 phones, spread evenly over a
30-day month. Each phone connects twice, using its own id (step 2 below). When the games are hosted too,
each phone sends about one message a second, which is a guess to check before relying on it.

| Games a day | Signalling only     | Games hosted too   |
| ----------- | ------------------- | ------------------ |
| 5           | $0                  | $0                 |
| 50          | $0                  | About $18 a month  |
| 500         | $0                  | About $96 a month  |
| 5,000       | About $5.50 a month | About $890 a month |

| One game uses           | Signalling only                | Games hosted too |
| ----------------------- | ------------------------------ | ---------------- |
| Durable Object requests | About 25 (75 with 24 phones)   | About 1,460      |
| Durable Object duration | Under 1 GB-s, with hibernation | 450 GB-s         |
| What runs out first     | Requests                       | Duration         |

- **Signalling with 24 phones** is free up to about 1,300 games a day.
- **Hosting costs are mostly running time.** The games' timers keep the Durable Object awake, and it's
  billed for 128 MB throughout. Past the paid allowance that's about $0.006 for each hour of play.
- **Signalling depends on hibernation.** Without it, the big screen's open WebSocket is billed for the
  whole game, and the free limit drops to the same 28 or so games a day as hosting.

## Keeping account details out of the repo

The repo is public. None of this is set up yet.

- **Fine to commit:** the Worker's code, and a `wrangler.jsonc` with its name, entry point and bindings.
- **Never commit:** the account ID, zone ID, tokens, keys or the domain. `account_id` is optional in the
  config: Wrangler also takes `CLOUDFLARE_ACCOUNT_ID` from the environment. The domain is still visible
  to anyone using the site.
- **Before adding a Worker,** ignore `.wrangler/` and `.dev.vars*`. `.gitignore` only covers `.env*`.
- **Log in with `wrangler login`,** which keeps its credentials outside the repo. Set Worker secrets with
  `wrangler secret put`.
- **Add a pre-commit check:** a secret scan, plus our own account ID and domain read from an ignored
  file. GitHub's push protection is on, but it won't catch those two.
- **Deploy by hand at first,** so GitHub holds no Cloudflare credentials. To automate it, use a narrowly
  scoped token in GitHub's encrypted secrets.
- **To test:** whether `wrangler deploy` keeps a custom domain that was added in the dashboard and isn't
  in the config. Its docs don't settle it.

## Steps

Signalling can move on its own first: leave the site on GitHub Pages and set `VITE_SIGNALING` to the
Worker's full URL. The `/id` request then needs CORS, unless step 2 has removed it.

1. **Done:** pages can use any signalling server (`VITE_SIGNALING`), with a local one to test against.
2. **Give phones their own ids** in `client/party/peer.ts`, with the game code in them. It works with
   PeerJS's server too, and takes each phone from two requests to one. One catch: the page tells
   "turned away" from "offline" by whether the `/id` request worked, so it needs another way first.
3. **Write the Worker** and its tests, and play against it with `wrangler dev`.
4. **Deploy to a `workers.dev` address** alongside GitHub Pages, and try a full room of real phones.
5. **Switch over:** point the domain at the Worker and change the GitHub Action to deploy there. Keep
   GitHub Pages up for a while, or send visitors on, because its address may be bookmarked.

**Going back** is a rebuild without `VITE_SIGNALING`, which returns to PeerJS's server.

## To decide

- **The domain.** Codes would stay valid only on the site they were made on.
- **TURN**, the relay for networks that keep devices apart. Moving signalling doesn't change it, and it
  doesn't need Durable Objects. The design is in [TURN.md](TURN.md).
- **Hosting games there too** is a different project: `GameHub` in a Durable Object, with every page on
  a WebSocket as in server mode. Nothing would depend on WebRTC, and phones wouldn't need to share a
  Wi-Fi. But every tap would cross the internet, and it costs far more ([By traffic](#by-traffic)). It
  moves away from the free, local direction in [ROADMAP.md](ROADMAP.md).
