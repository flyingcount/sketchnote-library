---
name: audit-services
description: Audits internal services, external API integrations, network resilience, retries, timeouts, and error contracts. Appends SVC-prefixed tasks to AUDIT_IMPROVEMENTS.md.
---

# Services & External Integrations Audit (`SVC`)

## Audit Scope & Checklist
Inspect service classes, API clients, webhooks, background workers, and queue consumers for:
1. **Resilience & Fault Tolerance:** Missing request timeouts, unbounded retries without exponential backoff + jitter, or missing circuit breakers on flaky external APIs.
2. **Idempotency:** Mutations, payment calls, or webhook handlers that cause duplicate side effects if retried.
3. **Error Handling & Propagation:** Raw third-party SDK exceptions leaking directly to end users, inconsistent HTTP status codes, or lost root-cause error context.
4. **Payload & Contract Validation:** Trusting external API responses or webhook payloads without runtime schema validation at the boundary.
5. **Resource Lifecycle:** Unclosed HTTP sessions, database connections, file streams, or event listeners causing resource exhaustion under load.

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
