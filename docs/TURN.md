# A TURN relay for phones that can't connect

**Status: designed, not started. Put off on 30 December 2026.** Nothing here is built or tested. Facts
about Cloudflare are from its docs on that date, so check them again first.

A phone and a big screen sometimes can't find a direct path to each other: guest Wi-Fi, hotspots, some
mobile networks. A TURN relay is a server both can reach, which passes their traffic along. We have
none today, because PeerJS's public relays no longer resolve.

**The plan:** use Cloudflare Realtime TURN, and only for hosts we've given a **relay pass**. Players
stay anonymous, and everyone without a pass plays as now. It needs a small Worker but **no Durable
Objects**, and is independent of [our own signalling](CLOUDFLARE.md).

## What it fixes

| Problem                                             | Our own signalling | TURN                    |
| --------------------------------------------------- | ------------------ | ----------------------- |
| Phones refused by PeerJS's rate limit, or it's down | Fixes it           | No                      |
| Phone finds the game, but `the link never opened`   | No                 | Usually                 |
| Lag during a game                                   | No                 | No, it can add a little |

**Try the free checks first:** macOS's Local Network permission and a normal home router, as in
[SIGNALING.md](SIGNALING.md#known-problem-no-path-to-the-big-screen-28-december-2026). The cause of
those failures isn't confirmed, so TURN is the likely fix, not a certain one.

**It's a fallback.** The browser tests the routes largely in parallel and strongly prefers direct ones,
phone by phone. One relayed phone doesn't move the others off the Wi-Fi. The relay sees only encrypted
WebRTC data.

## Who gets it: relay passes

An open credentials endpoint can be limited but not policed: blocking an anonymous user doesn't stick.

| Option                     | Does a block stick?         | Verdict                                                                |
| -------------------------- | --------------------------- | ---------------------------------------------------------------------- |
| Anyone, or a pass per game | No: starting a game is free | One abuser could use up the budget and turn the relay off for everyone |
| **Passes we hand out**     | Yes                         | **Start here**                                                         |
| Optional host sign-in      | Mostly: needs a new account | Add later, if strangers want the relay                                 |

Only the big screen needs a pass, because one end having a relay is usually enough. Phones connect to
the relay address it offers.

1. **We mint it** from the command line, using our own Cloudflare login: `npm run pass:create "label"`,
   say. It stores a hash of a long random code with its label, and prints a link once. No public page
   makes passes.
2. **The host opens the link once** on their big screen: `https://<site>/#relay=<code>`. The part after
   `#` isn't sent to the web server. The page saves the code in that browser and clears it from the
   address bar.
3. **Hosting is as normal.** The big screen swaps the pass for short-lived TURN credentials. If that
   fails or is slow, it carries on without them.
4. **Revoking it** stops new credentials. The host can still play without the relay.

A pass is a key, not an identity: whoever has the link shares its allowance. It lasts until revoked.

**Sign-in later** would be another way to get a pass, with the rest unchanged. Only the host would sign
in. Use social login rather than email, since throwaway addresses are easy and we'd have to send mail.
Store only the provider's user ID, usage and whether they're blocked. Start with a small allowance (2 GB
a month was the guess). It means user records and a privacy notice, a real step from "no accounts".

## What to build

- **Credentials Worker.** Checks the pass, then asks Cloudflare for credentials, with an identifier for
  the pass as `customIdentifier`. Passes could live in Workers KV. It needs CORS for the site's address,
  and a rate limit. Checking `Origin` stops other sites, not scripts.
- **Watchdog.** A scheduled Worker, about every minute, that reads usage and cuts off a pass over its
  allowance (20 GB a month was the guess) or everyone at an overall limit (500 GB was the guess). It
  stops issuing and revokes live credentials.
- **Big screen.** Adds the credentials to the `Peer` options' `config.iceServers` in
  `client/party/localHost.ts`. Keep STUN in the list: setting `config` replaces PeerJS's defaults.
- **Connection log.** Say which kind of route each phone ended up on, and bytes sent, to replace the
  guesses below. Never log the pass or credentials.

**Credential life: about 2 hours.** A relayed link drops soon after its credential expires, so a few
minutes would cut off real games. The big screen has to fetch new ones before then, for phones to
reconnect with.

**Secrets:** the TURN key, and an API token that can only read account analytics. Both are Worker
secrets. See [Keeping account details out of the repo](CLOUDFLARE.md#keeping-account-details-out-of-the-repo).

## What Cloudflare offers

From its [TURN docs](https://developers.cloudflare.com/realtime/turn/):

- **Credentials** last from 60 seconds to 48 hours, and can be revoked early. No data, speed or IP limit
  for a credential is documented.
- **Built-in limits, for each relay session:** packets start dropping at about 50-100 Mbps, 5-10
  thousand packets a second, or more than 5 new IP addresses a second.
- **Usage** comes from the GraphQL dataset `callsTurnUsageAdaptiveGroups`, by key, `customIdentifier` or
  username, within about 30 seconds. It's sampled, so not exact.
- **Price:** $0.05 per GB sent from Cloudflare to the TURN client. The other direction is free.
- **No spending cap covers TURN,** so the watchdog is the only one. It isn't a hard cap: some traffic
  gets through before it reacts.

## Cost

**Guesses, not measurements:** one-hour games, 8 phones, a 30-day month and 1,000 GB free. Typical is
5 KB/s for each relayed phone and heavy is 25 KB/s, counting both directions, so these should run high.

| Games a day | Typical, 1 in 5 relayed | Typical, all relayed | Heavy, all relayed |
| ----------- | ----------------------- | -------------------- | ------------------ |
| 50          | $0                      | $0                   | About $4 a month   |
| 500         | $0                      | About $58            | About $490         |
| 5,000       | About $166              | About $1,030         | About $5,350       |

- A typical game with every phone relayed is about 0.14 GB, under 1 cent.
- Squiggle and Mugshot are the ones to measure, since they send drawings.
- **Abuse:** 10 Mbps all month is about 3,200 GB, or $110 after the free allowance. 100 Mbps is about
  45 GB, or $2.25, an hour.

## To check before launch

- **Is the 1,000 GB free for us?** The TURN FAQ says so. The main TURN page only mentions free use with
  Cloudflare's SFU. Without it, 500 GB costs about $25.
- **Does revoking a credential drop a live session?** The docs don't say. If not, expiry is the backstop.
- **Do budget alerts count TURN?** The docs don't say. They only send email in any case.
- **Is a relay on the big screen's end enough?** A phone whose network blocks UDP would need credentials
  of its own, which the big screen could pass on.
