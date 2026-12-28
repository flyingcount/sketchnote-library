---
name: audit-config
description: Audits environment configuration, build pipelines, dependency management, Dockerfiles, and deployment settings. Appends CFG-prefixed tasks to AUDIT_IMPROVEMENTS.md.
---

# Configuration, Build & Environment Audit (`CFG`)

## Audit Scope & Checklist
Inspect `.env.example`, config loaders, `package.json`/`pyproject.toml`, Dockerfiles, and CI workflows for:
1. **Startup Fail-Fast Validation:** Missing validation of required environment variables at boot time (app crashing mid-request instead of failing immediately on startup).
2. **Environment Parity & Hardcoding:** Hardcoded `localhost` URLs, ports, file paths, or environment-specific flags (`if env == 'prod'`) scattered in business code instead of centralized config.
3. **Drift in `.env.example`:** Environment variables referenced in code (`process.env.*` / `os.getenv`) that are undocumented in `.env.example` or README.
4. **Dependency & Lockfile Hygiene:** Unpinned major versions, unused dependencies bloating builds, or missing lockfiles (`package-lock.json`, `poetry.lock`, `uv.lock`).
5. **Container & Build Security:** Dockerfiles running as `root`, missing `.dockerignore`, multi-stage build opportunities, or dev dependencies bundled into production artifacts.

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
