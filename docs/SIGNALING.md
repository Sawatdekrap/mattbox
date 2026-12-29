# Signalling: how phones find the big screen

Peer to peer, a phone needs introducing to the big screen before they can talk directly. That
introduction is **signalling**, and today it goes through PeerJS's free public server,
`0.peerjs.com`. This covers its rate limit, what we use of it, and what we could run instead.

Only joining needs it. Once a phone's data channel is open, the game doesn't touch the signalling
server, so **a rate limit or outage stops phones joining or rejoining, not a match in progress.**

## The rate limit

**PeerJS doesn't publish a number.** We found none in the PeerServer README or its default config, and
no report of one. This is what we saw on 24 December 2026:

- Refused WebSocket handshakes get `429 Too Many Requests` with Cloudflare's `error code: 1015`: a
  rate-limiting rule on PeerJS's own site.
- One came with `Retry-After: 2998`. That and when it began fit a **block of about an hour**. Trying
  again meanwhile didn't seem to extend it.
- It looks to be **per IP address**, as Cloudflare's rate limits usually are. Everyone on one Wi-Fi
  would then share it, whichever game they're in.
- `GET /peerjs/id` still worked while WebSockets were refused.
- We hit it with automated tests that opened very roughly 25 to 35 connections within a minute or
  two. That's an observation, not the threshold, and it could change at any time.

**So a full room may be close to the line:** 24 phones and a big screen on one Wi-Fi is 25
connections if they all join together, before any retries.

### What we use

Measured with our own pages and 8 phones against a local PeerServer:

| Who                    | Requests                             | Messages sent                                    |
| ---------------------- | ------------------------------------ | ------------------------------------------------ |
| Phone, each connection | 1 `GET /peerjs/id`, then 1 WebSocket | 1 offer, about 4 candidates                      |
| Big screen             | 1 WebSocket, open for the whole game | 1 answer and about 4 candidates for each phone   |
| Big screen, idle       |                                      | 1 heartbeat every 5 seconds, however many phones |

Phones drop their signalling connection as soon as they're joined. Real networks can have more
candidates than this. What adds connections:

- Every phone reload, and every wake from sleep that lost its link.
- Retries. A phone that has never got in tries 3 times. One that was in a game retries for about 30
  seconds, waiting 0.4 to 4 seconds between tries.
- The big screen makes 5 rounds of tries to claim a code. If it loses signalling mid-game, it keeps
  trying to get it back, waiting 1 second at first and up to 15.

**Idle big screens let go.** After 10 minutes with no phones connected and no click or key press on it,
a big screen disconnects from signalling and covers its code with "Still there?"
(`client/party/hostIdle.ts`). Coming back is one new connection. While it's paused, its code answers
"no game with that code", and another game could take it: the big screen then reloads to get a new one.

### Working with it

- **Don't load-test against the public server.** Use `npm run dev:client:local` instead. The limit is
  shared with everyone else on your network.
- **What players see.** A browser can't see the 429, but a phone fetches its id over HTTP first. If
  that worked and the WebSocket didn't, it was turned away, and the page says new phones aren't being
  let in and that it can take about an hour. If neither worked, it says to check the internet
  connection. The big screen can't tell the two apart, so it mentions both.
- **To check by hand,** make one handshake:

  ```bash
  curl -si --http1.1 -m 5 -H 'Connection: Upgrade' -H 'Upgrade: websocket' \
    -H 'Sec-WebSocket-Version: 13' -H 'Sec-WebSocket-Key: dGhlIHNhbXBsZSBub25jZQ==' \
    "https://0.peerjs.com/peerjs?key=peerjs&id=check-$RANDOM&token=abc&version=1.5.5" | head -20
  ```

  `101` is fine. `429` is the limit, and `Retry-After` is the wait in seconds.

- **If you're blocked:** wait it out, put the big screen and the phones on another connection, or
  play in server mode.

## Reading a connection log

Players can copy one from the **Connection log** button (`client/party/netReport.ts`). Ask for the big
screen's as well as the phone's. Both call a phone's link by the same id, such as `phone 2cd36b1b`, and
times are UTC by each device's own clock. A `+` after a commit means it had uncommitted changes.

