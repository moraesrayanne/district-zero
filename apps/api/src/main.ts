import { createApp } from './app/composition-root';
import { registerShutdown } from './app/shutdown';
import { loadConfigOrExit } from './platform/config';

const { config, warnings } = loadConfigOrExit();

const app = await createApp(config);

for (const warning of warnings) app.log.warn(warning);

registerShutdown(app);

try {
  await app.listen({ port: config.port, host: config.host });
} catch (error) {
  app.log.error(error);
  process.exit(1);
}
