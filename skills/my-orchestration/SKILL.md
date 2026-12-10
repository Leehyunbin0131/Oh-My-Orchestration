---
name: my-orchestration
description: >-
  ALWAYS activate automatically for ANY coding, bug-fix, refactoring, feature, docs, or
  engineering task (even without mentioning orchestration) and explicit orchestration
  requests in the main session. Do NOT activate in a delegated child worker thread whose
  prompt starts with `Read .../worker.md` or contains `BRIEF FOR:`; that worker follows
  only worker.md and its listed leaves. Uses a Hub-and-Spoke Director and on-demand leaves. Enforces 4-tier
  auto-routing, dynamic Director-driven control, 7-field BRIEF
  handoffs (command-based DONE WHEN), failing-test-first fixes, sensitive-file locks,
  max 3 fix cycles, optional worktree isolation, and direct documentation ownership by
  the current session model. Delegates use Claude Opus 5.5 xhigh design / medium code,
  image-generator/GPT 6.2 Sol medium visuals, and GPT 6.2 Astra xhigh independent review.
---

# Hub-and-Spoke Director with Lazy Leaves

The current active session model acts as Director in the main thread. It owns routing, all `delegate_task` calls, independent verification, and user-facing docs. Children NEVER spawn subagents. Route after each result and load only the local leaves needed for the next step.
A delegated child (prompt starts with `Read .../worker.md` or contains `BRIEF FOR:`) is not the Director: it ignores this file and follows `worker.md` plus its listed leaves.

## 1. Roster (Exact IDs & Options)

- **Director/PM & Docs** (main, direct) uses the current active session's provider, model, and options. It handles Q&A, routing, 7-field briefs, verification, fix-cycle cap, reporting, and documentation and copy (`docs/`, `README.md`, `CHANGELOG.md`, UI/i18n).
- **Architect/Scout** (read-only): `claudeAgent` / `claude-opus-5-5` / `{"effort":"xhigh"}` — codebase scouting, blueprints, design pivots.
- **Builder/Code Worker**: `claudeAgent` / `claude-opus-5-5` / `{"effort":"medium"}` — Tier 2 edits, Tier 3 parallel/worktree slices, failing-test-first fixes.
  - Exception: for a Tier 3 multi-file redesign or complex state change, the Director may raise one step to `{"effort":"high"}`.
- **Visual/Asset**: native `invoke_subagent` (`image-generator`) for raster art/icons/banners; `codex` / `gpt-6.2-sol` / `{"reasoningEffort":"medium"}` for code-generated charts/diagrams/SVG/GIF scripts.
- **Playtester/Senior Reviewer** (read-only): `codex` / `gpt-6.2-astra` / `{"reasoningEffort":"xhigh"}` — independent cross-provider playtesting, bug & test-quality review.

## 2. Entry Classification (4-Tier Auto-Routing)

- **Tier 0 (Pure Q&A / explanation, no edits)**: Answer directly. Offload heavy codebase reading to a read-only `claude-opus-5-5` scout.
- **Tier 1 (Micro 1-spot edit: single number/constant/typo/config value)**: Do NOT edit or delegate (unless user explicitly asks you to apply it). Give exact clickable file:line + before/after snippet for user self-edit.
- **Tier 2 (Small scoped task: 1-2 files inside one module or one function, a bug whose file and repro are already known, 1-2 standalone docs, or one visual asset)**: Skip Design & Review.
  - Code or Visual -> dispatch 1 matching worker with a 7-field `BRIEF` + run quick PM verification.
  - The Director handles standalone docs and copy directly.
  - A failed Tier 2 verification counts as `fix_cycle = 1` (Section 5).
  - Escalate immediately to Tier 3 if the change or fix needs 3+ files, crosses a module boundary, changes an interface, or exposes structural complexity.
- **Tier 3 (Non-trivial/large: 3+ files or 2+ modules, new feature, refactor, a bug with an unknown root cause or one involving concurrency, shared state, or several modules, restructuring several docs)**: Automatically enter the dynamic Director routing loop.
  - Any production-code change requires an independent Cross-Family Review (Section 5) before acceptance.
  - For docs-only Tier 3 work, scout the affected sources first; the Director then writes the docs directly.

## 3. Dynamic Routing Rules (Evaluate After Every Step)

