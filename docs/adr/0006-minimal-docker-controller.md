# ADR-0006: Minimal controller over the raw Docker Engine API

**Status:** Proposed
**Date:** 2026-12-06
**Deciders:** Project maintainers

## Context
Access to the Docker socket is root on the host. Common socket proxies filter by kind of
operation, not by container (PRD §11.4), so a compromised API could act on every container on a
shared VPS. The PRD isolates Docker access in a separate service, the controller, written in
Node + TypeScript, with a fixed list of operations on the `district-zero` container. This ADR
decides how to build it.

## Decision
- `node:http` server, Zod for the few inputs, **no Docker SDK**: a hand-written client sends exactly
  these requests to the Engine API over the Unix socket:
  `GET /containers/{name}/json`, `GET /containers/{name}/stats?stream=false`,
  `POST /containers/{name}/start`, `POST /containers/{name}/stop?t=120`,
  `POST /containers/{name}/restart?t=120`, `GET /containers/{name}/logs` (with `follow`, `since`,
  `tail`).
- `{name}` comes from the environment at boot and is validated against a strict pattern. No
  request field can reach a Docker URL.
- Its HTTP surface mirrors those operations; everything else is 404.
- Bearer secret, constant-time comparison; only reachable on the `control` network.
- Container hardening: read-only root filesystem, `cap_drop: [ALL]`, `no-new-privileges`,
  non-root user with the socket's GID, small memory limit.
- A test asserts the complete set of Docker requests the code can issue.

## Options Considered

### Option A: Hand-written client on `node:http` (chosen)
| Dimension | Assessment |
|-----------|------------|
| Complexity | Low (a few hundred lines) |
| Attack surface | Minimal: no dependencies with Docker access |
| Team familiarity | High (same stack as the API) |

### Option B: `dockerode`
**Pros:** convenient, handles log demultiplexing.
**Cons:** a large dependency tree on the most privileged component; exposes the whole API surface
in-process, so the allowlist is only as good as our wrapper.

### Option C: Off-the-shelf socket proxy (e.g., docker-socket-proxy)
**Pros:** no code.
**Cons:** filters by endpoint type, not by container; the reason the PRD rejected it.

### Option D: Controller in Go
**Pros:** a tiny static binary, small image.
**Cons:** a second language in the repo and in CI; the PRD fixes Node + TypeScript.

## Trade-off Analysis
Every line and dependency in this service runs with root-equivalent power. Writing the six
requests by hand (plus log-stream demultiplexing, a few dozen lines) is cheaper than auditing
a library, and makes the allowlist visible in one file.

## Consequences
- Easier: auditing; reasoning about what a compromised API can do (start/stop/read one container).
- Harder: we own the log demultiplexing and the Engine API version pinning.
- Revisit: if graceful shutdown requires sending `quit` to the game's stdin (risk #1 in the
  architecture doc), add exactly that operation, with an ADR update.

## Action Items
1. [ ] Confirm how the game image handles SIGTERM (save within 120 s?).
2. [ ] Implement the client, the server and the allowlist test.
3. [ ] Pin the Docker Engine API version in the request path.
