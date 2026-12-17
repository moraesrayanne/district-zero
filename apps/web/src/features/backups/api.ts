import {
  BackupRequestBody,
  BackupRequestResponse,
  BackupsResponse,
  MetricsCurrentResponse,
  ServerState,
} from '@dz/shared';

import { get, post } from '@/shared/api/client';

export function getBackups(signal?: AbortSignal): Promise<BackupsResponse> {
  return get('/api/backups', { response: BackupsResponse, signal });
}

// The disk of the server comes with the latest sample of the metrics, which the Painel measures.
export function getCurrentMetrics(signal?: AbortSignal): Promise<MetricsCurrentResponse> {
  return get('/api/metrics/current', { response: MetricsCurrentResponse, signal });
}

// Only the status is read: the button needs the server off to ask for a backup.
export function getServerState(signal?: AbortSignal): Promise<ServerState> {
  return get('/api/server', { response: ServerState, signal });
}

export function requestBackup(): Promise<BackupRequestResponse> {
  return post('/api/backups', {
    body: {},
    request: BackupRequestBody,
    response: BackupRequestResponse,
  });
}