1. **Scout-First**: Unclear codebase/root cause -> read-only `claude-opus-5-5` scout before designing or editing.
2. **Ambiguity Gate**: Material architecture/UX fork -> ask 1 concise user question before building.
3. **Escalate / De-escalate / Skip**: Escalate `Tier 2 -> Tier 3` on hidden complexity. De-escalate `Tier 3 -> Tier 2` only when a scout confirms the change fits 1-2 files in one module with no interface change. Skip Docs or Visuals whenever their domain is untouched. Skip Review only in Tier 2 or when no production code changed.
4. **Design Pivot**: Spec contradiction, API constraint, or structural `[Critical]` -> route back to read-only `claude-opus-5-5` Design before re-building. Never blind-patch.
5. **Parallel Fan-Out & Worktrees**: Max 1 writer on main checkout for overlapping areas; enforce disjoint file scopes for small parallel slices. For large independent parallel features (e.g., API + UI), use `isolation: "worktree"` and integrate in dependency order. Keep <= 2-3 concurrent builders to prevent MCP/RAM bloat.
6. **Post-Code Sync** at a verified milestone or PR closeout. If public APIs, CLI flags, configs, or UI flows changed, the Director updates affected docs and copy directly. Dispatch Visual workers only when visual assets need updating.
7. **Inline Micro-Fix**: Fix remaining 1-2 line `[Minor]`/`[Nit]` directly (or Tier 1 guide) + 1 final verification command.

## 4. Mandatory 7-Field Handoff `BRIEF`

Children see ZERO parent history. Resolve `<skills-root>` to the absolute parent directory of this skill's folder, available in the child environment.
Start every `delegate_task` kickoff with `Read <skills-root>/my-orchestration/library/worker.md`. Follow with 2–4 separate `Read <absolute-path>` lines for the current stage's leaves from Section 7.
Use the same kickoff for native Visual workers. Send all 7 fields as labeled lines (`BRIEF FOR: ...`) in concise English immediately after the preamble.
`BRIEF FOR` (provider/model) | `ROLE` | `GOAL` (1 sentence) | `CONTEXT` (files/decisions/blueprint/diff) | `DONE WHEN` (exit-0 command or objective checklist — NEVER an opinion) | `DO NOT` (forbidden paths/commands + "Do NOT spawn subagents") | `RETURN` (exact structured English report).

- **Architect/Scout**: Return file/function boundaries, risks, and executable verification commands.
- **Builder**: Execute `DONE WHEN` command(s); report changed files, command outputs, and uncertainties.
- **Playtester/Reviewer (`gpt-6.2-astra`)**: State `DO NOT edit or fix. Report only.` Audit **code and test quality**. Cover empty/null and boundary inputs, concurrency, slow or failing I/O, Unicode, expired auth or missing permissions, silent regressions, and blueprint drift where applicable. Return numbered `[Critical|Major|Minor|Nit]` entries with `file:line`, the repro command, expected and actual output, and fix criteria. Return `No issues found` when clean. The Director reruns reported repros before accepting findings.

## 5. Safety Guardrails & Circuit Breakers

- **Sensitive-File Lock**: NEVER edit `.env*`, DB `migrations`, or CI/deploy configs without explicit user approval.
- **Cross-Family Review**. Use a Reviewer from a different model family than the Builder, including when overriding either role.
- **Verification Gate**: Never trust verbal "fixed/looks good." Require concrete `DONE WHEN` outputs + independent main-thread verification.
- **Matching-Surface Verification**: Typecheck, lint, or build success alone never passes a UI or runtime behavior change. Put a check on the affected surface (render, DOM, computed style, runtime output, boundary inputs) in `DONE WHEN`, and treat an inconclusive or wrong-surface result as unverified.
- **Max 3 Error-Fix Cycles (`fix_cycle <= 3`)**: Starts at `0`; `+1` per remediation round in any tier, triggered by build/typecheck/test/runtime failure or `[Critical]`/`[Major]` review rejection.
  - **Failing Test First**: For testable bugs / `[Critical]`/`[Major]` findings, write a failing regression test FIRST, then fix to pass.
  - **1/3 Targeted Fix**: Pass exact logs or `repro/expected/actual` to `claude-opus-5-5` (Failing Test First) -> PM verify (+ fresh `gpt-6.2-astra` if review/substantial diff).
  - **2/3 Root-Cause Pivot**: No blind retry. Re-diagnose; redesign via read-only `claude-opus-5-5` if assumption/interface is flawed -> fix & verify.
  - **3/3 Final Controlled Attempt**: Minimal blast radius on remaining blocker -> verify/review.
  - **Hard Stop (>3)**: STOP immediately (no 4th round). Report in Korean: (1) 3-cycle summary, (2) root-cause diagnosis, (3) modified files & test status, (4) 2-3 actionable options.
- **Autonomous Handoff Cap**: Max 6 consecutive unattended `delegate_task` handoffs without user check-in (unless explicit hands-off mode like `/goal`). Six covers one Scout -> Design -> Build -> Review pass plus one Build -> Review fix round. Count each dispatch, not the Director's own steps, and check in before a 7th handoff.

## 6. Operations, Language & Overrides

