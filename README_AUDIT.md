# Cursor Multi-Domain Codebase Audit Kit

This portable kit drops directly into any project root to run a standardized, 12-domain codebase review without context dilution. Every audit appends structured, actionable tasks into a single `AUDIT_IMPROVEMENTS.md` file in your project root.

---

## 1. Installation (Every New Project)

Extract the contents of this ZIP directly into your project's root directory so that `.cursor/`, `run-audit.sh`, `run-audit.ps1`, and `README_AUDIT.md` sit alongside your `package.json` / `pyproject.toml` / `src/` folder:

```text
your-project/
├── .cursor/
│   ├── commands/
│   │   └── audit-next.md             # Option 2: Stateful /audit-next slash command
│   ├── rules/
│   │   └── audit-guardrails.mdc      # Option 3: Read-only safety rule
│   └── skills/
│       ├── audit-orchestrator/       # Master coordinator & deduplicator
│       ├── audit-architecture/       # [ARCH] Design, modularity, coupling
│       ├── audit-ontology/           # [ONT]  Domain modeling, types, schemas
│       ├── audit-logic/              # [LOG]  Business rules, edge cases, state
│       ├── audit-services/           # [SVC]  APIs, retries, timeouts, errors
│       ├── audit-security/           # [SEC]  Auth, secrets, injection, validation
│       ├── audit-ui-ux/              # [UI]   Accessibility, responsiveness, states
│       ├── audit-config/             # [CFG]  Env vars, Docker, build/CI
│       ├── audit-performance/        # [PERF] Queries, memory, bundle size
│       ├── audit-observability/      # [OBS]  Logging, metrics, health checks
│       ├── audit-unit-tests/         # [UNIT] Unit coverage & assertion quality
│       ├── audit-int-tests/          # [INT]  API contracts, DB & E2E flows
│       └── audit-docs/               # [DOC]  README, user manual, API docs
├── run-audit.sh                      # Option 1 (macOS / Linux / Git Bash)
├── run-audit.ps1                     # Option 1 (Windows PowerShell)
└── README_AUDIT.md                   # This guide
```

*(Optional)* Add `AUDIT_IMPROVEMENTS.md` and `run-audit.*` to your `.gitignore` if you do not want to commit audit artifacts to version control.

---

## 2. How to Run the Audit (Choose Your Workflow)

### Option 1: Fully Automated CLI Loop (Recommended for Unattended Runs)
Runs all 12 domain audits sequentially from your terminal. Each domain runs in a brand-new `agent` process with a 100% clean context window.

1. **Prerequisite:** Ensure Cursor's CLI (`agent`) is installed and logged in (`agent login` or `CURSOR_API_KEY` set).
2. **macOS / Linux / Git Bash:**
   ```bash
   chmod +x run-audit.sh
   ./run-audit.sh
   ```
3. **Windows (PowerShell):**
   ```powershell
   .un-audit.ps1
   ```
4. When finished, open `AUDIT_IMPROVEMENTS.md` to review the prioritized backlog.

---

### Option 2: Interactive `/audit-next` Slash Command (Inside Cursor IDE)
Ideal if you prefer working inside the Cursor editor window and reviewing each domain as it completes.

1. Open Cursor Agent chat (`Cmd+I` on macOS / `Ctrl+I` on Windows).
2. Type `/audit-next` and press **Enter**.
   - On the first run, it initializes `AUDIT_IMPROVEMENTS.md` and runs `audit-architecture` (`ARCH`).
3. Once that domain finishes, open a **new chat** (`Cmd+N` / `Ctrl+N`) so the context window resets completely, and type `/audit-next` again.
4. Repeat across the 12 domains. On the 13th run, `/audit-next` automatically runs **Phase 3** to cross-reference dependencies and build the **Top 10 P0/P1 Quick-Wins** table at the top of `AUDIT_IMPROVEMENTS.md`.

---

### Option 3: Automatic Read-Only Safety Guardrails (Always Active)
Included automatically via `.cursor/rules/audit-guardrails.mdc`. Whenever Cursor interacts with `AUDIT_IMPROVEMENTS.md` or executes an `audit-*` skill, this rule enforces:
- **Zero source-code edits** during audit passes (strictly read-only inspection).
- **Append-only discipline** so existing task IDs (`ARCH-01`, `SEC-01`, etc.) are never overwritten or renumbered.

---

## 3. Executing the Improvements

Once `AUDIT_IMPROVEMENTS.md` is complete, switch from **Audit Mode** to **Build Mode**:

1. Open a fresh Agent chat (`Cmd+I` / `Ctrl+I`).
2. Prompt Cursor to implement fixes in small, verifiable batches by priority:
   > *"Read `AUDIT_IMPROVEMENTS.md`. Implement the `P0` items one by one. For each item, verify all Acceptance Criteria, run the test suite, and check off `[x]` the completed task in `AUDIT_IMPROVEMENTS.md`."*
3. Start a fresh chat after every 3–5 completed tasks to keep implementation quality high.
