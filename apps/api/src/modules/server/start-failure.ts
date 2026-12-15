import { START_FAILURE_LINES_MAX, type StartFailure } from '@dz/shared';
import { LOGS_TAIL_MAX } from '@dz/shared/controller';
import { AppError } from '../../core/errors/app-error';
import { sanitizeLogLine } from '../../core/log-markers';
import { startTimeoutMinutes } from '../../core/server-state';
import { type OperationsRepository } from './operations-repository';
import { type ControllerPort } from './ports';
import { type Supervisor } from './supervisor';

export const FULL_LOG_MAX_BYTES = 5 * 1024 * 1024;
const CUT_NOTICE = '[inicio do log omitido: o trecho passou de 5 MB]';

export interface StartFailureLog {
  text: string;
  filename: string;
}

export interface StartFailureService {
  // The failure of the last attempt while the status is "Falhou ao ligar"; null otherwise.
  current(): Promise<StartFailure | null>;
  // The sanitized log from the start of that attempt until now. Throws NOT_FOUND without a
  // failure and CONTROLLER_UNAVAILABLE when the controller does not answer.
  fullLog(): Promise<StartFailureLog>;
}

export interface StartFailureDeps {
  supervisor: Pick<Supervisor, 'state' | 'failureSaved' | 'loopFailure'>;
  failures: Pick<OperationsRepository, 'latestFailure'>;
  controller: Pick<ControllerPort, 'logs'>;
}

// The last lines that fit, so the cut falls on the oldest ones.
function fitInBytes(lines: readonly string[]): string[] {
  const kept: string[] = [];
  let bytes = 0;
  for (let index = lines.length - 1; index >= 0; index -= 1) {
    const line = lines[index] ?? '';
    bytes += Buffer.byteLength(line, 'utf8') + 1;
    if (bytes > FULL_LOG_MAX_BYTES) return [CUT_NOTICE, ...kept.reverse()];
    kept.push(line);
  }
  return kept.reverse();
}

export function createStartFailureService({
  supervisor,
  failures,
  controller,
}: StartFailureDeps): StartFailureService {
  async function readSaved() {
    if (supervisor.state().status !== 'failed') return null;
    await supervisor.failureSaved();
    // A loop is newer than any attempt saved before it.
    return supervisor.loopFailure() ?? (await failures.latestFailure());
  }

  return {
    async current() {
      const saved = await readSaved();
      if (saved === null) return null;
      return {
        reason: saved.reason,
        attemptStartedAt: saved.attemptStartedAt.toISOString(),
        failedAt: saved.failedAt.toISOString(),
        timeoutMinutes: saved.reason === 'timeout' ? startTimeoutMinutes(saved.sawDownload) : null,
        // Sanitized again on the way out: what is stored may come from an older sanitizer.
        lines: saved.lines.slice(-START_FAILURE_LINES_MAX).map(sanitizeLogLine),
        truncated: saved.truncated,
      };
    },

    async fullLog() {
      const saved = await readSaved();
      if (saved === null) throw new AppError('NOT_FOUND', 'There is no failed start to show');
      const query = {
        since: saved.attemptStartedAt.toISOString(),
        tail: LOGS_TAIL_MAX,
        follow: false,
      };
      const collected = [];
      try {
        for await (const line of controller.logs(query)) collected.push(line);
      } catch {
        throw new AppError('CONTROLLER_UNAVAILABLE', 'The controller did not answer');
      }
      collected.sort((a, b) => Date.parse(a.at) - Date.parse(b.at));
      const lines = fitInBytes(collected.map((line) => sanitizeLogLine(line.text)));
      return {
        text: `${lines.join('\n')}\n`,
        filename: `falha-ao-ligar-${saved.failedAt.toISOString().slice(0, 10)}.log`,
      };
    },
  };
}
