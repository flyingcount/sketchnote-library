---
name: audit-security
description: Audits application security including authentication, authorization, secrets management, injection risks, and data exposure. Appends SEC-prefixed tasks to AUDIT_IMPROVEMENTS.md.
---

# Security & Vulnerability Audit (`SEC`)

## Audit Scope & Checklist
Audit all entry points, auth middleware, data queries, and dependencies for:
1. **Secrets & Credentials:** Hardcoded API keys, tokens, passwords, private keys, or `.env` files tracked in git / exposed in client-side bundles.
2. **Authentication & Authorization (IDOR):** Endpoints missing auth checks, broken object-level authorization (users accessing resources by guessing IDs), or privilege escalation paths.
3. **Injection & Input Sanitization:** SQL/NoSQL injection (string interpolation in queries), command injection (`exec`/`spawn`), XSS (`dangerouslySetInnerHTML`), SSRF (unvalidated user URLs), or path traversal.
4. **Cryptography & Session Security:** Weak hashing (MD5/SHA1 for passwords), insecure JWT validation (`none` algorithm, missing expiry), or missing `HttpOnly`/`Secure`/`SameSite` cookie flags.
5. **CORS, CSRF & Rate Limiting:** Overly permissive CORS (`*` with credentials), missing CSRF protection on state-changing routes, or unthrottled auth/expensive endpoints.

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
