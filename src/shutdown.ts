import log from './logger';
import process from 'node:process';

const SHUTDOWN_TIMEOUT_MS = 10_000;

export function onShutdown(close: () => Promise<void>): void {
  for (const signal of ['SIGTERM', 'SIGINT'] as const) {
    process.once(signal, () => {
      log.info({ signal }, 'shutting down');

      const giveUp = setTimeout(() => {
        log.error({ signal, timeoutMs: SHUTDOWN_TIMEOUT_MS }, 'shutdown stalled, exiting anyway');
        process.exit(1);
      }, SHUTDOWN_TIMEOUT_MS);
      giveUp.unref();

      close().then(
        () => process.exit(0),
        error => {
          log.error({ err: error, signal }, 'failed to shut down cleanly');
          process.exit(1);
        }
      );
    });
  }
}
