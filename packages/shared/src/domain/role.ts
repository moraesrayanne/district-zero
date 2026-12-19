import { z } from 'zod';

// The two fixed profiles of a user (ADR-0018). What each one may do is decided by the API.
export const ROLES = ['admin', 'operator'] as const;
export const Role = z.enum(ROLES);
export type Role = z.infer<typeof Role>;
