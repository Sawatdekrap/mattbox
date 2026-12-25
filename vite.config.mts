import { defineConfig } from 'vite';
import type { Plugin } from 'vite';
import { createServer } from 'node:net';
import type { AddressInfo } from 'node:net';
import process from 'node:process';
import { fileURLToPath } from 'node:url';
import { PeerServer } from 'peer';

const page = (file: string) => fileURLToPath(new URL(`client/${file}`, import.meta.url));

// The game server that `npm run dev:client` proxies to. Set GAME_SERVER_PORT to run several at once.
const gameServer = `localhost:${process.env.GAME_SERVER_PORT || 3000}`;

/**
 * `npm run dev:client:local` sets VITE_SIGNALING to this path, and the dev server then runs its own
 * PeerJS server there, so peer-to-peer play doesn't touch PeerJS's rate-limited public one. See
 * docs/SIGNALING.md.
 */
const LOCAL_SIGNALING = '/signal/';

const freePort = () =>
  new Promise<number>((resolve, reject) => {
    const probe = createServer();
    probe.once('error', reject);
    probe.listen(0, '127.0.0.1', () => {
      const { port } = probe.address() as AddressInfo;
      probe.close(() => resolve(port));
    });
  });

function localSignaling(port: number): Plugin {
  return {
    name: 'local-signaling',
    configureServer(vite) {
      PeerServer({ host: '127.0.0.1', port, path: LOCAL_SIGNALING, proxied: true }, server => {
        vite.httpServer?.once('close', () => server.close());
      });
      vite.config.logger.info(`  Signaling: local, at ${LOCAL_SIGNALING}`);
    },
  };
}

/**
 * Stamps every built page with its build, for pages to tell when a newer one is out: see
 * client/party/version.ts. The time comes first so that later builds sort later.
 */
function buildStamp(): Plugin {
  const commit = process.env.GITHUB_SHA?.slice(0, 7) ?? 'local';
  const content = `${new Date().toISOString()}-${commit}`;
  return {
    name: 'build-stamp',
    apply: 'build',
    transformIndexHtml: () => [
      { tag: 'meta', attrs: { name: 'build', content }, injectTo: 'head-prepend' },
    ],
  };
}

export default defineConfig(async ({ command }) => {
  const signalingPort =
    command === 'serve' && process.env.VITE_SIGNALING === LOCAL_SIGNALING
      ? await freePort()
      : undefined;
  return {
    plugins: [buildStamp(), ...(signalingPort ? [localSignaling(signalingPort)] : [])],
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
          slapdash: page('slapdash/index.html'),
          'slapdash-host': page('slapdash/host.html'),
          mugshot: page('mugshot/index.html'),
          'mugshot-host': page('mugshot/host.html'),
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
        ...(signalingPort && {
          [LOCAL_SIGNALING]: { target: `http://127.0.0.1:${signalingPort}`, ws: true },
        }),
      },
    },
  };
});
