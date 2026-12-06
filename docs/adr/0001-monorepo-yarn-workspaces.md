# ADR-0001: Monorepo with Yarn 4 workspaces

**Status:** Proposed
**Date:** 2026-12-06
**Deciders:** Project maintainers

## Context
The product has three deployable apps (web, API, controller) that share contracts: the same Zod
schemas validate requests in the browser and in the API, and the API and the controller share a
private contract. Everything ships together with one `docker compose up`, is reviewed by the same
two or three people, and runs through one CI pipeline (PRD §12). The PRD already chooses a monorepo
with Yarn 4 workspaces (§11.7, §12). What is left to decide is how much tooling sits on top of it and
how internal packages are consumed.

## Decision
- One repository, Yarn 4 workspaces, `nodeLinker: node-modules`, Yarn binary committed in
  `.yarn/releases` (no Corepack).
- **No Turborepo or Nx.** Root scripts use `yarn workspaces foreach --all --topological --parallel`.
- **Internal packages are consumed from TypeScript source** (`exports` pointing at `src/*.ts`).
  `@dz/shared` has no build step: Vite compiles it into the web bundle and tsup/esbuild bundles it
  into the API and controller.
- A root `tsconfig.base.json` with strict settings; each workspace runs `tsc --noEmit`.
- One ESLint flat config and one Prettier config at the root.

## Options Considered

### Option A: Yarn workspaces only (chosen)
| Dimension | Assessment |
|-----------|------------|
| Complexity | Low |
| Cost | None |
| Scalability | Fine for 4–6 workspaces |
| Team familiarity | High (plain Yarn) |

**Pros:** nothing extra to learn or configure; CI is a handful of commands; matches the PRD.
**Cons:** no task caching, so CI reruns everything on every PR.

### Option B: Yarn workspaces + Turborepo
| Dimension | Assessment |
|-----------|------------|
| Complexity | Low–Medium |
| Cost | None (local cache) |
| Scalability | Good |
| Team familiarity | Medium |

**Pros:** cached lint/test/build, affected-only runs.
**Cons:** one more config and tool for a repo whose full CI should take a few minutes.

### Option C: Nx
**Pros:** powerful graph, generators, boundary rules.
**Cons:** heavy for four packages; opinionated structure; more to maintain than it saves.

### Option D: Separate repositories
**Pros:** independent versioning.
**Cons:** shared contracts would need publishing and version bumps; changes that span web and API
become multiple PRs; nothing here is released independently.

## Trade-off Analysis
Caching only pays off when CI is slow. With four small workspaces, the time Turbo would save is
smaller than the cost of configuring it. Consuming `shared` from source avoids the most common
monorepo friction (forgetting to rebuild a package, stale `dist/` in watch mode). The price is
that each consumer needs a bundler or a TS-aware runner: Vite for web, tsup for builds and `tsx`
for dev in the API and controller, which we would use anyway.

## Consequences
- Easier: atomic PRs across front and back; one lockfile; one CI.
- Harder: nothing enforces package boundaries except lint rules and code review.
- Revisit: add Turborepo if CI goes past ~5 minutes or if more packages appear.

## Action Items
1. [ ] Scaffold root (`package.json`, `.yarnrc.yml`, `.nvmrc`, `tsconfig.base.json`, ESLint, Prettier).
2. [ ] Create the four workspaces with `@dz/*` names and `src/`-based `exports` in `@dz/shared`.
3. [ ] Root scripts: `lint`, `typecheck`, `test`, `build`, `dev`.