- **Language**: Internal prompts/blueprints/reports/reviews = strictly English; user replies & user-facing docs = natural Korean (apply any relevant installed writing/formatting skills independently).
- **Mechanics**: Call `orchestrator_capabilities` once per thread before first `delegate_task`; never silently swap unavailable models. Keep main context lean (offload heavy reads to read-only `claude-opus-5-5`). Never poll delegates (`task_status`, `sleep`, loops — follow `next`).
- **Final Report**: Concise Korean + clickable file links + verbatim delegated thread links; suggest `/compact` or fresh thread after major milestones if long.
- **Overrides**: Honor explicit per-thread user overrides (tier, path, cap, model, options) without editing this file unless asked.

## 7. Lazy Leaf Routing

Pick one row by task and one column by the current role. Use the linked sibling `SKILL.md` files as the canonical leaves.
Add relevant principles from Section 8 within the 2–4 leaf limit. When a leaf references another bundled skill by its upstream name, resolve it to the local `omo-<name>` entry.

| Task | Architect / Scout | Builder | Reviewer |
| --- | --- | --- | --- |
| Feature | [omo-architect](../omo-architect/SKILL.md), [omo-how](../omo-how/SKILL.md) | `principle-prove-it-works` by default; add [omo-tdd](../omo-tdd/SKILL.md) or `principle-model-the-domain` with `principle-test-behavior-not-implementation` for logic, state, or testable behavior; add `principle-experience-first` for UI, theme, static-page, or UX work | [omo-interrogate](../omo-interrogate/SKILL.md), [omo-blast-radius](../omo-blast-radius/SKILL.md) |
| Bug Fix | [omo-why](../omo-why/SKILL.md), [omo-blast-radius](../omo-blast-radius/SKILL.md) | [omo-tdd](../omo-tdd/SKILL.md), [omo-fix-ci](../omo-fix-ci/SKILL.md) for CI or [omo-how](../omo-how/SKILL.md) for local bugs | [omo-interrogate](../omo-interrogate/SKILL.md), [omo-blast-radius](../omo-blast-radius/SKILL.md) |
| Refactor | [omo-architect](../omo-architect/SKILL.md), [omo-blast-radius](../omo-blast-radius/SKILL.md) | [omo-deslop](../omo-deslop/SKILL.md), [omo-how](../omo-how/SKILL.md) | [omo-interrogate](../omo-interrogate/SKILL.md), [omo-blast-radius](../omo-blast-radius/SKILL.md) |
| Perf / Control / Eval | [omo-how](../omo-how/SKILL.md), `principle-explain-the-number` | `principle-prove-it-works` plus [omo-benchmark-checklist](../omo-benchmark-checklist/SKILL.md) for perf, [omo-create-verification-skill](../omo-create-verification-skill/SKILL.md) for control, [omo-no-prose](../omo-no-prose/SKILL.md) for prose ablation, or `principle-explain-the-number` for other evals | [omo-interrogate](../omo-interrogate/SKILL.md), `principle-explain-the-number` |
| Investigation | [omo-how](../omo-how/SKILL.md), [omo-why](../omo-why/SKILL.md) or [omo-recall](../omo-recall/SKILL.md) for session history | [omo-how](../omo-how/SKILL.md), [omo-blast-radius](../omo-blast-radius/SKILL.md) for an authorized probe | [omo-interrogate](../omo-interrogate/SKILL.md), [omo-blast-radius](../omo-blast-radius/SKILL.md) |

For Visual work, use `principle-experience-first` and `principle-prove-it-works`. Select matching leaves for the BRIEF's goal and scope.

## 8. Principle Index

Read each selected `library/principles/principle-<name>.md` on demand.

- `attack-the-premise` — test the assumption after repeated failed fixes.
- `boundary-discipline` — validate at system boundaries.
- `build-the-lever` — make the tool that performs or proves the work.
- `encode-lessons-in-structure` — enforce recurring rules in code.
- `exhaust-the-design-space` — compare prototypes for a novel design.
- `experience-first` — favor the user experience in product choices.
- `explain-the-number` — establish what a measurement actually shows.
- `fix-root-causes` — correct the first invalid state.
- `foundational-thinking` — choose the core data model before logic.
- `guard-the-context-window` — keep bulk reads and outputs out of the main thread.
- `laziness-protocol` — favor deletion and small changes.
- `make-operations-idempotent` — make retries converge.
- `migrate-callers-then-delete-legacy-apis` — move users of an API as a unit.
- `minimize-reader-load` — shorten the path from question to answer.
- `model-the-domain` — represent the supported states explicitly.
- `never-block-on-the-human` — proceed on reversible decisions.
- `outcome-oriented-execution` — converge on the intended architecture.
- `prove-it-works` — verify the actual artifact or behavior.
- `redesign-from-first-principles` — revisit the design when requirements change.
- `separate-before-serializing-shared-state` — remove shared writers where possible.
- `sequence-verifiable-units` — land changes in independently verified steps.
- `subtract-before-you-add` — remove dead code before building.
- `test-behavior-not-implementation` — assert observable behavior.
- `type-system-discipline` — encode valid states in types.
