#!/usr/bin/env bash
set -euo pipefail

SKILLS=(
  "audit-architecture"
  "audit-ontology"
  "audit-logic"
  "audit-services"
  "audit-security"
  "audit-ui-ux"
  "audit-config"
  "audit-performance"
  "audit-observability"
  "audit-unit-tests"
  "audit-int-tests"
  "audit-docs"
)

echo "=== Phase 1: Initializing AUDIT_IMPROVEMENTS.md ==="
agent -p --force "Read .cursor/skills/audit-orchestrator/SKILL.md and execute Phase 1 to initialize AUDIT_IMPROVEMENTS.md if it does not exist. Do not modify any source code."

for skill in "${SKILLS[@]}"; do
  echo ""
  echo "=== Running $skill (Fresh Context) ==="
  agent -p --force "Read .cursor/skills/${skill}/SKILL.md and execute a thorough audit of this codebase following all rules in that file. Append your findings to AUDIT_IMPROVEMENTS.md. Strictly read-only on application source code."
done

echo ""
echo "=== Phase 3: Deduplicating & Ranking Top 10 ==="
agent -p --force "Read .cursor/skills/audit-orchestrator/SKILL.md and execute Phase 3 on AUDIT_IMPROVEMENTS.md to cross-reference dependencies and generate the Top 10 P0/P1 Quick-Wins index at the top of the file."

echo ""
echo "Audit complete! Open AUDIT_IMPROVEMENTS.md in Cursor to review."
