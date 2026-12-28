---
name: audit-orchestrator
description: Master orchestrator for running a modular, multi-domain codebase audit without context dilution. Coordinates the 12 domain-specific audit skills and manages AUDIT_IMPROVEMENTS.md.
---

# Codebase Audit Orchestrator

## Purpose
Coordinate a deep, multi-faceted codebase review across 12 specialized domains while preventing LLM context window dilution. Instead of auditing everything in one pass, this skill guides sequential execution across isolated domain skills and consolidates results into `AUDIT_IMPROVEMENTS.md`.

## Domain Registry & ID Prefixes

| Order | Skill Name | Domain Focus | ID Prefix | Recommended Session Mode |
| :--- | :--- | :--- | :--- | :--- |
| 1 | `audit-architecture` | Design, modularity, coupling, SOLID, folder structure | `ARCH` | Fresh Session |
| 2 | `audit-ontology` | Domain modeling, naming ubiquity, types, schemas | `ONT` | Fresh Session |
| 3 | `audit-logic` | Business logic, edge cases, state machines, complexity | `LOG` | Fresh Session |
| 4 | `audit-services` | APIs, external integrations, retries, timeouts, error handling | `SVC` | Fresh Session |
| 5 | `audit-security` | AuthN/AuthZ, secrets, injection, input validation, deps | `SEC` | Fresh Session |
| 6 | `audit-ui-ux` | Accessibility, responsiveness, state feedback, component reuse | `UI` | Fresh or Batch |
| 7 | `audit-config` | Env vars, feature flags, build scripts, Docker/CI | `CFG` | Batch (with OBS/DOC) |
| 8 | `audit-performance` | N+1 queries, memory leaks, bundle size, caching | `PERF` | Fresh Session |
| 9 | `audit-observability` | Structured logging, metrics, tracing, error boundaries | `OBS` | Batch (with CFG/DOC) |
| 10 | `audit-unit-tests` | Unit coverage gaps, brittle mocks, edge-case assertions | `UNIT` | Fresh Session |
| 11 | `audit-int-tests` | API contracts, DB transactions, E2E critical user journeys | `INT` | Fresh Session |
| 12 | `audit-docs` | README, user manual, API specs, inline docstrings | `DOC` | Batch (with CFG/OBS) |

## Execution Workflow

### Phase 1: Initialize Backlog
If `AUDIT_IMPROVEMENTS.md` does not exist in the project root, create it with the following header:

```markdown
# Codebase Audit & Actionable Improvements

> **Status:** Audit In Progress
> **Execution Rule:** Implement items in priority order (`P0` -> `P1` -> `P2` -> `P3`). Verify all acceptance criteria before checking off a task.

---
```

### Phase 2: Sequential Domain Audits
Instruct the user (or execute step-by-step if explicitly requested) to run each domain skill in `.cursor/skills/<skill-name>/SKILL.md`:
1. **Heavy Audits (1 skill per fresh Agent chat):** `audit-architecture`, `audit-ontology`, `audit-logic`, `audit-services`, `audit-security`, `audit-performance`, `audit-unit-tests`, `audit-int-tests`.
2. **Light Audits (can be batched 2–3 per chat):** `audit-ui-ux`, `audit-config`, `audit-observability`, `audit-docs`.

### Phase 3: Backlog Deduplication & Prioritization
Once all 12 skills have appended their sections to `AUDIT_IMPROVEMENTS.md`, run a final pass using this orchestrator to:
1. Cross-reference overlapping findings (e.g., an `ARCH` refactor that resolves a `LOG` issue) and link dependencies (`Depends on: ARCH-02`).
2. Generate a **Top 10 P0/P1 Quick-Wins & Critical Fixes** index at the top of `AUDIT_IMPROVEMENTS.md`.
