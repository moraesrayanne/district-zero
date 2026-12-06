# District Zero Dashboard · Architecture

**Status:** Proposed
**Date:** 2026-12-06
**Source:** [`docs/prd-dashboard.md`](prd-dashboard.md) (section numbers below refer to it)

This document turns the PRD into a concrete architecture: how the repository is organized, how each
application is structured internally, how the parts talk to each other, and which decisions are
still open. Individual decisions with trade-offs live in [`docs/adr/`](adr/).

---

## 1. Architectural drivers

The PRD sets the overall shape (§11). These are the forces that drive the finer decisions:

| Driver (PRD) | Consequence for the architecture |
|---|---|
| Two users, one VPS, no extra infra cost (§4, §5) | One API instance, SQLite, no Redis/queue/broker, no orchestrator. Concurrency is handled in-process. |
| Shared VPS, low footprint (§5) | Small images, per-container CPU/memory limits, no always-on heavy processes. |
| Game files are fragile and also edited by hand on the VPS (§7.3, §7.6) | One writer, read again right before patching, atomic writes, a copy before every write. |
| Docker socket = root on the host (§10, §11.4) | An isolated, minimal controller with a fixed list of operations on one container. |
| Server off most of the time; startup can take minutes (§1.1, §6.2.3) | Long-running operations with state visible in real time: an in-process **supervisor** + SSE. |
| Admins without SSH must be able to recover (§4, §6.2.3) | Persisted operations and change sets, so "undo the last changes" is a first-class flow. |
| Game can be started outside the dashboard (`unless-stopped`, §7.7) | The state is **reconciled** from observation (container + log), never just assumed from our own commands. |
| Daily backup at 03:00 shares the files (§7.5) | A lock protocol shared with a bash script, checked before every mutation. |
| Public repo (§5, §10) | No secrets, IPs or real config files; synthetic fixtures; a fake game container for tests. |
| Panel in ≤ 2 s on 4G (§9) | SPA with route-level code splitting and a small bundle budget; no SSR server. |

## 2. Containers and networks

```
                Internet
                   │ 80/443
┌──────────────────┴───────────────────┐
│ caddy        TLS, security headers,   │  network: edge
│              serves apps/web (static) │
└──────────────────┬───────────────────┘
                   │ /api/* (HTTP + SSE)
┌──────────────────┴───────────────────┐  networks: edge, control
│ api          Fastify, SQLite, domain  │  volumes: dashboard data (rw),
│              logic, supervisor, SSE   │  zomboid/Server (rw), zomboid/Logs (ro),
└──────────────────┬───────────────────┘  workshop content (ro), appmanifest (ro),
                   │ fixed operations,    │  run/ (lock + backup result)
                   │ shared secret        │
┌──────────────────┴───────────────────┐  network: control (internal: true)
│ controller   allowlist over the       │  volume: /var/run/docker.sock
│              Docker Engine API        │
└──────────────────┬───────────────────┘
                   │ Docker API (one container only)
            ┌──────┴───────┐
            │ district-zero │  game container, managed outside this repo
            └──────────────┘
```

- `edge` connects Caddy and the API. `control` is an `internal: true` network shared only by the
  API and the controller. Caddy can't reach the controller, and the controller has no route out.
- Only Caddy publishes ports (§11.6). The API and the controller publish nothing.
- Every container has `mem_limit`/`cpus`, `read_only: true` where possible, `cap_drop: [ALL]`,
  `no-new-privileges`, and runs as a non-root user (the controller runs with the GID of the Docker
  socket).

## 3. Repository layout

Monorepo with Yarn 4 workspaces, no extra build orchestrator ([ADR-0001](adr/0001-monorepo-yarn-workspaces.md)).

```
apps/
  web/            React SPA (Vite)
  api/            Fastify API + admin CLI (same codebase, two entry points)
  controller/     Minimal Docker allowlist service
packages/
  shared/         Zod schemas, API/SSE contracts, controller contract, domain constants
dev/
  fake-game/      Container that emulates the game server for dev and E2E (ADR-0009)
deploy/
  compose.yaml    Production compose (caddy, api, controller)
  compose.dev.yaml  Adds fake-game and dev overrides
  Caddyfile
  .env.example    Every variable, with placeholder values only
docs/
  prd-dashboard.md, architecture.md, adr/
e2e/              Playwright tests against the dev compose
```

Package names use the `@dz/*` scope (`@dz/web`, `@dz/api`, `@dz/controller`, `@dz/shared`).

## 4. Backend: API

### 4.1 Style

