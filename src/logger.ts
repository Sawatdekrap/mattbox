import type { LogLevel } from 'bunyan';
import bunyan from 'bunyan';
import process from 'node:process';

const log = bunyan.createLogger({
  name: 'party-games',
  level: (process.env.LOG_LEVEL || 'info') as LogLevel,
  serializers: bunyan.stdSerializers,
});

export default log;
