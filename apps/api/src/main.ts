import { buildApp } from './app/http';
import { loadConfigOrExit } from './platform/config';
import { createLogger } from './platform/logger';

const { config, warnings } = loadConfigOrExit();

const logger = createLogger(config);
const app = buildApp({ logger });

for (const warning of warnings) logger.warn(warning);

try {
  await app.listen({ port: config.port, host: config.host });
} catch (error) {
  logger.error(error);
  process.exit(1);
}
