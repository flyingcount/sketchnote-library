---
name: audit-unit-tests
description: Audits unit test coverage, test quality, assertion strength, and mock hygiene. Appends UNIT-prefixed tasks to AUDIT_IMPROVEMENTS.md.
---

# Unit Testing Audit (`UNIT`)

## Audit Scope & Checklist
Compare source modules against unit test suites (`*.test.*`, `*.spec.*`, `test_*.py`) for:
1. **Critical Coverage Gaps:** Pure business logic, parsers, validators, state reducers, and financial/domain calculations with zero or minimal unit tests.
2. **Happy-Path Bias:** Tests that only verify valid inputs while ignoring boundary values, malformed inputs, empty collections, and thrown exceptions.
3. **Over-Mocking & Brittle Tests:** Tests mocking internal private methods or implementation details so heavily that refactoring breaks tests even when behavior is unchanged.
4. **Weak or Tautological Assertions:** Tests that execute code without meaningful assertions (`expect(result).toBeDefined()` instead of asserting exact output/state).
5. **Test Isolation & Determinism:** Tests relying on wall-clock time (`Date.now()`), random numbers, network access, or shared mutable state across test cases.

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
