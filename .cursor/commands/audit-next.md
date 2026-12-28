# Run Next Pending Codebase Audit

1. Check if `AUDIT_IMPROVEMENTS.md` exists in the project root. If not, read `.cursor/skills/audit-orchestrator/SKILL.md` and run Phase 1 to create it.
2. Inspect `AUDIT_IMPROVEMENTS.md` to see which domain headings already exist, in this exact sequence:
   - `ARCH` -> `.cursor/skills/audit-architecture/SKILL.md`
   - `ONT` -> `.cursor/skills/audit-ontology/SKILL.md`
   - `LOG` -> `.cursor/skills/audit-logic/SKILL.md`
   - `SVC` -> `.cursor/skills/audit-services/SKILL.md`
   - `SEC` -> `.cursor/skills/audit-security/SKILL.md`
   - `UI` -> `.cursor/skills/audit-ui-ux/SKILL.md`
   - `CFG` -> `.cursor/skills/audit-config/SKILL.md`
   - `PERF` -> `.cursor/skills/audit-performance/SKILL.md`
   - `OBS` -> `.cursor/skills/audit-observability/SKILL.md`
   - `UNIT` -> `.cursor/skills/audit-unit-tests/SKILL.md`
   - `INT` -> `.cursor/skills/audit-int-tests/SKILL.md`
   - `DOC` -> `.cursor/skills/audit-docs/SKILL.md`
3. Identify the **first** prefix in the list above that does NOT yet have a `## ... (<PREFIX>)` section in `AUDIT_IMPROVEMENTS.md`.
4. Read ONLY that skill's `SKILL.md` file and execute that single domain audit, appending the findings to `AUDIT_IMPROVEMENTS.md`.
5. **STOP immediately after finishing that one domain.** Do NOT run subsequent domains in this chat. Tell the user which domain completed and remind them to open a fresh chat (`Cmd+N` / `Ctrl+N`) and type `/audit-next` for the next one.
6. If all 12 prefixes are already present in `AUDIT_IMPROVEMENTS.md`, read `.cursor/skills/audit-orchestrator/SKILL.md` and execute Phase 3 (Deduplication & Top 10 ranking).
