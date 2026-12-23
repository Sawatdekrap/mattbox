import express from 'express';
import path from 'node:path';

export function createApp(): express.Express {
  const app = express();
  app.disable('x-powered-by');

  app.get('/health', (_, res) => {
    res.send('Health!');
  });

  // The browser client is built by Vite into out/public (see vite.config.mts).
  // In development, use the Vite dev server (`npm run dev:client`) instead.
  app.use(express.static(path.join(__dirname, 'public')));

  return app;
}
