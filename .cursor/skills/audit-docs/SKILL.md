---
name: audit-docs
description: Audits project documentation, README setup instructions, end-user manual, API documentation, and architectural decision records. Appends DOC-prefixed tasks to AUDIT_IMPROVEMENTS.md.
---

# Documentation & User Manual Audit (`DOC`)

## Audit Scope & Checklist
Inspect `README.md`, `docs/`, API specs, CLI `--help` text, and complex code modules for:
1. **Onboarding & Setup Accuracy:** Outdated installation commands, missing prerequisites, inaccurate port numbers, or broken quickstart steps in `README.md`.
2. **End-User Manual & Workflows:** Missing or incomplete user-facing documentation explaining core features, configuration options, expected inputs/outputs, and troubleshooting common errors.
3. **API & Interface Documentation:** Undocumented REST/GraphQL endpoints, request/response schemas, authentication requirements, or error codes.
4. **Architectural & Operational Runbooks:** Missing high-level system architecture diagram/overview, database migration instructions, or backup/recovery procedures.
5. **Code-Level Clarity:** Complex algorithms, regexes, non-obvious business workarounds, or public library functions lacking concise docstrings explaining *why* (not just *what*).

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
