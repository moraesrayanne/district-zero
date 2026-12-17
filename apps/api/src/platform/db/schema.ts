// Entry point of the Drizzle schema, and the only file drizzle-kit reads (drizzle.config.ts).
// Each module declares its own tables in modules/<module>/schema.ts and this file re-exports
// them, so a table stays next to the code that uses it. A module that adds a table adds its
// `export * from '../../modules/<module>/schema';` line here and generates the migration with
// `yarn workspace @dz/api db:generate`.
//
// Conventions for every table:
// - Table and column names are snake_case in the database (`created_at`, not `createdAt`).
// - Dates are UTC integers in milliseconds: `integer({ mode: 'timestamp_ms' })`.
// - The primary key is an auto-increment integer `id`, unless there is a reason not to.
// - JSON goes in a `text` column with `{ mode: 'json' }` and a type taken from the module's Zod
//   schema (`.$type<z.infer<typeof Schema>>()`), parsed again where the data comes from outside.
// - A migration is never edited once it reaches develop; a fix is always a new migration.
export * from '../../modules/activity/schema';
export * from '../../modules/alerts/schema';
export * from '../../modules/auth/schema';
export * from '../../modules/auto-shutdown/schema';
export * from '../../modules/changes/schema';
export * from '../../modules/metrics/schema';
export * from '../../modules/mods/schema';
export * from '../../modules/players-history/schema';
export * from '../../modules/backup/schema';
export * from '../../modules/server/schema';
