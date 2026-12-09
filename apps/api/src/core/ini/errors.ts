export type IniErrorCode =
  'INI_KEY_MISSING' | 'INI_KEY_DUPLICATED' | 'INI_INVALID_VALUE' | 'INI_TOO_LARGE';

// Never carries the content of a line: it may be a password. Only the name of the key, the number
// of the line (starting at 1) and the position of the item that was refused.
export interface IniErrorDetails {
  key?: string;
  line?: number;
  item?: number;
}

export class IniError extends Error {
  readonly code: IniErrorCode;
  readonly details: IniErrorDetails;

  constructor(code: IniErrorCode, message: string, details: IniErrorDetails = {}) {
    super(message);
    this.name = 'IniError';
    this.code = code;
    this.details = details;
  }
}
