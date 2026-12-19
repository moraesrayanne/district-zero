import {
  PowerOperationResponse,
  StartFailureResponse,
  RestartServerBody,
  ServerState,
  StartServerBody,
  StopServerBody,
} from '@dz/shared';
import { type FastifyRequest } from 'fastify';
import { type FastifyPluginCallbackZod } from 'fastify-type-provider-zod';
import { AppError } from '../../core/errors/app-error';
import { type Executor, type Requester } from './executor';
import { type PlayersService } from './players';
import { type StartFailureService } from './start-failure';
import { type Supervisor } from './supervisor';

export interface ServerRoutesDeps {
  supervisor: Pick<Supervisor, 'state'>;
  executor: Pick<Executor, 'run'>;
  players: Pick<PlayersService, 'refresh'>;
  startFailure: StartFailureService;
}

function requesterOf(request: FastifyRequest): Requester {
  const { session } = request;
  // The protection of every route already refused a request with no session.
  if (!session) throw new AppError('UNAUTHORIZED', 'Sign in to continue');
  return {
    author: { kind: 'user', id: session.userId, name: session.username },
    ip: request.ip,
  };
}

export function createServerRoutes({
  supervisor,
  executor,
  players,
  startFailure,
}: ServerRoutesDeps): FastifyPluginCallbackZod {
  // Stopping and restarting with someone playing needs the person to have seen who. The list is
  // read now, so it is the one at the moment of the request and not of the open dialog. A list
  // that cannot be known counts as "there may be players". Without contact with the server the
  // executor answers with the better reason, so that case goes straight to it.
  async function assertPlayersConfirmed(confirmed: boolean) {
    if (confirmed) return;
    const list = await players.refresh();
    if (list.certainty === 'known' && list.players.length === 0) return;
    if (list.certainty === 'unknown' && list.reason === 'SERVER_STATE_UNKNOWN') return;
    throw new AppError('PLAYERS_ONLINE', 'There may be players online', {
      details: { players: list },
    });
  }

  return (app, _options, done) => {
    // A read only: it neither asks the controller nor changes anything.
    app.get('/api/server', { schema: { response: { 200: ServerState } } }, () =>
      supervisor.state(),
    );

    // The lines are not in `server.state`, to keep it small: the screen asks for them on entering
    // "Falhou ao ligar".
    app.get(
      '/api/server/start-failure',
      { schema: { response: { 200: StartFailureResponse } } },
      async () => ({ failure: await startFailure.current() }),
    );

    // A text to open in a new tab: for whoever has no SSH to read the log of the game.
    app.get(
      '/api/server/start-failure/log',
      { config: { permission: 'admin' } },
      async (_request, reply) => {
        const { text, filename } = await startFailure.fullLog();
        return reply
          .header('content-type', 'text/plain; charset=utf-8')
          .header('content-disposition', `inline; filename="${filename}"`)
          .send(text);
      },
    );

    // The three answer as soon as the operation is saved; they never wait for the server.
    app.post(
      '/api/server/start',
      {
        schema: { body: StartServerBody, response: { 202: PowerOperationResponse } },
        config: { permission: 'any' },
      },
      async (request, reply) => {
        const { operation } = await executor.run('start', requesterOf(request));
        return reply.code(202).send({ operation });
      },
    );

    app.post(
      '/api/server/stop',
      {
        schema: { body: StopServerBody, response: { 202: PowerOperationResponse } },
        config: { permission: 'any' },
      },
      async (request, reply) => {
        const requester = requesterOf(request);
        await assertPlayersConfirmed(request.body.confirmPlayersOnline);
        const { operation } = await executor.run('stop', requester);
        return reply.code(202).send({ operation });
      },
    );

    app.post(
      '/api/server/restart',
      {
        schema: { body: RestartServerBody, response: { 202: PowerOperationResponse } },
        config: { permission: 'any' },
      },
      async (request, reply) => {
        const requester = requesterOf(request);
        await assertPlayersConfirmed(request.body.confirmPlayersOnline);
        const { operation } = await executor.run('restart', requester);
        return reply.code(202).send({ operation });
      },
    );

    done();
  };
}
