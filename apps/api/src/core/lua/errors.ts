export type LuaErrorCode =
  | 'LUA_ROOT_MISSING'
  | 'LUA_UNSUPPORTED'
  | 'LUA_TOO_DEEP'
  | 'LUA_KEY_DUPLICATED'
  | 'LUA_KEY_MISSING'
  | 'LUA_TYPE_MISMATCH'
  | 'LUA_INVALID_VALUE'
  | 'LUA_VERIFY_FAILED'
  | 'LUA_UNEXPECTED_END'
  | 'LUA_TOO_LARGE';

// Never carries the content of a value or of a line of the file: only the name of the key (when it
// was read as `name =`, or the path that the caller asked to change) and the number of the line
// (starting at 1).
export interface LuaErrorDetails {
  key?: string;
  line?: number;
}

export class LuaError extends Error {
  readonly code: LuaErrorCode;
  readonly details: LuaErrorDetails;

  constructor(code: LuaErrorCode, message: string, details: LuaErrorDetails = {}) {
    super(message);
    this.name = 'LuaError';
    this.code = code;
    this.details = details;
  }
}
