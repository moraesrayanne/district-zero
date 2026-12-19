import { PlayersResponse } from '@dz/shared';
import { type FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { type PlayersService } from './service';

// GET /api/players: the last reading, from memory. A read only: it neither opens a file nor asks
// the controller, so asking often costs nothing.
export function createPlayersRoutes({
  players,
}: {
  players: Pick<PlayersService, 'current'>;
}): FastifyPluginCallbackZod {
  return (app, _options, done) => {
    app.get('/api/players', { schema: { response: { 200: PlayersResponse } } }, () =>
      players.current(),
    );
    done();
  };
}
