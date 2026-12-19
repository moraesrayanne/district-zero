import { type Command } from '../command';
import { createUserCommand } from './create-user';
import { resetUserCommand } from './reset-user';
import { setRoleCommand } from './set-role';
import { versionCommand } from './version';

// A new command is a file in this folder plus one line here.
export const COMMANDS: readonly Command[] = [
  createUserCommand,
  resetUserCommand,
  setRoleCommand,
  versionCommand,
];
