import { createControllerServer } from '../server';
import { registerShutdown } from '../shutdown';
import { createLogger } from '../logger';
import { TEST_SECRET } from './constants';
import { ContainerError, type GameContainer } from '../game-container';
import { followUntilAborted } from './log-helpers';

const unavailable = () => Promise.reject(new ContainerError('DOCKER_UNAVAILABLE'));
const container: GameContainer = {
  inspect: unavailable,
  stats: unavailable,
  start: unavailable,
  stop: unavailable,
  restart: unavailable,
  logs: (_query, signal) => followUntilAborted(signal, 'hello'),
};
const logger = createLogger('silent');
const controller = createControllerServer({ container, secret: TEST_SECRET, logger });

registerShutdown(controller, logger);

controller.server.listen(0, '127.0.0.1', () => {
  const address = controller.server.address();
  const port = typeof address === 'object' && address !== null ? address.port : 0;
  console.log(`listening ${port}`);
});
