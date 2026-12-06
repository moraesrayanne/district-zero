# ADR-0004: Pending changes stored as intents grouped in change sets

**Status:** Proposed
**Date:** 2026-12-06
**Deciders:** Project maintainers

## Context
With the server on, changes wait until the game stops (PRD §7.1). The game rewrites `district.ini`
when it stops, and admins may edit it on the VPS, so whatever we stored earlier may be stale when we
apply (§7.3: re-read, replace only three lines, never write an old copy back). Pending changes have
authors, can be discarded one by one (§7.2), and "Desfazer as últimas mudanças" must revert the keys
changed in the last cycle in both files (§6.2.3).

## Decision
- A pending change is an **intent**, not file content: `mod.install {workshopId, modIds, map?}`,
  `mod.remove {workshopId}`, `sandbox.set {key, value, expectedPrevious}`.
- Changes belong to a **change set**: the open set collects pending changes; applying it closes it
  and records, for each touched key, the value that was in the file right before writing
  (`previous`).
- **Apply** = re-read the current file → compute the new `Mods=`, `WorkshopItems=`, `Map=` (or
  sandbox keys) from the file's current values plus the intents, with dependency ordering and the
  map-before-`Muldraugh, KY` rule → validate → snapshot → atomic write. Only those lines change.
- **Rollback** = a new change set made of the inverse of the last applied one (restore `previous`
  values for the same keys), applied through the same path. Older history stays an SSH task.
- **Two users**: creating a change while the other user has pending changes shows a warning.
  A change to a key that already has a pending change from someone else is rejected with a
  conflict that names the author, unless the user explicitly replaces it (which is logged).
- If a `sandbox.set` finds a file value different from `expectedPrevious`, the change is still
  applied, but the activity entry records that the file had been changed outside the dashboard.

## Options Considered

### Option A: Intents in change sets (chosen)
| Dimension | Assessment |
|-----------|------------|
| Complexity | Medium |
| Safety | High: always computed against the file as it is now |
| Rollback | Natural (inverse intents) |

### Option B: Store the full desired file
**Pros:** trivial to apply.
**Cons:** writes an old copy over a file the game or an admin changed: exactly what §7.3 forbids.

### Option C: Store a text diff/patch
**Pros:** generic.
**Cons:** patches fail or misapply when the file moved underneath; harder to show "who changed
what" and to discard one change.

## Trade-off Analysis
Intents carry meaning ("install X"), which is what the UI lists, what the activity log records and
what can be discarded or inverted. They are recomputed against the live file, so they can't
clobber external edits. The cost is that each intent kind needs its own apply logic, but there
are only three, and their logic lives in the pure `core/` where it's easy to test.

## Consequences
- Easier: the "Alterações pendentes" alert, per-author discard, rollback, conflict detection.
- Harder: the dependency order must be recomputed from the current file on each apply.
- Revisit: when F2 adds the World screen, check whether `sandbox.set` needs batching for large edits.

## Action Items
1. [ ] Model `change_sets` and `changes` tables.
2. [ ] Implement apply/inverse for `mod.install` and `mod.remove` in `core/` (F1); `sandbox.set` in F2.
3. [ ] Tests: apply after an external edit of an unrelated line; after the game rewrote the file;
       discard one of two; rollback.
