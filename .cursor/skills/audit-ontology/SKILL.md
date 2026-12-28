---
name: audit-ontology
description: Audits domain modeling, ubiquitous language, naming consistency, data schemas, and type safety. Appends ONT-prefixed tasks to AUDIT_IMPROVEMENTS.md.
---

# Domain Ontology & Data Modeling Audit (`ONT`)

## Audit Scope & Checklist
Inspect types, interfaces, database schemas, DTOs, enums, and variable/function naming across the codebase for:
1. **Ubiquitous Language Drift:** The same business entity called different names across layers (e.g., `User` in DB, `Account` in API, `Profile` in UI without explicit mapping).
2. **Primitive Obsession:** Raw `string`, `number`, or `any`/`dict` used where branded types, enums, value objects, or strict union types should enforce invariants (e.g., currency, status codes, IDs).
3. **Schema & Type Synchronization:** Mismatches between database schemas, backend validators (Zod/Pydantic/JSON Schema), and frontend TypeScript types.
4. **Nullability & Optionality Ambiguity:** Overuse of optional fields (`?` / `Optional`) forcing defensive null checks everywhere instead of modeling distinct lifecycle states (e.g., `DraftOrder` vs. `SubmittedOrder`).
5. **Misleading Identifiers:** Boolean flags without `is`/`has`/`can` prefixes, functions whose names hide side effects, or generic names (`data`, `item`, `manager`, `utils`).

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
