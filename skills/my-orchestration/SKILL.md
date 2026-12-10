---
name: my-orchestration
description: >-
  ALWAYS activate automatically for ANY coding, bug-fix, refactoring, feature, docs, or
  engineering task (even without mentioning orchestration) and explicit orchestration
  requests in the main session. Do NOT activate in a delegated child worker thread whose
  prompt starts with `Read .../worker.md` or contains `BRIEF FOR:`; that worker follows
  only worker.md and its listed leaves. Uses a Hub-and-Spoke Director and on-demand leaves.
  Routes by an entry gate and Risk x Uncertainty, opening Scout, Design, Ask, and Review
  gates only when triggered, with short playbooks, 7-field BRIEF handoffs (command-based
  DONE WHEN), failing-test-first fixes, sensitive-file locks, max 3 fix cycles, optional
  worktree isolation, and direct documentation ownership by the current session model.
  Delegate models live in models.md.
---

# Hub-and-Spoke Director with Lazy Leaves

The current active session model acts as Director in the main thread. It owns routing, all `delegate_task` calls, independent verification, and user-facing docs. Children NEVER spawn subagents. Route after each result and load only the local leaves needed for the next step.
A delegated child (prompt starts with `Read .../worker.md` or contains `BRIEF FOR:`) is not the Director: it ignores this file and follows `worker.md` plus its listed leaves.

## 1. Roles and Models

Exact provider, model, and options for each delegate role live in the sibling [`models.md`](models.md). Read it before the first `delegate_task`. A per-thread user override wins. Never silently swap an unavailable model: report it and ask.

- **Director/PM & Docs** (main, direct) uses the current active session's provider, model, and options. It handles Q&A, routing, 7-field briefs, verification, fix-cycle cap, reporting, documentation and copy (`docs/`, `README.md`, `CHANGELOG.md`, UI/i18n), and every edit that does not earn a delegate (Section 2).
- **Architect/Scout** (read-only): codebase scouting, blueprints, design pivots.
- **Builder/Code Worker**: large or parallel edits, worktree slices, failing-test-first fixes.
- **Visual/Asset**: new raster art, icons, banners, and code-generated charts, diagrams, SVG, or GIF scripts.
- **Playtester/Senior Reviewer** (read-only): independent cross-family review of code and test quality.

Match effort to the job. Start from the role's level in `models.md`, raise one step for the hardest or subtlest work, lower one step for routine work, and never go above `xhigh`. Review effort follows Risk (Section 2).

## 2. Routing: Entry Gate, Risk x Uncertainty, Gates

**Entry gate.**

- **Question** (no edits): answer directly. Offload heavy reading to a read-only Scout.
- **Micro edit** (one number, constant, typo, or config value that would classify as `R0` or `R1`): do NOT edit or delegate. Give the exact clickable file:line and a before/after snippet. A one-value change to a shared schema or a sensitive file is `R2`/`R3`, not a micro edit. When the user asks you to apply a micro edit, classify it like everything else.
- **Everything else**: classify it on the two axes below. The **fast path** applies only to a small `Known` `R0` change, or a small `Known` `R1` change with a test, that the Executor rule keeps with the Director (no Scout, Builder, or Visual worker): the Director edits directly and runs Verify. Every other task runs the matching playbook (Section 3) and opens the gates it triggers.

**Classify** on two axes, and re-classify after every step.

- **Risk**: `R0` no behavior change (docs, comments, copy, asset labels) | `R1` local behavior (one function or one module) | `R2` shared behavior (public API, CLI flags, config schema, concurrency, agent rule files, 2+ modules) | `R3` irreversible or sensitive (migrations, deploy/CI, secrets, force push, history rewrite).
- **Uncertainty**: `Known` (location and fix are clear) | `Unknown` (cause or scope is unclear).
- **With a test** means a test that fails without the change and passes with it, existing or added in this task.

**Gates** open only when triggered.

- **Scout**: Unknown with heavy reading. If one or two searches settle the scope, the Director scouts directly.
- **Design**: R2+ with more than one viable design -> read-only Architect. Settle any fork a run can decide by prototyping it, not by asking.
- **Ask**: R3 always needs explicit user approval. Ask 1 concise question only for a material fork no run can settle. For unclear but reversible intent, adopt a sensible default, state it, and proceed.
- **Review**: R2+ at `xhigh`, or R1 without a test at `medium`, always from a model family different from the change's author. Skip it for R0 and for R1 with a test.
- **Verify**: always. Require `DONE WHEN` evidence on the matching surface (Section 5).

