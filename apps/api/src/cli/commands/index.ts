import { type Command } from '../command';
import { createUserCommand } from './create-user';
import { versionCommand } from './version';

// A new command is a file in this folder plus one line here.
export const COMMANDS: readonly Command[] = [createUserCommand, versionCommand];
