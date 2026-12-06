# ADR-0007: Feature-based SPA with TanStack Query and SSE, no global store

**Status:** Proposed
**Date:** 2026-12-06
**Deciders:** Project maintainers

## Context
The PRD fixes Vite + React + TypeScript, static hosting on Caddy, Zod shared with the API and SSE
(§11.2). Almost all UI state is server state: server status, metrics, players, mods, pending
changes, activity. It changes on its own (other user, game, backup) and must show up within 5 s
(§9). The Panel must load in 2 s on 4G. The World screen (F2) has 330 fields in 15 categories.
The component library is still open (§16 #7) and depends on the design spec.

## Decision
- **SPA, no SSR.**
- **Feature-based folders** (`features/<name>/{api.ts, components/, model/}`), thin `routes/`,
  and `shared/{api,ui,lib}`. Features don't import each other's internals; `shared` imports no
  feature (ESLint-enforced).
- **TanStack Query** for all server state. **One `EventSource`** in the app shell routes events
  into the query cache (`setQueryData` for state/metrics/players, `invalidateQueries` for
  lists). No Redux/Zustand; the little client-only state (dialogs, filters) stays local or in the
  URL.
- **Router**: TanStack Router (typed routes and search params: Workshop search, sort and page live
  in the URL). React Router is an acceptable alternative.
- **Forms**: React Hook Form + `zodResolver` with schemas from `@dz/shared`.
- **Performance**: route-level code splitting (World, Mods, Activity and the charts are lazy);
  a bundle budget checked in CI for the Panel route; a light time-series chart library
  (e.g., uPlot) rather than a heavy general-purpose one.
- **Components**: a headless, accessible library (e.g., React Aria Components or Radix) wrapped
  in `shared/ui`; the final choice goes with the design spec.

## Options Considered

### Option A: Feature-based SPA + TanStack Query (chosen)
| Dimension | Assessment |
|-----------|------------|
| Complexity | Low–Medium |
| Fit for server-driven, live data | High |
| Bundle size | Small |

### Option B: Global store (Redux Toolkit / Zustand) holding server data
**Pros:** one place for all state.
**Cons:** reimplements caching, refetching and invalidation that TanStack Query already does.

### Option C: SSR framework (Next.js, React Router framework mode)
**Pros:** faster first paint in theory.
**Cons:** needs a Node server at the edge; no SEO need; contradicts static hosting; more moving
parts on the shared VPS.

### Option D: Folders by technical type (`components/`, `hooks/`, `pages/`)
**Pros:** familiar.
**Cons:** a feature is scattered across the tree; boundaries erode as the app grows.

## Trade-off Analysis
The app is a thin, live view over server state. Putting that state in a query cache fed by SSE gives
consistent screens across tabs and users with very little code. Feature folders keep F2/F3
additions (World, Backups, Log) as new folders rather than edits everywhere.

## Consequences
- Easier: adding screens; keeping data fresh; testing features in isolation.
- Harder: the SSE → cache mapping must be kept in sync with the event union (typed, so the
  compiler helps).
- Revisit: component library once the design spec exists.

## Action Items
1. [ ] Scaffold `app/`, `routes/`, `features/`, `shared/` with lint boundaries.
2. [ ] Implement the API client, error mapping and the SSE dispatcher.
3. [ ] Add the bundle budget and axe checks to CI.
4. [ ] Pick the component library together with the design spec.
