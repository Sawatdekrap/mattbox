/// <reference types="vite/client" />

interface ImportMetaEnv {
  /**
   * How pages connect. `p2p` (the default): the big screen runs the game itself and phones connect
   * to it over WebRTC, so the site is static files. `server`: every page connects to the Node game
   * server over a WebSocket, for playing without internet access.
   */
  readonly VITE_NET?: 'p2p' | 'server';
  /**
   * Peer to peer only: the PeerJS server that introduces phones to big screens, as a URL. It can be
   * a path on the site's own address, such as `/signal/`. Default: PeerJS's public server.
   */
  readonly VITE_SIGNALING?: string;
}
