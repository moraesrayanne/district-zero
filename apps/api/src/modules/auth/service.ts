import { Username } from '@dz/shared';
import { type Clock } from '../../platform/clock';
import { type ActivityService } from '../activity';
import { InvalidUsernameError, UsernameTakenError } from './errors';
import { type PasswordHasher } from './ports';
import { type UserRepository } from './repository';
import { generateTemporaryPassword } from './temporary-password';

// With it a person does the first access and registers their own phone as the 2FA. After that,
// the reset (E3-05) is the way to get a new one.
export const TEMPORARY_PASSWORD_TTL_MS = 72 * 60 * 60 * 1000;

export interface CreatedUser {
  id: number;
  username: string;
  // The only copy: the database keeps just the hash. Whoever receives it shows it once and drops it.
  temporaryPassword: string;
  temporaryPasswordExpiresAt: Date;
}

export interface AuthService {
  // There is no sign-up: accounts exist because someone with access to the VPS ran the CLI.
  createUser(username: string): Promise<CreatedUser>;
}

export interface AuthServiceDeps {
  repository: UserRepository;
  hasher: PasswordHasher;
  clock: Clock;
  activity: Pick<ActivityService, 'record'>;
  generatePassword?: () => string;
}

export function createAuthService({
  repository,
  hasher,
  clock,
  activity,
  generatePassword = generateTemporaryPassword,
}: AuthServiceDeps): AuthService {
  return {
    async createUser(input) {
      const parsed = Username.safeParse(input);
      if (!parsed.success) throw new InvalidUsernameError();
      const username = parsed.data;

      // Before the hash, which is the expensive part; the constraint still settles a race.
      if (await repository.findByUsername(username)) throw new UsernameTakenError(username);

      const temporaryPassword = generatePassword();
      const passwordHash = await hasher.hash(temporaryPassword);
      const now = clock.now();
      const temporaryPasswordExpiresAt = new Date(now.getTime() + TEMPORARY_PASSWORD_TTL_MS);
      const user = await repository.create({
        username,
        passwordHash,
        mustChangePassword: true,
        temporaryPasswordExpiresAt,
        now,
      });

      // Never the password, nor the name: the activity is read by every user of the dashboard.
      await activity.record({
        actor: 'system',
        action: 'user.created',
        details: { source: 'cli', userId: user.id },
      });

      return { id: user.id, username, temporaryPassword, temporaryPasswordExpiresAt };
    },
  };
}
