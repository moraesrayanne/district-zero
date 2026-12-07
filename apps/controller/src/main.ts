import { loadConfig } from './config';
import { createDockerGameContainer } from './docker-client';
import { createLogger } from './logger';
import { createControllerServer } from './server';
import { registerShutdown } from './shutdown';

const result = loadConfig(process.env);
if (!result.ok) {
  const lines = result.problems.map((problem) => `  - ${problem}`);
  console.error(`Configuração inválida; o controller não vai subir:\n${lines.join('\n')}`);
  process.exit(1);
}

const { config } = result;
const logger = createLogger(config.logLevel);
const container = createDockerGameContainer({
  socketPath: config.dockerSocket,
  containerName: config.gameContainer,
  logger,
});
const controller = createControllerServer({
  container,
  secret: config.secret,
  logger,
});

registerShutdown(controller, logger);

controller.server.on('error', (error) => {
  logger.error('server error', { error: error.name });
  process.exit(1);
});
controller.server.listen(config.port, config.host, () => {
  logger.info('listening', { host: config.host, port: config.port });
});
