# ADR-0003: In-process supervisor and serialized, persisted operations

**Status:** Proposed
**Date:** 2026-12-06
**Deciders:** Project maintainers

## Context
The server has seven states (PRD §6.2.3). Some come from our own actions (Desligando), some from
the log (Atualizando, Ligando, Ligado), some from timeouts (Falhou ao ligar) and some from things
that happen without us (Com problema, a start from the VPS, Docker's `unless-stopped`). Operations
are long (a startup with updates takes minutes, a stop up to 2 minutes) and multi-step (the
restart cycle in §7.4). Two users can click at the same time; the 03:00 backup must block
everything (§7.5); no file can be written while the game runs (§7.1).

If each HTTP handler called the controller directly, two clicks could interleave, an API restart
mid-operation would lose track of it, and the UI would show whatever the last request assumed.

## Decision
1. **Supervisor**: one long-lived component in the API that observes and owns the server state.
   - Polls the controller for container state (~2 s) and follows the container log while starting.
   - Feeds observations into a **pure reducer** `next(state, event) → state` in `core/server-state`.
   - Publishes state changes on the event bus (→ SSE, activity).
   - Detects external changes: `StartedAt`/`RestartCount` changes with no operation of ours →
     "Com problema" or "started outside the dashboard" (+ pending-changes alert).
2. **Operation runner**: every mutation goes through one runner with a **single-slot mutex**.
   Before running, it checks the backup lock, the current state and the preconditions. A second
   request while one runs gets `409` with the running operation.
3. **Persisted operations**: each operation is a row with its kind, requester and current step.
   On API startup, the supervisor reconciles: a `restart` left at "starting" resumes tracking;
   one left before "stop finished" is marked failed with a reason, never silently retried.
4. **Backup lock**: an atomic `mkdir` lock directory in the shared `run/` folder, used the same way
   by the backup script and the API, with owner and timestamp and a staleness TTL. The API takes
   it while it runs an operation that writes files or changes power, so a backup that starts
   meanwhile waits.

## Options Considered

### Option A: Stateless handlers calling the controller
| Dimension | Assessment |
|-----------|------------|
| Complexity | Low at first, high later |
| Correctness | Weak: races, lost tracking on restart |

**Pros:** least code to start with.
**Cons:** no single source of truth for state; races between users; nothing to resume.

### Option B: In-process supervisor + mutex + persisted operations (chosen)
| Dimension | Assessment |
|-----------|------------|
| Complexity | Medium |
| Cost | None |
| Correctness | Strong for one instance |
| Testability | High: the reducer is pure; the runner is tested with a fake controller and clock |

### Option C: External job queue (BullMQ + Redis, or similar)
**Pros:** retries, visibility, multi-instance.
**Cons:** an extra container and memory on a shared VPS; the problem is one job at a time on one
machine, which a mutex already solves.

### Option D: `flock` for the backup lock
**Pros:** the kernel releases it when the holder dies.
**Cons:** Node has no built-in `flock`; it would need a native addon. `mkdir` is atomic, works on
the bind mount from both sides and is trivial in bash. Staleness is handled with a TTL.

## Trade-off Analysis
B costs some upfront design (the reducer, the operations table), but every critical acceptance
criterion (§15 items 4, 6, 7, 10, 11) depends on knowing the true state and never running two
mutations at once. Deriving state from observation, rather than from what we asked for, is what
makes the "started outside the dashboard" and "Com problema" cases work.

## Consequences
- Easier: a single place to enforce "no writes while running" and "nothing during the backup";
  a consistent state across tabs and users via SSE.
- Harder: the reducer and the log markers need good fixtures from real logs.
- Revisit: polling interval vs. Docker events streaming if 2 s polling proves too slow or costly.

## Action Items
1. [ ] Collect sanitized real logs of: normal start, start with game update, start with mod
       download, failed start, stop.
2. [ ] Implement `core/server-state` reducer + `core/log-markers` with those fixtures.
3. [ ] Define the lock protocol (path, file contents, TTL) and share it with the backup script owner.
4. [ ] Implement the runner and the operations table; test the API-restart-mid-operation case.
