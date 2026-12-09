export type ModOrderErrorCode = 'MOD_DEPENDENCY_CYCLE';

export class ModOrderError extends Error {
  readonly code: ModOrderErrorCode;
  // The Workshop IDs of the items that wait for each other.
  readonly workshopIds: string[];

  constructor(code: ModOrderErrorCode, message: string, workshopIds: string[]) {
    super(message);
    this.name = 'ModOrderError';
    this.code = code;
    this.workshopIds = workshopIds;
  }
}
