import {
  type ContainerState,
  type ContainerStats,
  type LogLine,
  type LogsQuery,
  type PowerResult,
} from '@dz/shared/controller';

// The only way the API reaches the game container (ADR-0006). The real controller and the
// simulator implement it; no operation takes a value that comes from the browser.
export interface ControllerPort {
  getState(): Promise<ContainerState>;
  // null when the container is not running: that is not a controller failure.
  getStats(): Promise<ContainerStats | null>;
  // Docker semantics: starting a running container or stopping a stopped one is not an error,
  // it just answers `changed: false`. Neither operation is retried automatically.
  start(): Promise<PowerResult>;
  stop(): Promise<PowerResult>;
  restart(): Promise<PowerResult>;
  // follow: false reads to the end and finishes; follow: true keeps going until the container
  // stops or the consumer abandons the iterator (which cancels the request).
  logs(query: LogsQuery): AsyncIterable<LogLine>;
}
