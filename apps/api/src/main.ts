import { createApp } from './app/composition-root';
import { registerShutdown } from './app/shutdown';
import { loadConfigOrExit } from './platform/config';
import { DatabaseStartupError } from './platform/db';
import { createLogger } from './platform/logger';

const { config, warnings } = loadConfigOrExit();

let app;
try {
  app = await createApp(config);
} catch (error) {
  const logger = createLogger(config);
  if (error instanceof DatabaseStartupError) logger.fatal(error.message);
  else logger.fatal({ err: error }, 'startup failed');
  process.exit(1);
}

for (const warning of warnings) app.log.warn(warning);

registerShutdown(app);

try {
  await app.listen({ port: config.port, host: config.host });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
