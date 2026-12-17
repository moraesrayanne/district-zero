import { type WriteGuard } from '../../core/write-guard';
import { type ActivityService } from '../activity';
import { type BackupService } from '../backup';
import {
  type BackupStatusPort,
  type Executor,
  type PlayersService,
  type Supervisor,
} from '../server';
import { type AutoShutdownSettingsService } from './settings-service';

// Only what the scheduler reads or calls (ADR-0002); the real services fit these shapes.
export type SchedulerSettings = Pick<
  AutoShutdownSettingsService,
  'get' | 'state' | 'onChange' | 'setStatusSource' | 'recordIdleStop'
>;

export type SchedulerServer = Pick<Supervisor, 'state'>;
export type SchedulerPlayers = Pick<PlayersService, 'current' | 'refresh'>;
// The same executor of the Desligar button: the scheduler has no other way to stop the server.
export type SchedulerExecutor = Pick<Executor, 'run' | 'currentOperation'>;
export type SchedulerBackupLock = BackupStatusPort;
export type SchedulerBackup = Pick<BackupService, 'getStatus'>;
export type SchedulerWriteGuard = Pick<WriteGuard, 'status'>;
export type SchedulerActivity = Pick<ActivityService, 'record'>;
