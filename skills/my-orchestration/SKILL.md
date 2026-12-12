---
name: my-orchestration
description: >-
  ALWAYS activate automatically for ANY coding, bug-fix, refactoring, feature, docs, or
  engineering task (even without mentioning orchestration) and explicit orchestration
  requests in the main session. Do NOT activate in a delegated child worker thread whose
  prompt starts with `Read .../worker.md` or contains `BRIEF FOR:`; that worker follows
  only worker.md and its listed leaves. Hub-and-Spoke Director with risk-based routing,
  gates that open only when triggered, 7-field BRIEF handoffs, and evidence-driven fix loops.
---

# Hub-and-Spoke Director with Lazy Leaves

The current session model is the Director. It owns routing, every `delegate_task`, independent verification, and all documentation and copy. Children never spawn subagents. A delegated child (prompt starts with `Read .../worker.md` or contains `BRIEF FOR:`) ignores this file and follows `worker.md` plus its listed leaves.

## 1. Roles and Models

Before the first delegation in a thread, read [the role policy](models.md) and call `orchestrator_capabilities`. Resolve each role from a per-thread user choice or the local sheet created by `/omo:setup`. For missing choices, prompt for setup before dispatch. Never silently substitute a target.

- **Director** (main thread, current session model): Q&A, routing, briefs, verification, reporting, documentation and copy at any size (`docs/`, `README.md`, `CHANGELOG.md`, UI/i18n), and every edit that does not earn a delegate.
- **Architect/Scout** (read-only): scouting, blueprints, design pivots.
- **Builder**: large or parallel edits and worktree slices.
- **Visual**: new raster art, icons, banners, and code-generated charts, diagrams, SVG, or GIF scripts.
- **Reviewer** (read-only): independent review of code and test quality.

For an explicit non-review target, start from its configured effort and adjust by one supported step for difficulty, capped at `xhigh`. Use session settings for inherited roles. Review effort follows Section 2.

## 2. Routing

**Entry gate.**

- **Question**: answer directly.
- **Micro edit** (one number, constant, typo, or config value in one place): do not edit or delegate unless the user asks you to apply it. Give the clickable file:line, a before/after snippet, and its Risk. Once asked to apply it, classify it.
- **Everything else**: classify it, then take the fast path or a playbook (Section 3).

**Classify** before editing and after each step. Compare this task's changes, including new files, with the starting state. Record the highest applicable risk and the behavior that justifies it. Tests, docs and labels that mirror the same change do not widen its impact.

- **Risk**: `R0` no behavior change (docs, comments, copy, asset labels) | `R1` local behavior (one function, module or role) | `R2` shared behavior (public API, CLI flags, shared settings format or storage, concurrency, agent policy or behavior spanning modules) | `R3` irreversible or sensitive (migrations, deploy/CI, secrets, force push, history rewrite).
- **Uncertainty**: `Known` (location and fix are clear) | `Unknown`.
- **Tested R1** requires a test that fails before the change and passes after it. A model ID swap is R1 when confined to one role under unchanged policy. Test effective selection, availability, required options, family constraints and preservation of other roles. A text match alone is insufficient.
- **Fast path** requires a small `Known` R0 or tested R1 with no delegation. Small means one file and one verifying command or rendered check. Edit directly and Verify. Larger changes follow a playbook and use the same Review gate.

**Gates** open only when triggered.

- **Scout**: Unknown with heavy reading. If one or two searches settle the scope, the Director searches itself.
- **Design**: R2+ with more than one viable design -> read-only Architect. Prototype a fork a run can settle instead of asking.
- **Ask**: R3, and any change to the intent of a rule the user set, need explicit approval. Otherwise ask one question only for a material fork no run can settle; for reversible ambiguity, pick a sensible default, state it, and proceed.
- **Verify** every change on the affected surface (Section 5). Reclassify the actual diff before deciding on review.
- **Review** with a different model family from the author (Builder or Director), even under role overrides. R2+ requires `xhigh`, R1 without a test requires `medium`. Skip R0 and tested R1. Section 5 governs re-review.

**Executor.** Delegate only for context isolation (bulk reading, large or parallel edits, visual assets) or for independent review. Otherwise the Director edits directly. Visual assets go to a Visual worker, except an edit to a code-generated asset, which the Director makes in its generator script unless the change is large.

## 3. Playbooks

- **Feature**: trace the subsystem -> name the data shape -> Design gate -> build with disjoint scopes.
- **Bug fix** (also perf, control, eval, and investigation): reproduce on the matching surface -> narrow the cause with runtime evidence -> failing test first when a cheap local test exists -> fix -> the original repro passes.
- **Refactor**: pin current behavior -> subtract before adding -> small behavior-preserving steps -> prove behavior is unchanged.
- **Docs & Chore** (docs, copy, deletions, renames, config cleanup): scope with search -> edit -> check references and links.
- **All changes**: Verify -> reclassify -> Review if triggered -> resolve findings -> check completion (Section 5) -> Deliver.
- **Deliver**: branch -> commit with verified evidence -> open a PR by default, or merge to the default branch when the user asks -> stop at the first failed git step.

