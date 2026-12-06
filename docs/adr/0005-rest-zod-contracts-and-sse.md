# ADR-0005: REST with shared Zod contracts, SSE for real time

**Status:** Proposed
**Date:** 2026-12-06
**Deciders:** Project maintainers

## Context
The PRD already picks HTTP + SSE and Zod shared between front and back (§11.2, §11.3). What
remains is how the contract is expressed and enforced: how the web client gets types, how the API
validates and serializes, and how SSE events are typed.

## Decision
- **REST + JSON**, resource-oriented paths under `/api` (`/api/server`, `/api/server/start`,
  `/api/mods`, `/api/changes`, `/api/activity`…).
- Each endpoint's request and response schemas live in `@dz/shared/api`. The API uses
  `fastify-type-provider-zod` to validate input and serialize output. The web uses a thin typed
  `fetch` wrapper that parses responses with the same schemas in development.
- **One SSE stream** (`GET /api/events`) carrying a discriminated union of events defined in
  `@dz/shared/events` (`server.state`, `server.progress`, `metrics.sample`, `players`,
  `alerts`, `changes`, `activity`, `mods.status`). Heartbeat every ~15 s. On reconnect the client
  refetches its queries; events carry no replay guarantee.
- Errors follow one shape (`{ code, message, details? }`) with stable codes the UI maps to
  pt-BR messages.

## Options Considered

### Option A: REST + shared Zod (chosen)
| Dimension | Assessment |
|-----------|------------|
| Complexity | Low |
| Type safety | End-to-end, via shared schemas |
| Debuggability | High (curl, browser devtools) |

### Option B: tRPC
**Pros:** end-to-end types with no schema duplication.
**Cons:** couples the client to the server's procedure layout; adds a framework layer over
Fastify; subscriptions would need its own SSE/WebSocket adapter; less obvious for CSRF and
caching rules.

### Option C: OpenAPI-first with code generation
**Pros:** a formal spec, generated clients.
**Cons:** a codegen step for a single consumer we control; Zod already is the source of truth.

### Option D: WebSocket instead of SSE
**Pros:** bidirectional.
**Cons:** nothing needs client → server messages over the stream; SSE reconnects automatically,
works with cookies and plain HTTP proxying.

## Trade-off Analysis
With one client that lives in the same repo, shared schemas give the main benefit of tRPC or
OpenAPI (types on both sides) with the least machinery. REST keeps the HTTP layer plain, which
matters for auth, CSRF and Caddy.

## Consequences
- Easier: adding endpoints; testing with `fastify.inject`; reading traffic in devtools.
- Harder: no generated API docs (can be added later from the Zod schemas if needed).
- Revisit: if a second client (e.g., a bot) appears, generate OpenAPI from the schemas.

## Action Items
1. [ ] Define the error shape and codes in `@dz/shared`.
2. [ ] Define the SSE event union and a typed client helper.
3. [ ] Configure Caddy so `/api/events` is not buffered; verify with an E2E test.
