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

## Cost

Free plan, from Cloudflare's docs in December 2026. Check the
[current pricing](https://developers.cloudflare.com/durable-objects/platform/pricing/) first.

| Limit                   | Free allowance    | A one-hour game with 24 phones (estimate)            |
| ----------------------- | ----------------- | ---------------------------------------------------- |
| Worker requests         | 100,000 a day     | About 25, plus rejoins                               |
| Durable Object requests | 100,000 a day     | About 100: connections, and 1/20 for each message in |
| Durable Object duration | 13,000 GB-s a day | Next to nothing with hibernation                     |
| Static files            | Unlimited         |                                                      |

So around 1,000 of those games a day. Past a free limit, requests fail until 00:00 UTC rather than
costing money.

## Steps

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
- **TURN**, the relay for networks that keep devices apart. Moving signalling doesn't change it: it
  stays on PeerJS's public relays, which we haven't tested. Cloudflare's has 1,000 GB free, then costs
  $0.05 per GB. It needs short-lived credentials, which this Worker could hand out.
- **Hosting games there too** is a different project: `GameHub` in a Durable Object, with every page on
  a WebSocket as in server mode. Nothing would depend on WebRTC, and phones wouldn't need to share a
  Wi-Fi. But every tap would cross the internet and running time would count against the limits. It
  moves away from the free, local direction in [ROADMAP.md](ROADMAP.md).
