# Gauntlet client

- Every minigame has a tutorial that plays on phones the first time it comes up. Before building or changing one, read `tutorial/README.md`: its rules are decided, and the shared hands, spotlights and words must stay the same for all of them.
- A new minigame needs a tutorial too, or it won't typecheck. The rest of what it needs is under "Adding a minigame" in the main `README.md`.
- If you change how a minigame plays or looks, check its tutorial still works at `/gauntlet/tutorial.html?game=<id>` with `npm run dev:client` running.
- Runners take pointer capture through `capture()` in `games/context.ts`, never `setPointerCapture`, so tutorials can play them.
