# Roadmap

## Direction

**Local, peer-to-peer play is the main proposal right now.** A big screen opens the site, its tab
runs the game, and phones on the same network connect straight to it over WebRTC. There's no game
server to host or pay for, so play is free. Work for now goes into iterating on that.

How it works today is in the README ("How it connects"). In short:

- The site is static files (`npm run build:static` → `dist/`).
- The big screen's tab runs `GameHub` (`client/party/localHost.ts`).
- Phones connect with PeerJS data channels (`client/party/peer.ts`).
- Signaling uses PeerJS's free public server, which has no uptime guarantee and an unpublished rate
  limit that a full room may come close to. See [SIGNALING.md](SIGNALING.md).
- **Server mode** (`VITE_NET=server`, the Node server) still works, for play with no internet.

## Next: iterate on local play

- Test on real devices: iOS Safari and Android Chrome phones, and Chrome, Safari and Firefox big
  screens. Check phones sleeping mid-round and the big screen reloading.
- Find out how often phones can't connect on guest or office Wi-Fi, where devices are kept apart.
  Nothing covers it today: PeerJS's public TURN relays no longer resolved in December 2026.
- Fix phones that can't reach the big screen, as two couldn't on 28 December 2026. What we know and what
  to try next are in [SIGNALING.md](SIGNALING.md#known-problem-no-path-to-the-big-screen-28-december-2026).
- Optionally keep the game across big-screen reloads: snapshot game state to `sessionStorage` and
  restore it. Today a reload starts a fresh game under the same code.
- Show the big screen a clearer status while it claims a code or loses the signaling server (today:
  the "Connection lost" banner, then a fatal message after about 45 s).
- Server-mode builds still bundle PeerJS (unused). Make it a dynamic import if size matters.

## To do: nicer lobby screens

Each game's lobby (big screen and phones) sits on a plain colour. Bring them up to the standard of the
game selection screen on the landing page, with a moving background and more life, in each game's own
theme and palette. The landing page's drifting shapes (`client/decor.ts`, and `drift` in
`client/landing.css`) are a starting point. Keep it still under `prefers-reduced-motion`, and keep all
24 players readable on top.

## Later, optional: hosting on Cloudflare

Not needed for local play, but kept open as an option. Any of these can be added without changing
the games, because signaling is isolated in `client/party/peer.ts` (`SIGNALING`, `PEER_ID_PREFIX`)
and hosting is just static files.

- **Static hosting on Cloudflare**, for a stable public address to put in QR codes. `dist/` is ready to
  deploy as is.
- **Our own signaling on a Cloudflare Worker with a Durable Object per room**, in place of the PeerJS
  public server. It would be reliable, under our control, and within the free tier, since signaling
  is a few KB per phone and hibernating WebSockets make idle rooms nearly free. The Worker could also
  reject duplicate codes and log failed joins. The plan is in [CLOUDFLARE.md](CLOUDFLARE.md).
- **A TURN relay** from Cloudflare, for networks that keep devices apart, since PeerJS's public one has
  gone. Only hosts we give a pass would get it, so it can't be used by just anyone. It's designed but
  put off: see [TURN.md](TURN.md).
- **Alternative:** Trystero (signaling over public Nostr, MQTT or BitTorrent relays) needs no backend
  at all, but depends on relays we don't control.

## Offline play

Browsers can't accept incoming connections, so peer-to-peer play always needs internet to set up.
For no-internet play, use server mode (`npm start` on a laptop on the LAN). Later this could be
packaged as a desktop app (Tauri or Electron).

## On the shelf

Ideas we've tried and parked, such as a computer-voiced mad libs rap, are written up in
[SHELF.md](SHELF.md) with what it would take to pick each one back up.
