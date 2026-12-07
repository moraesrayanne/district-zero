import type {
  ContainerState,
  ContainerStats,
  ControllerErrorCode,
  LogLine,
  LogsQuery,
  PowerResult,
} from '@dz/shared/controller';

export interface GameContainer {
  inspect(): Promise<ContainerState>;
  stats(): Promise<ContainerStats>;
  start(): Promise<PowerResult>;
  stop(): Promise<PowerResult>;
  restart(): Promise<PowerResult>;
  logs(query: LogsQuery, signal: AbortSignal): AsyncIterable<LogLine>;
}

// The code and message travel to the API as the response body: keep the message fixed text.
export class ContainerError extends Error {
  readonly code: ControllerErrorCode;

  constructor(code: ControllerErrorCode, message: string = code) {
    super(message);
    this.name = 'ContainerError';
    this.code = code;
  }
}

function unavailable(): ContainerError {
  return new ContainerError('DOCKER_UNAVAILABLE', 'the Docker client is not wired yet');
}

// Placeholder until the Docker client lands (E4-03).
export const unavailableContainer: GameContainer = {
  inspect: () => Promise.reject(unavailable()),
  stats: () => Promise.reject(unavailable()),
  start: () => Promise.reject(unavailable()),
  stop: () => Promise.reject(unavailable()),
  restart: () => Promise.reject(unavailable()),
  logs: () => {
    throw unavailable();
  },
};