A **modular monolith** organized by feature, with ports and adapters at the edges and a pure
"functional core" for the risky logic ([ADR-0002](adr/0002-api-modular-monolith.md)).

```
apps/api/src/
  main.ts                 HTTP server entry point
  cli.ts                  Admin CLI entry point (create user, reset password/2FA)
  app/
    composition-root.ts   Wires adapters into modules (manual DI, no container)
    http.ts               Fastify instance, plugins, error handler, auth hooks
  modules/
    auth/                 login, TOTP, recovery codes, sessions, lockout, step-up
    server/               supervisor, state machine, power commands, players
    mods/                 installed list, workshop search, install/remove, guards
    world/                SandboxVars schema + form values (F2)
    changes/              pending changes, change sets, apply, rollback
    activity/             activity log, IP retention
    metrics/              sampling, rollups, history queries
    alerts/               alert derivation and acknowledgements
    backup/               backup lock, backup result reader
  core/                   Pure, dependency-free, heavily tested
    ini/                  district.ini reader + line patcher (Mods=, WorkshopItems=, Map=)
    lua/                  SandboxVars.lua parser, comment metadata extractor, writer
    mod-order/            dependency ordering for Mods=, Map= insertion rule
    server-state/         state machine reducer (events → state)
    log-markers/          parsers for SteamCMD, startup stages, SERVER STARTED, mod loading
  platform/               Adapters (implement the ports the modules declare)
    db/                   SQLite connection, schema, migrations
    controller-client/    HTTP client for the controller
    steam/                Steam Web API client
    files/                atomic write, snapshots, path sandbox
    clock/, events/, logger/, config/
```

Rules:
- `core/` imports nothing from Node I/O, Fastify or the DB. It is pure functions over strings and
  data, so it runs in tests with fixtures alone.
- A module talks to another module only through its exported service, never its repository.
- Modules depend on **ports** (small interfaces); `platform/` implements them; tests swap them for
  fakes.

### 4.2 Runtime inside the API process

One Node process, one instance (SQLite and the in-process mutex both rely on this; see ADR-0002).
Besides the HTTP server, it runs:

| Component | Responsibility |
|---|---|
| **Supervisor** | Keeps the server state up to date: polls the controller (~2 s), follows the container log during startup, reduces observations into the state machine (§6.2.3), detects "Com problema" and "started outside the dashboard". |
| **Operation runner** | Runs every mutation (power, file write, apply pending, rollback) one at a time behind a single mutex, after checking the backup lock. Each operation is persisted with its current step ([ADR-0003](adr/0003-server-supervisor-and-operations.md)). |
| **Event bus** | Typed in-process emitter. Modules publish domain events; the SSE endpoint and the activity log subscribe. |
| **Collectors** | Metrics sampling, `*_user.txt` polling for players, backup-result polling. |
| **Scheduler** | Plain timers: retention cleanup (IP 90 d, metrics 30 d, snapshots 20), auto-shutdown (F2). |

### 4.3 Data model (first cut)

All timestamps are stored in UTC and shown in `America/Sao_Paulo`.

| Table | Purpose |
|---|---|
| `users` | username, argon2 hash, encrypted TOTP secret, last accepted TOTP step, `must_change_password`, lockout counters |
| `recovery_codes` | hashed single-use codes, `used_at` |
| `sessions` | hashed token, user, created/last-seen, IP, user agent, revoked |
| `activity` | time, actor (`NULL` = Sistema), action, details (JSON), IP (cleared after 90 d) |
| `change_sets` | a group of changes applied in one server cycle: `pending`, `applied`, `discarded`, `rolled_back` |
| `changes` | intent (`mod.install`, `mod.remove`, `sandbox.set`), payload, previous value, author, status |
| `operations` | `start`, `stop`, `restart`, `recover`, `write`: requester, status, current step, error |
| `server_observations` | last container `StartedAt`/`RestartCount`, desired state, last known game version |
| `metric_samples`, `metric_rollups` | raw samples (short retention) and 1-min aggregates (30 d) |
| `alert_acks` | which alert occurrence was marked as seen, by whom |

File snapshots (the 20 copies, §7.6) are files on the dashboard data volume, not rows.

### 4.4 Key flows

**Ligar (start)**: runner acquires the mutex → checks the backup lock → applies pending change
sets (re-read + patch + atomic write, §7.3) → controller `start` → supervisor follows the log:
`Atualizando` → `Ligando` (stages) → `Ligado` or `Falhou ao ligar` on timeout → checks which new
mods loaded → activity entries.

