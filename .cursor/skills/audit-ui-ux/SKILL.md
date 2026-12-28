---
name: audit-ui-ux
description: Audits user interface components, accessibility, responsive layout, async states, and user experience consistency. Appends UI-prefixed tasks to AUDIT_IMPROVEMENTS.md.
---

# User Interface & UX Audit (`UI`)

## Audit Scope & Checklist
Inspect views, components, stylesheets, forms, and user flows for:
1. **Async & Feedback States:** Missing loading skeletons/spinners, unhandled error states (blank screens on API failure), missing empty-state guidance, or buttons lacking disabled/pending states during submission (double-submit risk).
2. **Accessibility (a11y):** Non-semantic HTML (`div` instead of `button`/`nav`), missing `aria-label` or form `<label>` associations, missing keyboard navigation/focus traps in modals, and low color contrast.
3. **Responsiveness & Layout Overflow:** Fixed pixel widths breaking mobile/tablet viewports, un-truncated long user strings overflowing containers, or z-index collisions.
4. **Form Validation & Ergonomics:** Unclear validation messages, validation firing too aggressively before blur, or lost user input on submission error.
5. **Design System Consistency:** Hardcoded hex colors/spacing values instead of design tokens/CSS variables, or duplicated UI primitives (multiple custom modals/buttons).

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
