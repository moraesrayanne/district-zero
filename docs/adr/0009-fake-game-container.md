# ADR-0009: Fake game container for development and E2E

**Status:** Proposed
**Date:** 2026-12-06
**Deciders:** Project maintainers

## Context
Most of the dashboard's behavior depends on the game container: its states, its log lines
(SteamCMD, loading stages, `SERVER STARTED`, mods loaded), the files it reads at startup and
rewrites on shutdown, and its reaction to SIGTERM. A real Project Zomboid server needs gigabytes
of RAM and a Steam download, takes minutes to start, and can't run in CI. The PRD asks for an E2E
flow with Playwright against a test container and for every file-writing feature to be validated
on a test container before production (§12).

## Decision
Build a small **fake game** image in `dev/fake-game/`:
- prints log lines shaped like the real ones (taken from sanitized real logs), with configurable
  delays;
- simulates "update" (SteamCMD-like lines), "loading" stages and `SERVER STARTED`;
- reads `district.ini` at start and reports "loaded/failed" mods according to it;
- on SIGTERM, waits N seconds, **rewrites `district.ini`** like the real game, then exits;
- writes `*_user.txt` connection lines to simulate players joining and leaving;
- scenario switches via environment variables: `FAIL_START`, `SLOW_UPDATE`, `CRASH_AFTER`,
  `IGNORE_SIGTERM`, `FAIL_MOD=<id>`.

It is used by `compose.dev.yaml` for local development and by the E2E suite in CI.
A final manual validation on a real test container still happens before using a write feature in
production (§12).

## Options Considered

### Option A: Fake game image (chosen)
| Dimension | Assessment |
|-----------|------------|
| Complexity | Low–Medium (a shell or Node script + Dockerfile) |
| Speed | Seconds per scenario |
| Fidelity | As good as the log fixtures it replays |

### Option B: Real game server in CI
**Pros:** full fidelity.
**Cons:** heavy, slow, needs Steam downloads; flaky in CI; impossible for failure scenarios on demand.

### Option C: Mocks only (fake controller in unit tests)
**Pros:** fastest.
**Cons:** never exercises the real controller, Docker, the mounts, atomic writes or SSE through Caddy.

## Trade-off Analysis
The fake container exercises everything we own (controller, Docker API, mounts, file writes,
supervisor, SSE, UI) and can produce every failure on demand. Its fidelity depends on real log
samples, which we need anyway for the parsers (ADR-0003).

## Consequences
- Easier: local development without the game; deterministic E2E for every server state.
- Harder: the fake must be updated when the real log format changes (B42 updates).
- Revisit: if the fake diverges from reality, add a periodic manual check against a real server.

## Action Items
1. [ ] Gather sanitized real logs and a reduced `district.ini` (no secrets) as fixtures.
2. [ ] Implement the fake image with the scenario switches.
3. [ ] Wire it into `compose.dev.yaml` and the E2E job.
