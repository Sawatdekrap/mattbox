import { createApp } from './app';
import { attachGameServer } from './game/server';
import log from './logger';
import { onShutdown } from './shutdown';
import process from 'node:process';

const PORT = process.env.PORT || 3000;

const server = createApp().listen(PORT, error => {
  if (error) {
    log.error({ err: error }, `failed to start server on ${PORT}`);
    process.exit(1);
  }
  log.info(`Server listening at http://localhost:${PORT}`);
});
const game = attachGameServer(server);

onShutdown(async () => {
  await game.close();
  await new Promise<void>(resolve => server.close(() => resolve()));
});
