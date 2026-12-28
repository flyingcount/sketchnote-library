---
name: audit-performance
description: Audits runtime performance, database query efficiency, memory usage, caching, and frontend bundle size. Appends PERF-prefixed tasks to AUDIT_IMPROVEMENTS.md.
---

# Performance & Scalability Audit (`PERF`)

## Audit Scope & Checklist
Inspect data access layers, loops, API handlers, and frontend rendering for:
1. **Database & Query Bottlenecks:** N+1 query patterns inside loops, missing indexes on frequently filtered/joined columns, `SELECT *` fetching huge blobs unnecessarily, or unpaginated list endpoints.
2. **Algorithmic & Memory Efficiency:** Nested $O(n^2)$ array scans (`find`/`filter` inside `map`), loading entire large files/datasets into memory instead of streaming, or unbounded in-memory caches without eviction (LRU/TTL).
3. **Concurrency & Blocking I/O:** Synchronous file/network operations blocking the main event loop, or sequential `await` calls that could run concurrently via `Promise.all` / `asyncio.gather`.
4. **Frontend Rendering & Bundle Size:** Heavy third-party libraries imported wholesale instead of tree-shaken, missing code-splitting/lazy routes, or expensive re-renders on every keystroke.
5. **Caching Opportunities:** Repeated expensive computations or static reference lookups lacking memoization or HTTP cache headers.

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
