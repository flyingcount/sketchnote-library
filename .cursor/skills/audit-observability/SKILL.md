---
name: audit-observability
description: Audits logging practices, error tracking, health checks, metrics, and debugging visibility. Appends OBS-prefixed tasks to AUDIT_IMPROVEMENTS.md.
---

# Observability, Logging & Diagnostics Audit (`OBS`)

## Audit Scope & Checklist
Inspect logging statements, error handlers, middleware, and operational endpoints for:
1. **Unstructured & Noisy Logging:** Raw `console.log` / `print` statements in production code instead of a structured logger with severity levels (`debug`, `info`, `warn`, `error`).
2. **Missing Correlation Context:** Logs lacking request IDs, user/tenant IDs, or job IDs needed to trace a single workflow across services.
3. **PII & Secret Leakage in Logs:** Logging full request bodies, auth headers, tokens, passwords, or sensitive personal data.
4. **Blind Spots in Critical Paths:** Silent background jobs, webhook failures, or external API errors that fail without emitting actionable error logs or alerts.
5. **Health & Readiness Endpoints:** Missing `/health` or `/ready` endpoints verifying database/dependency connectivity for orchestrators and uptime monitors.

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