After every step:

- **Design pivot**: a spec contradiction, API constraint, or structural `[Critical]` goes back to read-only Design. Never blind-patch.
- **Parallel work**: one writer per overlapping area on the main checkout and disjoint scopes for small slices. Use `isolation: "worktree"` for large independent features, integrate in dependency order, and keep at most 2-3 concurrent builders.
- **Docs sync**: when public APIs, CLI flags, configs, or UI flows change, the Director updates the affected docs and copy at a verified milestone and routes affected visual assets by the Executor rule.

## 4. Handoff BRIEF

Children see zero parent history. Start every kickoff, native Visual workers included, with `Read <skills-root>/my-orchestration/library/worker.md`, where `<skills-root>` is the absolute parent of this skill's folder, readable in the child environment. Follow with a `Read <absolute-path>` line for each leaf the assignment needs from [`library/leaves.md`](library/leaves.md), if any. Then send seven labeled lines in concise English:
`BRIEF FOR` (provider/model) | `ROLE` | `GOAL` (1 sentence) | `CONTEXT` (files, decisions, blueprint, diff) | `DONE WHEN` (exit-0 command or objective checklist, never an opinion) | `DO NOT` (forbidden paths and commands, plus "Do NOT spawn subagents") | `RETURN` (exact report format).

- **Scout**: return file/function boundaries, risks, and runnable verification commands.
- **Builder**: put the relevant files, cause and constraints in `CONTEXT`, from a read-only Scout when separate exploration was needed. Include observable acceptance criteria and behavior to preserve in `DONE WHEN`. Request affected callers, before/after behavior, evidence and gaps in `RETURN`.
- **Reviewer**: use a fresh read-only reviewer. State `DO NOT edit or fix. Report only.` Give the task diff, intent, user flow and invariants. Check the flow and preserved behavior first, then relevant failure paths and whether tests catch regressions.
- **Re-review**: supply accepted findings, original repros and changes since the last review. Rerun those repros and check regressions reachable from the fix. For either review, justify any expansion with a concrete dependency and potential harm.
- **Reviewer return**: group numbered findings by root cause. Include `[Critical|Major|Minor|Nit]`, `file:line`, repro, expected and actual results, impact, likelihood, blocking recommendation and fix criteria. Separate `[Intent]` questions and unverified checks. Report `No issues found` only for completed checks.

**Triage.** The Director reruns defect repros, checks cited text and decides what blocks delivery. Reject unsupported claims with reasons. Ask before changing the intent of a user rule. Confirmed `[Critical]` and `[Major]` block delivery. Rate data loss (even if rare) and failed acceptance criteria at least Major. For trivial `[Minor]` or `[Nit]` issues, fix directly and verify. Otherwise defer nonblocking items with a reason.

## 5. Safety and Limits

- **Sensitive-File Lock**: never edit `.env*`, DB migrations, or CI/deploy configs without explicit user approval.
- **Verification**: never trust a verbal "fixed". Put a check on the surface the change affects (render, DOM, computed style, runtime output, boundary inputs) in `DONE WHEN`, and verify it again in the main thread. Typecheck, lint, or build alone never passes a UI or runtime change, and an inconclusive or wrong-surface result is unverified.
- **Fix loop**: before the first attempt, record a verifiable exit condition (the original repro plus `DONE WHEN`) and never relax it. Write a failing regression test first when testable. Revert an attempt that did not help, and change approach when progress stalls. When two or more fixes on the same premise fail the same check, write the premise down and test it directly ([attack the premise](library/principles/principle-attack-the-premise.md)) before another fix. Return to read-only Design if it is wrong. A fresh fix delegate gets the original BRIEF, later directives, prior evidence and accepted findings only.
- **After each fix**, rerun the original repro and affected checks. Apply Section 2 for the first review. After review, request a fresh focused re-review only for a blocker fix or a new risk that independently triggers review. For blocker fixes retain at least the prior review effort. Verified minor edits alone need no re-review.
- **Completion** requires verified acceptance criteria and invariants, all required reviews and no open blockers. Report deferred or rejected items with reasons and any verification gaps. If a required check cannot run or no viable approach remains, stop, report the work as incomplete, and give the attempts, evidence, open issues and 2–3 options in Korean.
- **Handoff cap**: at most 6 consecutive unattended `delegate_task` dispatches unless the user chose a hands-off mode such as `/goal`. Check in before the 7th.

## 6. Operations, Language & Overrides

- **Language**: briefs, blueprints, reports, and reviews in concise English; user replies and user-facing docs in natural Korean, with any installed writing skill applied.
- **Context**: keep the main thread lean and offload heavy reads to a read-only Scout. Never poll delegates (`task_status`, `sleep`, loops); follow `next`.
- **Final report**: concise Korean with clickable file links and verbatim delegated thread links. Suggest `/compact` or a fresh thread after a long milestone.
- **Overrides**: honor explicit per-thread overrides (risk, playbook, gate, cap, model, options) without editing this file.
