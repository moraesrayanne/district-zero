// The shape of what the Conta screen shows. It lives here until the account API (E9) exists; then
// it moves to @dz/shared as a Zod schema and the sample repository keeps returning it.

export type DeviceKind = 'desktop' | 'phone';

export interface AccountSession {
  id: string;
  // "Chrome no Windows": the browser and the system, never an IP.
  device: string;
  deviceKind: DeviceKind;
  // Already formatted ("Agora", "Há 2 h", "Ontem, 22:14").
  lastSeen: string;
  // The city, as the server found it.
  place: string;
  // The session of whoever is looking at the screen.
  current: boolean;
}

export interface AccountOverview {
  username: string;
  role: string;
  // "12 nov.": already formatted.
  passwordChangedAt: string;
  totpConfiguredAt: string;
  sessions: AccountSession[];
}

export interface ChangePasswordRequest {
  currentPassword: string;
  newPassword: string;
}