**Install a mod, server off**: validate (Steam details, Mod IDs, dependencies) → runner → snapshot
→ re-read `district.ini` → patch the three lines → atomic write → activity. **Server on**: the same
intent is stored as a pending change; nothing touches the disk (§7.1).

**Restart cycle (§7.4)**: controller `stop` (120 s grace) → wait for exit → snapshot → apply pending
→ `start` → same tracking as Ligar. Each step is persisted, so if the API restarts halfway the
supervisor resumes or marks the operation failed from what it observes.

**Desfazer as últimas mudanças**: requires the password (AUT-07) → builds a new change set with the
inverse of the last applied one (previous values of the same keys, both files) → applies → starts.

## 5. Backend: controller

([ADR-0006](adr/0006-minimal-docker-controller.md))

- Node + TypeScript, `node:http` only, Zod for input, **no Docker SDK**: it calls the Docker Engine
  API over the Unix socket with a hand-written list of requests.
- The target container name is read from the environment at boot. It is never taken from a request.
- Operations: `GET /state`, `GET /stats`, `POST /start`, `POST /stop` (fixed grace period),
  `POST /restart`, `GET /logs` (streamed, demultiplexed). Anything else returns 404.
- `Authorization: Bearer <secret>` compared with `timingSafeEqual`. The secret is only in `.env`.
- Target size: a few hundred lines, with tests that assert the exact list of Docker endpoints it can
  call.

## 6. Frontend

([ADR-0007](adr/0007-frontend-spa-architecture.md))

```
apps/web/src/
  main.tsx
  app/            providers, router, app shell (nav, action bar, alerts), auth + device guards
  routes/         thin route modules: load data, compose features
  features/
    auth/ panel/ power/ mods/ world/ activity/ account/ alerts/
      api.ts        TanStack Query hooks (queries, mutations) for this feature
      components/   feature UI
      model/        pure helpers (formatting, view models)
  shared/
    api/            fetch client (cookies, CSRF header, error mapping), SSE client
    ui/             design-system components (wrapping the headless library)
    lib/            date/time in America/Sao_Paulo, units, copy-to-clipboard, media queries
```

- **SPA**, static files served by Caddy. No SSR: nothing to index, and SSR would add a Node server
  on the edge.
- **Server state** in TanStack Query. **Real time**: one `EventSource` opened by the app shell;
  events either write into the query cache (state, metrics, players) or invalidate queries
  (pending changes, activity, mods). On reconnect, every live query is refetched (snapshot +
  events).
- **Forms**: React Hook Form + the Zod schemas from `@dz/shared`. The World screen (F2) renders
  generically from a schema the API derives from `SandboxVars.lua`.
- **Mobile restrictions (§8.2)**: a route guard driven by a media query shows "Esta área só está
  disponível no computador". This is UX, not security: the API does not distinguish devices.
- **Boundaries**: `features/*` don't import each other's internals; `shared/` imports no feature.
  Enforced by an ESLint rule.
- Copy is pt-BR only, written in the components; no i18n library until a second language exists.

## 7. Shared package and contracts

([ADR-0005](adr/0005-rest-zod-contracts-and-sse.md))

`@dz/shared` exports Zod schemas and inferred types, consumed **from source** (no build step):

- `api/*`: request/response schemas per endpoint, used by Fastify (`fastify-type-provider-zod`)
  and by the web client;
- `events`: a discriminated union of every SSE event;
- `controller`: the API ↔ controller contract, on a separate subpath export (`@dz/shared/controller`)
  so it never ends up in the browser bundle;
- `domain`: server states, alert kinds, change kinds, limits.

## 8. Cross-cutting concerns

| Concern | Approach |
|---|---|
| Sessions | Opaque random token in a `Secure; HttpOnly; SameSite=Strict` cookie; only its hash is stored. 7-day idle expiry (AUT-06). |
| CSRF | `SameSite=Strict` plus an `Origin`/`Sec-Fetch-Site` check on every non-GET request, JSON bodies only. |
| Step-up (AUT-07) | Sensitive endpoints take the password in the request body. No "elevated session" state to manage. |
| Brute force | Lockout counters persisted per user (they survive restarts), plus `@fastify/rate-limit` per IP. |
| TOTP | Secret encrypted at rest with a key from the environment, so a leaked DB backup doesn't expose it; last accepted time step stored to reject reuse. |
| File safety | Path sandbox (only the mounted dirs), atomic write (temp file + fsync + rename in the same directory), snapshot before writing, validation before writing. |
| Backup lock | Atomic `mkdir` lock directory in `run/` with owner and timestamp, the same protocol in bash and Node; stale after a TTL. |
| Time | UTC in storage, `America/Sao_Paulo` in the UI and when computing the 03:00 window. |
| Logs | Structured JSON (pino, which Fastify already uses), with redaction of cookies, passwords and `.ini` content. |
| Config | One Zod-validated config object read from the environment at boot; the process fails fast if anything is missing. |

