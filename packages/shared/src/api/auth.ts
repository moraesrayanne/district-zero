import { z } from 'zod';
import { Role } from '../domain/role';

// Lowercased before the checks, so "Ana" and "ana" are the same login.
export const Username = z
  .string()
  .toLowerCase()
  .min(3)
  .max(32)
  .regex(/^[a-z0-9._-]+$/);
export type Username = z.infer<typeof Username>;

// For a new password only. Length is the whole policy: no composition rules, spaces allowed. The
// upper bound keeps the hash from spending CPU on a huge text.
export const Password = z.string().min(12).max(128);
export type Password = z.infer<typeof Password>;

// For a password that already exists (login, confirmation). It is not checked against the policy,
// so changing the policy never locks anyone out.
export const CurrentPassword = z.string().min(1).max(128);
export type CurrentPassword = z.infer<typeof CurrentPassword>;

export const TotpCode = z.string().regex(/^\d{6}$/);
export type TotpCode = z.infer<typeof TotpCode>;

export const SESSION_STATES = ['anonymous', 'totp_required', 'first_access', 'active'] as const;

export const FIRST_ACCESS_STEPS = ['password', 'totp'] as const;
export const FirstAccessStep = z.enum(FIRST_ACCESS_STEPS);
export type FirstAccessStep = z.infer<typeof FirstAccessStep>;

export const SessionUser = z.strictObject({
  id: z.number().int().positive(),
  username: z.string().min(1),
  role: Role,
});
export type SessionUser = z.infer<typeof SessionUser>;

// Where the cookie in the request stands. Only `active` may use the rest of the API.
export const SessionState = z.discriminatedUnion('state', [
  z.strictObject({ state: z.literal('anonymous'), reason: z.literal('expired').optional() }),
  z.strictObject({ state: z.literal('totp_required') }),
  z.strictObject({ state: z.literal('first_access'), step: FirstAccessStep }),
  z.strictObject({ state: z.literal('active'), user: SessionUser }),
]);
export type SessionState = z.infer<typeof SessionState>;

// The secret in both fields lets someone add the account to an authenticator. Only the answers
// that start or restart the enrollment may carry it.
export const TotpEnrollment = z.strictObject({
  otpauthUri: z.string().startsWith('otpauth://totp/'),
  secret: z.string().min(1),
});
export type TotpEnrollment = z.infer<typeof TotpEnrollment>;

// Routes without a request body, or that answer 204, have no schema to export.

// GET /api/auth/session
export const SessionResponse = SessionState;
export type SessionResponse = SessionState;

// POST /api/auth/login
export const LoginBody = z.strictObject({
  username: Username,
  password: CurrentPassword,
});
export type LoginBody = z.infer<typeof LoginBody>;

export const LoginResponse = z.strictObject({
  next: z.enum(['totp', 'first_access']),
});
export type LoginResponse = z.infer<typeof LoginResponse>;

// POST /api/auth/totp
export const TotpBody = z.strictObject({ code: TotpCode });
export type TotpBody = z.infer<typeof TotpBody>;

export const TotpResponse = SessionState;
export type TotpResponse = SessionState;

// POST /api/auth/first-access/password
export const FirstAccessPasswordBody = z.strictObject({ newPassword: Password });
export type FirstAccessPasswordBody = z.infer<typeof FirstAccessPasswordBody>;

export const FirstAccessPasswordResponse = SessionState;
export type FirstAccessPasswordResponse = SessionState;

// POST /api/auth/first-access/totp (a POST because it creates the pending secret)
export const FirstAccessTotpResponse = TotpEnrollment;
export type FirstAccessTotpResponse = TotpEnrollment;

// POST /api/auth/first-access/totp/confirm
export const FirstAccessTotpConfirmBody = z.strictObject({ code: TotpCode });
export type FirstAccessTotpConfirmBody = z.infer<typeof FirstAccessTotpConfirmBody>;

export const FirstAccessTotpConfirmResponse = SessionState;
export type FirstAccessTotpConfirmResponse = SessionState;
