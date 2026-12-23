/** How this build's pages connect. See VITE_NET in vite-env.d.ts. */
export const NET_MODE: 'p2p' | 'server' = import.meta.env.VITE_NET === 'server' ? 'server' : 'p2p';