## 9. Testing and local development

([ADR-0009](adr/0009-fake-game-container.md))

| Level | What | Tooling |
|---|---|---|
| Unit | `core/` (ini, lua, mod order, state machine, log markers) with synthetic fixtures | Vitest |
| Module | services with fake ports (fake controller, in-memory SQLite, temp dirs) | Vitest |
| HTTP | routes via `fastify.inject`, auth and CSRF included | Vitest |
| Controller | against a fake Docker socket server; asserts the allowlist | Vitest |
| E2E | full compose with the **fake game** container | Playwright |
| Accessibility | axe checks in the E2E run | Playwright + axe |

`yarn dev` runs Vite and the API in watch mode against `compose.dev.yaml` (controller +
fake-game). Nobody needs a real Project Zomboid server to work on the dashboard.

## 10. Build and deployment

- `web`: Vite build copied into a Caddy image (multi-stage).
- `api` and `controller`: bundled with tsup/esbuild into one file each; native modules (SQLite,
  argon2) stay external and are installed with `yarn workspaces focus --production`.
  Base image `node:<lts>-slim` (glibc, to avoid native-module surprises on musl).
- Manual deploy from `main` (§12): `git pull && docker compose -f deploy/compose.yaml up -d --build`.

## 11. Risks and things to validate early

These can change the design and should be checked before or during the first tasks:

1. **Graceful stop.** `docker stop` sends SIGTERM. We need to confirm the game image turns that into
   a proper save-and-quit within 120 s. If it doesn't, the controller needs one more operation
   (send `quit` to the server's stdin), which changes ADR-0006.
2. **File ownership.** The API writes files the game also writes. The API must run with the same
   UID/GID as the game container, or writes will fail or change ownership.
3. **Atomic rename on bind mounts.** It works only if the **directory** is mounted (as §11.5 says),
   never a single file.
4. **What "metrics" means (PAI-02).** Game container (`docker stats`) or the whole VPS? This
   proposal assumes the game container for CPU/memory/network and the game volume for disk.
5. **Detecting "Com problema".** It relies on the container's `StartedAt`/`RestartCount` changing
   without an operation of ours. To be confirmed with the fake game and the real container.
6. **Log format and B42 specifics.** The startup markers and the `Mods=` format must come from
   real (sanitized) logs and files before the parsers are written.
7. **SSE through Caddy.** Confirm that streaming isn't buffered and that idle timeouts don't cut the
   stream (send a heartbeat every ~15 s).
8. **Steam data.** Mod IDs come from the item description text and dependencies from the item's
   children; both need validation against real Workshop items (KI5 + `damnlib`).

## 12. Decision index

| ADR | Decision | Status |
|---|---|---|
| [0001](adr/0001-monorepo-yarn-workspaces.md) | Monorepo with Yarn 4 workspaces, no Turbo/Nx, internal packages consumed from source | Proposed |
| [0002](adr/0002-api-modular-monolith.md) | API as a single-instance modular monolith with ports and adapters | Proposed |
| [0003](adr/0003-server-supervisor-and-operations.md) | In-process supervisor + serialized, persisted operations | Proposed |
| [0004](adr/0004-pending-changes-as-intents.md) | Pending changes stored as intents grouped in change sets | Proposed |
| [0005](adr/0005-rest-zod-contracts-and-sse.md) | REST + shared Zod contracts, SSE for real time | Proposed |
| [0006](adr/0006-minimal-docker-controller.md) | Minimal controller over the raw Docker Engine API | Proposed |
| [0007](adr/0007-frontend-spa-architecture.md) | Feature-based SPA, TanStack Query + SSE, no global store | Proposed |
| [0008](adr/0008-sqlite-access-library.md) | Drizzle ORM over SQLite (to confirm in a spike) | Proposed |
| [0009](adr/0009-fake-game-container.md) | Fake game container for development and E2E | Proposed |

Still open from the PRD (§16) and not decided here: component library (#7, with the design spec),
reverse proxy shared with other VPS services (#1), timeouts (#3), new version detection (#4),
"Criar backup agora" (#5), domain (#11).
