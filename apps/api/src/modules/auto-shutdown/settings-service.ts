import {
  AUTO_SHUTDOWN_DEFAULT_MINUTES,
  AutoShutdownSettings,
  type AutoShutdownBody,
  type AutoShutdownState,
  type AutoShutdownStatus,
} from '@dz/shared';
import { type Clock } from '../../platform/clock';
import { type EventBus } from '../../platform/events';
import { type Logger } from '../../platform/logger';
import { type ActivityService } from '../activity';
import { type SettingsRepository } from './repository';
import { parseAutoShutdownBody } from './validation';

export const SETTINGS_KEY = 'auto_shutdown';
export const LAST_IDLE_STOP_KEY = 'auto_shutdown.last_idle_stop';

export const DEFAULT_AUTO_SHUTDOWN_SETTINGS: AutoShutdownSettings = {
  enabled: false,
  minutes: AUTO_SHUTDOWN_DEFAULT_MINUTES,
};

// What the scheduler (E13-04) plugs in to say what the countdown is doing. Until then the status
// follows the switch alone.
export type StatusSource = (settings: AutoShutdownSettings) => AutoShutdownStatus;

export interface SettingsChange {
  settings: AutoShutdownSettings;
  previous: AutoShutdownSettings;
}

export interface AutoShutdownSettingsService {
  get(): Promise<AutoShutdownSettings>;
  state(): Promise<AutoShutdownState>;
  // Validates the patch with the contract, saves it and, only if something changed, publishes the
  // state and records who did it. The same values again change nothing and leave no trace.
  update(
    actor: number,
    patch: unknown,
    ip?: string,
  ): Promise<SettingsChange & { changed: boolean }>;
  // The last shutdown by inactivity, kept here for the scheduler.
  lastIdleStopAt(): Promise<Date | null>;
  recordIdleStop(at: Date): Promise<void>;
  // Tells the scheduler that the settings changed, so it calculates again at once.
  onChange(listener: (change: SettingsChange) => void): () => void;
  setStatusSource(source: StatusSource): void;
}

export interface AutoShutdownSettingsDeps {
  repository: SettingsRepository;
  events: Pick<EventBus, 'publish'>;
  activity: Pick<ActivityService, 'record'>;
  clock: Clock;
  logger: Pick<Logger, 'warn' | 'error'>;
}

const sameSettings = (a: AutoShutdownSettings, b: AutoShutdownSettings) =>
  a.enabled === b.enabled && a.minutes === b.minutes;

const defaultStatus: StatusSource = ({ enabled }) => ({ phase: enabled ? 'idle' : 'off' });

export function createAutoShutdownSettings(
  deps: AutoShutdownSettingsDeps,
): AutoShutdownSettingsService {
  const { repository, events, activity, clock, logger } = deps;
  const listeners = new Set<(change: SettingsChange) => void>();
  let statusSource: StatusSource = defaultStatus;

  // A stored value that no longer passes the contract (a hand-edited file, or limits changed in a
  // later version) falls back to the default. The row stays, so nothing is lost.
  function parseSettings(raw: string | null): AutoShutdownSettings {
    if (raw === null) return DEFAULT_AUTO_SHUTDOWN_SETTINGS;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = undefined;
    }
    const result = AutoShutdownSettings.safeParse(parsed);
    if (result.success) return result.data;
    logger.warn(
      { setting: SETTINGS_KEY },
      'stored automatic shutdown settings are invalid; using the default',
    );
    return DEFAULT_AUTO_SHUTDOWN_SETTINGS;
  }

  function parseInstant(raw: string | null): Date | null {
    if (raw === null) return null;
    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch {
      parsed = undefined;
    }
    const time = typeof parsed === 'string' ? Date.parse(parsed) : Number.NaN;
    if (!Number.isNaN(time)) return new Date(time);
    logger.warn(
      { setting: LAST_IDLE_STOP_KEY },
      'stored last idle shutdown is invalid; ignoring it',
    );
    return null;
  }

  async function get() {
    return parseSettings(await repository.read(SETTINGS_KEY));
  }

  const parseLastStop = async () => parseInstant(await repository.read(LAST_IDLE_STOP_KEY));

  async function state(): Promise<AutoShutdownState> {
    const [settings, lastStop] = await Promise.all([get(), parseLastStop()]);
    return {
      settings,
      status: statusSource(settings),
      lastIdleStopAt: lastStop?.toISOString() ?? null,
      serverNow: clock.now().toISOString(),
    };
  }

  return {
    get,
    state,

    async update(actor, patch, ip) {
      const body: AutoShutdownBody = parseAutoShutdownBody(patch);
      // Filled by the transaction, which decides on the value it just read.
      const outcome = {
        previous: DEFAULT_AUTO_SHUTDOWN_SETTINGS,
        settings: DEFAULT_AUTO_SHUTDOWN_SETTINGS,
        changed: false,
      };
      await repository.change(
        SETTINGS_KEY,
        (raw) => {
          const previous = parseSettings(raw);
          const settings = {
            enabled: body.enabled ?? previous.enabled,
            minutes: body.minutes ?? previous.minutes,
          };
          Object.assign(outcome, {
            previous,
            settings,
            changed: !sameSettings(previous, settings),
          });
          return outcome.changed ? JSON.stringify(settings) : null;
        },
        { at: clock.now(), by: actor },
      );
      const { previous, settings, changed } = outcome;
      if (!changed) return outcome;

      for (const listener of listeners) {
        try {
          listener({ settings, previous });
        } catch (error) {
          logger.error({ err: error }, 'a listener of the automatic shutdown settings failed');
        }
      }
      events.publish({ type: 'autoshutdown', data: await state() });
      await activity.record({
        actor,
        action: 'autoshutdown.changed',
        details: {
          enabled: settings.enabled,
          minutes: settings.minutes,
          previousEnabled: previous.enabled,
          previousMinutes: previous.minutes,
        },
        ip,
      });
      return outcome;
    },

    lastIdleStopAt: parseLastStop,

    async recordIdleStop(at) {
      await repository.change(LAST_IDLE_STOP_KEY, () => JSON.stringify(at.toISOString()), {
        at: clock.now(),
        by: null,
      });
    },

    onChange(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },

    setStatusSource(source) {
      statusSource = source;
    },
  };
}
