---
name: audit-logic
description: Audits core business logic, edge cases, state transitions, concurrency, and algorithmic correctness. Appends LOG-prefixed tasks to AUDIT_IMPROVEMENTS.md.
---

# Business Logic & Edge-Case Audit (`LOG`)

## Audit Scope & Checklist
Trace core workflows, calculations, conditionals, and state machines line-by-line for:
1. **Boundary & Edge Cases:** Empty arrays, zero/negative numbers, `null`/`undefined`, leap years/timezones (UTC vs. local), floating-point precision errors in financial/scientific math, and off-by-one loops.
2. **Invalid State Transitions:** Missing state-machine guards allowing entities to jump to illegal states (e.g., refunding an unpaid order, editing a finalized record).
3. **Race Conditions & Concurrency:** Check-then-act patterns without locks/transactions, non-atomic read-modify-write operations, or stale closures in async UI hooks.
4. **Cyclomatic Complexity:** Deeply nested `if/else` or `switch` blocks (>3 levels) that should be refactored into guard clauses, lookup tables, or strategy patterns.
5. **Silent Failures:** Empty `catch` blocks, swallowed errors returning fallback defaults that mask corrupted state, or unvalidated assumptions on array indexing (`arr[0]`).

## Output Schema & Rules (Strict)

1. **Read-Only Audit:** Do **NOT** modify application source code during this audit. Only create or append to `AUDIT_IMPROVEMENTS.md` in the project root.
2. **Idempotency & Appending:**
   - If `AUDIT_IMPROVEMENTS.md` does not exist, create it with a `# Codebase Audit & Actionable Improvements` header and a summary table.
   - Read existing IDs in `AUDIT_IMPROVEMENTS.md` before writing so you do not duplicate findings or collide on task IDs.
   - Append your findings under a dedicated `## <Domain Name> (<PREFIX>)` section.
3. **Actionable Task Format:** Every finding MUST follow this exact template so an execution agent can implement it autonomously:

```markdown
### [ ] <PREFIX>-01: <Concise, Imperative Title>
- **Priority:** P0 (Critical / Security / Broken) | P1 (High / Logic / Architecture) | P2 (Medium / Maintainability / UX) | P3 (Low / Polish)
- **Effort:** S (<30m) | M (30m–2h) | L (>2h)
- **Target Files:** `path/to/file1.ext`, `path/to/file2.ext`
- **Issue / Smell:** <Specific description of the flaw, citing exact functions, lines, or patterns>
- **Proposed Fix:** <Step-by-step refactoring or implementation instructions>
- **Acceptance Criteria:**
  - [ ] <Verifiable condition or test assertion>
  - [ ] <Existing tests pass and no regressions introduced>
```