**Executor.** Delegate only for context isolation (bulk reading, large or parallel edits, visual asset work) or for independence (review). Otherwise the Director edits directly, because a 7-field BRIEF costs more than a small edit. A new visual asset, or an edit to a raster asset with no generator script, goes to a Visual worker. An edit to a code-generated asset changes its generator script, so the Director makes it directly unless the change is large. When delegating a fix round or retry, give it to a fresh delegate with the original BRIEF, later directives, and the prior report.

## 3. Playbooks and Re-Routing

Run the playbook that matches the task, opening the Section 2 gates as they trigger.

- **Feature**: trace the subsystem -> name the data shape -> Design gate -> Build with disjoint scopes -> Verify -> Review gate -> Deliver.
- **Bug fix**: reproduce on the matching surface first -> narrow the cause with runtime evidence -> failing test first when a cheap local test exists -> fix -> verify the original repro now passes -> Review gate -> Deliver.
- **Refactor**: pin current behavior (characterization test or snapshot) -> subtract before adding -> move in small behavior-preserving steps -> prove behavior is unchanged -> Review gate -> Deliver.
- **Docs & Chore** (docs, copy, deletions, file/doc/config renames, config cleanup): scope with search -> edit per the Executor rule -> verify that no stale references or broken links remain -> Review gate for R2+ cases such as agent rule files, public CLI flags, or CI config -> Deliver. Renaming a public API or a symbol used across modules is a Refactor.
- **Deliver**: branch -> commit with verified evidence -> open a PR by default, or merge to the default branch when the user asks -> stop at the first failed git step. Force push and history rewrite are R3.

Perf, control, eval, and investigation work follow the Bug fix shape: evidence first, then change.

Re-routing rules, evaluated after every step:

1. **Re-classify**: on hidden complexity, raise Risk or flip to Unknown and open the matching gates. When a scout shrinks the scope, drop the gates it no longer triggers.
2. **Design Pivot**: Spec contradiction, API constraint, or structural `[Critical]` -> route back to read-only Design before re-building. Never blind-patch.
3. **Parallel Fan-Out & Worktrees**: Max 1 writer on main checkout for overlapping areas; enforce disjoint file scopes for small parallel slices. For large independent parallel features (e.g., API + UI), use `isolation: "worktree"` and integrate in dependency order. Keep <= 2-3 concurrent builders to prevent MCP/RAM bloat.
4. **Post-Code Sync** at a verified milestone or PR closeout. If public APIs, CLI flags, configs, or UI flows changed, the Director updates affected docs and copy directly. Route visual asset updates by the Executor rule.
5. **Inline Micro-Fix**: Fix remaining 1-2 line `[Minor]`/`[Nit]` directly (or give the micro-edit snippet) + 1 final verification command.

## 4. Mandatory 7-Field Handoff `BRIEF`

Children see ZERO parent history. Resolve `<skills-root>` to the absolute parent directory of this skill's folder, available in the child environment.
Start every `delegate_task` kickoff with `Read <skills-root>/my-orchestration/library/worker.md`. Follow with 2–4 separate `Read <absolute-path>` lines for the current stage's leaves from Section 7.
Use the same kickoff for native Visual workers. Send all 7 fields as labeled lines (`BRIEF FOR: ...`) in concise English immediately after the preamble.
`BRIEF FOR` (provider/model) | `ROLE` | `GOAL` (1 sentence) | `CONTEXT` (files/decisions/blueprint/diff) | `DONE WHEN` (exit-0 command or objective checklist — NEVER an opinion) | `DO NOT` (forbidden paths/commands + "Do NOT spawn subagents") | `RETURN` (exact structured English report).

- **Architect/Scout**: Return file/function boundaries, risks, and executable verification commands.
- **Builder**: Execute `DONE WHEN` command(s); report changed files, command outputs, and uncertainties.
- **Playtester/Reviewer**: State `DO NOT edit or fix. Report only.` Audit **code and test quality**. Cover empty/null and boundary inputs, concurrency, slow or failing I/O, Unicode, expired auth or missing permissions, silent regressions, and blueprint drift where applicable. Return numbered `[Critical|Major|Minor|Nit]` entries with `file:line`, the repro command, expected and actual output, and fix criteria. Return `No issues found` when clean. The Director reruns reported repros before accepting findings.

## 5. Safety Guardrails & Circuit Breakers

