import { defineConfig } from 'vite';
import process from 'node:process';
import { fileURLToPath } from 'node:url';

const page = (file: string) => fileURLToPath(new URL(`client/${file}`, import.meta.url));

// The game server that `npm run dev:client` proxies to. Set GAME_SERVER_PORT to run several at once.
const gameServer = `localhost:${process.env.GAME_SERVER_PORT || 3000}`;

export default defineConfig({
  root: 'client',
  // Relative asset URLs so the client works when served under a path prefix (e.g. /games/).
  base: './',
  build: {
    outDir: '../out/public',
    emptyOutDir: true,
    rolldownOptions: {
      // The lobby, and each game's player page and big screen (see PARTY_KINDS).
      input: {
        main: page('index.html'),
        wobble: page('wobble/index.html'),
        'wobble-host': page('wobble/host.html'),
        gauntlet: page('gauntlet/index.html'),
        'gauntlet-host': page('gauntlet/host.html'),
        fuse: page('fuse/index.html'),
        'fuse-host': page('fuse/host.html'),
      },
    },
  },
  server: {
    port: 5173,
    // Lets a quick tunnel (cloudflared or ngrok) reach the dev server, for playing party games on
    // phones when the network blocks device-to-device traffic. See "Running locally" in the README.
    allowedHosts: ['.trycloudflare.com', '.ngrok-free.app'],
    proxy: {
      '/ws': { target: `ws://${gameServer}`, ws: true },
    },
  },
});
