---
name: audit-architecture
description: Audits software architecture, design patterns, modularity, dependency direction, and separation of concerns. Appends ARCH-prefixed tasks to AUDIT_IMPROVEMENTS.md.
---

# Architecture & Modularity Audit (`ARCH`)

## Audit Scope & Checklist
Inspect the directory tree, module boundaries, imports, and core abstractions for:
1. **Separation of Concerns:** UI components or route handlers containing raw SQL, business rules, or direct HTTP calls.
2. **Dependency Direction & Coupling:** Circular dependencies, tight coupling to concrete third-party SDKs without adapter/wrapper interfaces, or god-objects/god-files (>400 lines doing multiple jobs).
3. **Cohesion & Feature Grouping:** Related domain files scattered arbitrarily instead of grouped cleanly by feature or bounded context.
4. **DRY vs. Premature Abstraction:** Copy-pasted business rules across modules, or overly convoluted inheritance hierarchies where composition is cleaner.
5. **State & Data Flow:** Unpredictable shared mutable state, prop-drilling across 4+ layers, or unclear single sources of truth.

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