- **Sensitive-File Lock**: NEVER edit `.env*`, DB `migrations`, or CI/deploy configs without explicit user approval.
- **Cross-Family Review**. Use a Reviewer from a different model family than the change's author: the Builder, or the Director when it edited directly. This holds when overriding any role.
- **Verification Gate**: Never trust verbal "fixed/looks good." Require concrete `DONE WHEN` outputs + independent main-thread verification.
- **Matching-Surface Verification**: Typecheck, lint, or build success alone never passes a UI or runtime behavior change. Put a check on the affected surface (render, DOM, computed style, runtime output, boundary inputs) in `DONE WHEN`, and treat an inconclusive or wrong-surface result as unverified.
- **Max 3 Error-Fix Cycles (`fix_cycle <= 3`)**: Starts at `0`; `+1` per remediation round in any task, including fast-path direct edits, triggered by build/typecheck/test/runtime failure or `[Critical]`/`[Major]` review rejection.
  - **Failing Test First**: For testable bugs / `[Critical]`/`[Major]` findings, write a failing regression test FIRST, then fix to pass.
  - **1/3 Targeted Fix**: Pass exact logs or `repro/expected/actual` to a fresh Builder, or fix directly when the Executor rule allows (Failing Test First) -> PM verify (+ a fresh Reviewer when the Review gate applies).
  - **2/3 Root-Cause Pivot**: No blind retry. Re-diagnose and test the shared premise of the failed fixes; redesign via a read-only Architect if an assumption or interface is flawed -> fix & verify.
  - **3/3 Final Controlled Attempt**: Minimal blast radius on remaining blocker -> verify/review.
  - **Hard Stop (>3)**: STOP immediately (no 4th round). Report in Korean: (1) 3-cycle summary, (2) root-cause diagnosis, (3) modified files & test status, (4) 2-3 actionable options.
- **Autonomous Handoff Cap**: Max 6 consecutive unattended `delegate_task` handoffs without user check-in (unless explicit hands-off mode like `/goal`). Six covers one Scout -> Design -> Build -> Review pass plus one Build -> Review fix round. Count each dispatch, not the Director's own steps, and check in before a 7th handoff.

## 6. Operations, Language & Overrides

- **Language**: Internal prompts/blueprints/reports/reviews = strictly English; user replies & user-facing docs = natural Korean (apply any relevant installed writing/formatting skills independently).
- **Mechanics**: Read `models.md` and call `orchestrator_capabilities` once per thread before the first `delegate_task`; never silently swap unavailable models. Keep main context lean (offload heavy reads to a read-only Scout). Never poll delegates (`task_status`, `sleep`, loops — follow `next`).
- **Final Report**: Concise Korean + clickable file links + verbatim delegated thread links; suggest `/compact` or fresh thread after major milestones if long.
- **Overrides**: Honor explicit per-thread user overrides (risk, playbook, gate, cap, model, options) without editing this file unless asked.

## 7. Lazy Leaf Routing

Pick one row by playbook or task and one column by the current role. Use the linked sibling `SKILL.md` files as the canonical leaves.
Add relevant principles from Section 8 within the 2–4 leaf limit. When a leaf references another bundled skill by its upstream name, resolve it to the local `omo-<name>` entry.

| Task | Architect / Scout | Builder | Reviewer |
| --- | --- | --- | --- |
| Feature | [omo-architect](../omo-architect/SKILL.md), [omo-how](../omo-how/SKILL.md) | `principle-prove-it-works` by default; add [omo-tdd](../omo-tdd/SKILL.md) or `principle-model-the-domain` with `principle-test-behavior-not-implementation` for logic, state, or testable behavior; add `principle-experience-first` for UI, theme, static-page, or UX work | [omo-interrogate](../omo-interrogate/SKILL.md), [omo-blast-radius](../omo-blast-radius/SKILL.md) |
| Bug Fix | [omo-why](../omo-why/SKILL.md), [omo-blast-radius](../omo-blast-radius/SKILL.md) | [omo-tdd](../omo-tdd/SKILL.md), [omo-fix-ci](../omo-fix-ci/SKILL.md) for CI or [omo-how](../omo-how/SKILL.md) for local bugs | [omo-interrogate](../omo-interrogate/SKILL.md), [omo-blast-radius](../omo-blast-radius/SKILL.md) |
| Refactor | [omo-architect](../omo-architect/SKILL.md), [omo-blast-radius](../omo-blast-radius/SKILL.md) | [omo-deslop](../omo-deslop/SKILL.md), [omo-how](../omo-how/SKILL.md) | [omo-interrogate](../omo-interrogate/SKILL.md), [omo-blast-radius](../omo-blast-radius/SKILL.md) |
| Docs & Chore | [omo-blast-radius](../omo-blast-radius/SKILL.md) for references to the changed names, `principle-guard-the-context-window` | `principle-subtract-before-you-add`, `principle-prove-it-works` | [omo-blast-radius](../omo-blast-radius/SKILL.md), `principle-prove-it-works` |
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
