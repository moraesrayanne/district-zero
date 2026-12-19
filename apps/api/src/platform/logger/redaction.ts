export const CENSOR = '[redacted]';

// pino redacts by key, never by text: a sensitive value that was glued into a message
// string is not caught here (see the rule at the top of create-logger.ts).
const SENSITIVE_KEYS = [
  'password',
  'currentPassword',
  'newPassword',
  'temporaryPassword',
  'code',
  'totp',
  'secret',
  'token',
  'content',
  'ini',
  'DZ_CONTROLLER_SECRET',
  'DZ_TOTP_KEY',
  'totpKey',
  'otpauthUri',
  'key',
  'apiKey',
  'DZ_STEAM_API_KEY',
] as const;

// A wildcard stands for exactly one level, so each key is listed at the top level and up to
// three levels deep. That covers err.details.password and config.controller.secret.
const MAX_WILDCARD_DEPTH = 3;

const keyPaths = SENSITIVE_KEYS.flatMap((key) => [
  key,
  ...Array.from({ length: MAX_WILDCARD_DEPTH }, (_, depth) => `${'*.'.repeat(depth + 1)}${key}`),
]);

export const REDACT_PATHS = [
  'req.headers.cookie',
  'req.headers.authorization',
  'res.headers["set-cookie"]',
  ...keyPaths,
];
