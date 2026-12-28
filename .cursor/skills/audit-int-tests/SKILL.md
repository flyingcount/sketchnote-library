---
name: audit-int-tests
description: Audits integration and end-to-end tests covering API contracts, database persistence, auth flows, and critical user journeys. Appends INT-prefixed tasks to AUDIT_IMPROVEMENTS.md.
---

# Integration & E2E Testing Audit (`INT`)

## Audit Scope & Checklist
Inspect integration/E2E test suites and critical multi-component workflows for:
1. **Untested Critical User Journeys:** Core end-to-end flows (signup/login, primary CRUD lifecycle, payment/checkout, data export) lacking automated verification.
2. **API Contract & Middleware Gaps:** Routes tested by calling controller functions directly rather than exercising full HTTP routing, auth middleware, validation, and serialization.
3. **Database & Transaction Fidelity:** Persistence logic tested only against in-memory mocks instead of real database constraints (unique keys, foreign keys, cascades, migrations).
4. **External Service Contract Mismatches:** Third-party integrations lacking recorded fixtures/contract tests to catch breaking schema changes.
5. **Test Data Teardown & Flakiness:** Integration tests leaving dirty database state or relying on arbitrary `sleep()` delays instead of deterministic polling/assertions.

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
