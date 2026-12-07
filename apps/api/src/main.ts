import { buildApp } from './app/http';
import { loadConfigOrExit } from './platform/config';

const { config, warnings } = loadConfigOrExit();

const app = buildApp({ logger: { level: config.logLevel } });

for (const warning of warnings) app.log.warn(warning);

try {
  await app.listen({ port: config.port, host: config.host });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
