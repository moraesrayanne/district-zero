# ADR-0002: API as a single-instance modular monolith with ports and adapters

**Status:** Proposed
**Date:** 2026-12-06
**Deciders:** Project maintainers

## Context
The API holds almost all product logic (PRD §11.3): auth, the server lifecycle, mods, world
settings, pending changes, activity, metrics and alerts. The riskiest parts are not HTTP handlers
but pure logic: patching three lines of `district.ini` without touching anything else, parsing
`SandboxVars.lua` comments, ordering mods by dependency, and deriving the server state from a log.
These must be tested exhaustively with fixtures, without Docker or a real game.

There are two users and one VPS, and the database is SQLite. The process will run as a single
instance.

## Decision
- **Modular monolith**: one deployable, code organized by feature (`modules/auth`, `server`,
  `mods`, `world`, `changes`, `activity`, `metrics`, `alerts`, `backup`).
- **Functional core**: risky logic lives in `src/core/` as pure functions over strings and data,
  with no I/O imports.
- **Ports and adapters**: modules depend on small interfaces (controller client, Steam client,
  file store, clock, repositories); `src/platform/` implements them; tests use fakes.
- **Manual composition root**: one function wires everything. No DI container, no decorators.
- **Single instance by design**: in-process mutex, event bus and timers assume exactly one API
  process. The compose file sets one replica and this is documented as a hard constraint.
- The admin CLI (`cli.ts`) is a second entry point over the same modules and database.

## Options Considered

### Option A: Modular monolith + functional core (chosen)
| Dimension | Assessment |
|-----------|------------|
| Complexity | Medium |
| Cost | None |
| Scalability | One instance, far above what two users need |
| Team familiarity | High |

**Pros:** the risky logic is testable in isolation; features are easy to find; one process to run.
**Cons:** requires discipline on module boundaries (lint rules help).

### Option B: Classic layering by technical type (`routes/`, `services/`, `repositories/`)
**Pros:** familiar, simple at the start.
**Cons:** a feature is spread across folders; services grow into a shared tangle; nothing keeps the
pure logic apart from I/O.

### Option C: Full Clean Architecture / DDD (entities, use-case classes, mappers per layer)
**Pros:** very explicit boundaries.
**Cons:** much ceremony for a two-user tool; most "entities" here are files on disk, not rich
aggregates.

### Option D: Several services (auth, server, mods…)
**Pros:** independent deploys.
**Cons:** network calls and distributed state for a product with no scaling need; more RAM on a
shared VPS; contradicts the cost constraint.

## Trade-off Analysis
Option A keeps the benefit that matters (testing core logic with fixtures, swapping infrastructure
in tests) without the class-heavy ceremony of C. Accepting a single instance removes a whole class
of problems (distributed locks, a pub/sub broker) at no cost, since high availability is not a
requirement beyond "independent from the game" (§9).

## Consequences
- Easier: unit testing parsers and the state machine; replacing an adapter (e.g., the SQLite
  library); reasoning about concurrency.
- Harder: horizontal scaling (not needed; would require an external lock and bus).
- Revisit: if the dashboard ever manages more than one game server.

## Action Items
1. [ ] Create the folder skeleton (`app/`, `modules/`, `core/`, `platform/`).
2. [ ] Add an ESLint boundary rule: `core/` cannot import `node:*`, `platform/` or Fastify.
3. [ ] Write the composition root and a typed config loader (Zod over `process.env`).
