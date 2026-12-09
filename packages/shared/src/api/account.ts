import { z } from 'zod';

import { CurrentPassword, Password, TotpCode, TotpEnrollment } from './auth';

// A sensitive route (AUT-07) asks for the current password in its body: there is no elevated
// session to manage. The result keeps the other fields and the strictness of `schema`.
export function withPasswordConfirmation<
  Shape extends z.core.$ZodShape,
  Config extends z.core.$ZodObjectConfig,
>(schema: z.ZodObject<Shape, Config>) {
  return schema.extend({ password: CurrentPassword });
}

// Never carries the IP or the token: only the row id.
export const SessionInfo = z.strictObject({
  id: z.number().int().positive(),
  current: z.boolean(),
  createdAt: z.iso.datetime(),
  lastUsedAt: z.iso.datetime(),
  browser: z.string().min(1),
  os: z.string().min(1),
});
export type SessionInfo = z.infer<typeof SessionInfo>;

// Routes without a request body, or that answer 204, have no schema to export.

// POST /api/account/password
export const ChangePasswordBody = withPasswordConfirmation(
  z.strictObject({ newPassword: Password }),
);
export type ChangePasswordBody = z.infer<typeof ChangePasswordBody>;

// POST /api/account/totp
export const ReconfigureTotpBody = withPasswordConfirmation(z.strictObject({}));
export type ReconfigureTotpBody = z.infer<typeof ReconfigureTotpBody>;

export const ReconfigureTotpResponse = TotpEnrollment;
export type ReconfigureTotpResponse = TotpEnrollment;

// POST /api/account/totp/confirm
export const ConfirmTotpBody = z.strictObject({ code: TotpCode });
export type ConfirmTotpBody = z.infer<typeof ConfirmTotpBody>;

// GET /api/account/sessions
export const SessionsResponse = z.strictObject({ sessions: z.array(SessionInfo) });
export type SessionsResponse = z.infer<typeof SessionsResponse>;

// POST /api/account/sessions/revoke-others
export const RevokeOthersResponse = z.strictObject({ revoked: z.number().int().nonnegative() });
export type RevokeOthersResponse = z.infer<typeof RevokeOthersResponse>;