| In the log                                           | Usually means                                             |
| ---------------------------------------------------- | --------------------------------------------------------- |
| `signalling refused this device`                     | The rate limit above                                      |
| `signalling unreachable`                             | No internet, or PeerJS is down                            |
| `no big screen has that code`                        | Wrong code, or the big screen closed, paused or reloaded  |
| `the link never opened`, `path checking` or `failed` | The two networks won't let the devices talk to each other |
| `heard nothing for N s`                              | The other end slept, or left the Wi-Fi                    |
| `page hidden` just before a drop                     | The phone locked or switched apps                         |
| `lost signalling` on the big screen                  | New phones can't join; those already in are fine          |

Address kinds: `host` is the local network, `srflx` is the public address STUN found, and `relay` is
TURN. With no `srflx`, STUN didn't work, so only phones on the same network can join.

- **`other end's addresses` with no `host`:** the phone never got a usable local address for the big
  screen. On mobile data that's expected. On the same Wi-Fi, either the big screen didn't offer one (its
  own log would show no `host` under `own addresses`), or the phone couldn't look it up: Chrome hides
  local addresses behind `.local` names, which are looked up over the local network.
- **`701 TURN host lookup received error`** is in every log while PeerJS's relays don't resolve.
  `701 STUN` doesn't matter if there's an `srflx`.
- **Signalling errors after `page hidden`** are probably the phone cutting off a background page. Look
  at the tries made with the page open instead.

### Known problem: no path to the big screen (28 December 2026)

**Not fixed yet.** Two Android phones on Chrome couldn't join the same two games. Nearly every
try got through signalling, then ended in `the link never opened` or was cut short. The few that
signalling didn't answer were made with the page hidden. Both phones had `host` and `srflx`
addresses of their own, but only ever saw one `srflx` for the big screen. One phone failed on both Wi-Fi
and mobile data; the other's log didn't say which it was on.

We don't have the big screen's log, so the cause isn't confirmed. The suspects:

- **The network keeps devices apart.** The computer we think was the big screen was on what looked like
  an iPhone hotspot minutes later.
- **macOS is denying the browser local network access** (System Settings → Privacy & Security → Local
  Network).
- **On mobile data, the carrier's NAT.** Only a relay gets past a strict one.

To pick it up:

1. Allow the browser local network access on the big screen's computer, and restart the browser.
2. Try a phone on the same normal home router, with mobile data off. Then try the hotspot again.
3. If it fails, get the big screen's log and check its `own addresses` for `host`.
4. For mobile data, hotspots and guest Wi-Fi, add a TURN relay: see
   [CLOUDFLARE.md](CLOUDFLARE.md#to-decide).

## Using another server

Set `VITE_SIGNALING` to a PeerJS-compatible server's URL, or a path on the site's own address, when
building or starting the dev server. Unset, it's PeerJS's public one. The plan for running our own is
in [CLOUDFLARE.md](CLOUDFLARE.md).

## Testing each way of connecting

The mode is fixed when the site is built or the dev server starts:

| Mode                | Run                                                         | Signalling                            |
| ------------------- | ----------------------------------------------------------- | ------------------------------------- |
| Peer to peer, local | `npm run dev:client:local`                                  | Our own PeerServer, in the dev server |
| Peer to peer        | `npm run dev:client`                                        | `0.peerjs.com`, as on the live site   |
| Server              | `npm run dev` and `npm run dev:client:server`, both running | None: plain WebSockets                |

- **Use the local one by default.** It has no rate limit (tried with 24 phones at once), and the pages
  and WebRTC are the same as on the live site. Only the introductions differ.
- **For phones,** add `-- --host` and open the big screen at the computer's network address, not
  `localhost`, so the QR code works. Phones need only that one address.
- **To have two up together,** give one its own port: `npm run dev:client -- --port 5174`.

**Gap:** the automated tests cover the hub, the games, server mode, and how a phone reports a failed
connection (`client/party/peer.test.ts`). Nothing automated plays over real WebRTC.
