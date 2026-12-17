---
name: hstack:mode
description: >-
  Direct an engineering task with risk-based routing, worker handoffs, independent
  verification, and review. Activate only on direct user invocation.
disable-model-invocation: true
---

# Hub-and-Spoke Director with Lazy Leaves

Apply this workflow only to the task the user starts by directly invoking this skill. The invocation covers that task and its follow-ups. A new task requires a new invocation.

The current session model is the Director. It owns routing, every `delegate_task`, independent verification, documentation and copy, and visual assets. Children never spawn subagents. A delegated child (prompt starts with `Read .../worker.md` or contains `BRIEF FOR:`) ignores this file and follows `worker.md` plus its listed leaves.

## 1. Roles and Models

Before the first delegation in a thread, read [the role policy](models.md) and call `orchestrator_capabilities`. Resolve each role from a per-thread user choice or the local sheet created by `/hstack:setup`. For missing choices, prompt for setup before dispatch. Never silently substitute a target.

- **Director** (main thread, current session model): Q&A, routing, briefs, verification, reporting, documentation and copy at any size (`docs/`, `README.md`, `CHANGELOG.md`, UI/i18n), visual assets (raster art, icons, banners via the host native image tool; code-generated charts, diagrams, SVG, or GIF scripts), and every edit that does not earn a delegate.
- **Architect/Scout** (read-only): scouting, blueprints, design pivots.
- **Builder**: large or parallel edits and worktree slices.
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
- **Fast path** requires a small `Known` R0 or tested R1 with no delegation. Small means up to two files (e.g., source plus its test) and one batched verifying command or rendered check. Edit directly in minimal batched turns (batch file reads into one call, batch edits, batch test and typecheck into one command) and Verify; skip reading `models.md`, `library/leaves.md`, `read-sheet.sh`, and `orchestrator_capabilities`. Larger changes follow a playbook and use the same Review gate.

**Gates** open only when triggered.

- **Scout**: Unknown with heavy reading (`>10` files across packages). If one or two searches settle the scope, the assigned executor searches itself.
- **Design**: Open a separate read-only Architect ONLY for `R3` irreversible architecture, `>=2` failed design attempts or a `[Critical]` structural pivot, or explicit user request. For cohesive `R2` features and refactors, the assigned executor (Builder or Director) designs inline before editing instead of spawning a cold-start Architect session. Prototype a fork a run can settle instead of asking.
- **Ask**: R3, and any change to the intent of a rule the user set, need explicit approval. Otherwise ask one question only for a material fork no run can settle; for reversible ambiguity, pick a sensible default, state it, and proceed.
- **Verify** every change on the affected surface (Section 5). Reclassify the actual diff before deciding on review.
- **Deterministic Preflight & Packing (0 LLM tokens)**: prefer the bundled CLI scripts under `scripts/` over manual shell discovery and manual diff/caller assembly:
  - Start non-trivial or potentially sensitive tasks with one [`scripts/hstack-preflight.mjs`](scripts/hstack-preflight.mjs) call (`node "<skills-root>/hstack-mode/scripts/hstack-preflight.mjs" --cwd "<dir>" --files "<targets>" [--save-state <tmp-state.json>]`, batched with initial reads) to load the local model sheet, classify `R0`–`R3` and R3 sensitive files (`exit 2` with `approval_required=true` blocks before any write), auto-detect project checks, and scan cross-harness `verify-*` skills (`.claude/skills/`, `.agents/skills/`, `.codex/skills/`, `.kiro/skills/`). On obvious non-sensitive `R0`/tested-`R1` fast paths, preflight may be omitted or batched into Turn 1. When `hstack-preflight.mjs` and per-thread role overrides already resolve your targets, skip reading `models.md`, `read-sheet.sh`, `library/worker.md`, and listing `<skills-root>` directories.
  - Right before dispatching initial review (or `--mode rereview` with `--since <ref>` / `--state <checkpoint.json>`), run [`scripts/hstack-pack.mjs`](scripts/hstack-pack.mjs) once (`node "<skills-root>/hstack-mode/scripts/hstack-pack.mjs" --cwd "<dir>" [--state <tmp-state.json>] [--save-checkpoint <tmp-cp.json>] --out <tmp-packet.md> [--allow "<paths>"] [--check "<scoped cmd>" | --skip-checks] [--evidence "<path>"]`). Always pass `--check` with the exact scoped verification command (or `--skip-checks` if already verified in the same turn) so it never triggers an unintended full workspace suite. It halts with `exit 2` on unapproved R3 edits or out-of-scope changes before spending reviewer tokens, executes batched checks, surfaces static smoke warnings, writes the full `hstack Review Packet` to `--out <tmp-packet.md>` (printing only a short summary to stdout so the Director avoids echoing the full diff through its own context), and hands off zero-copy by referencing `Read <tmp-packet.md>` in the Reviewer BRIEF. Resolve any failed checks or confirmed static smoke warnings before calling the reviewer.
- **Review** with a different model family from the author (Builder or Director), even under role overrides. Scale effort to risk: `medium` for untested `R1` and standard `R2` (including module-local refactors and concurrency), `high` for security/auth/data-loss `R2`, and `xhigh` for `R3` or explicit override. Skip initial review for R0 and tested R1. Inline the compact unified diff (or changed `file:start-end` hunks), invariants, and exact test output in `CONTEXT` — preferring the `hstack Review Packet` from `hstack-pack.mjs` so the cross-family reviewer skips redundant repo sweeps and focuses directly on logic, invariants, concurrency, edge cases, and missing spec paths; target `<=4` tool calls (`<=2` when a complete `hstack Review Packet` is supplied) on the diff and direct callers only (never read entire large files `>400` lines; stop immediately when grep shows no dependency; never sweep unrelated packages). Section 5 governs re-review.

**Executor (Token-Efficient Execution).** Keep total pipeline tokens at or below a single-model baseline by eliminating cold-start duplication:
- For `R0`, tested `R1` (Fast path), and cohesive `R2` work (`<=8` files in one package, including disjoint modules within the same package), the Director edits directly using minimal batched turns — never spawn separate cold-start Builder sessions for small/cohesive work.
- Delegate `Builder` ONLY for large multi-subsystem edits (`>8` files / heavy boilerplate exceeding single-context efficiency) or explicit `isolation: "worktree"` parallel work, or when a per-thread override explicitly assigns a more token-efficient execution model than the Director (in which case delegate immediately without pre-reading target source files into the Director).
- Visual assets stay with the Director: use the host's native image tool for raster art, icons, or banners, and write or edit code-generated charts, diagrams, SVG, or GIF scripts directly — escalating to `Builder` only when the change is large enough to exceed single-context efficiency. Verify every visual artifact on the actual surface (dimensions, format, render/readability, and saved path).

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
- **Docs sync**: when public APIs, CLI flags, configs, or UI flows change, the Director updates the affected docs, copy, and visual assets at a verified milestone (escalating large code-generated visual changes by the Executor rule).

## 4. Handoff BRIEF

Children see zero parent history. Start every kickoff with `Read <skills-root>/hstack-mode/library/worker.md`, where `<skills-root>` is the absolute parent of this skill's folder, readable in the child environment. Attach `Read <absolute-path>` lines for specialized leaves from [`library/leaves.md`](library/leaves.md) **only when the assignment specifically needs that specialized discipline**; omit routine leaf reads when `worker.md` and the BRIEF already specify the exact criteria so children do not waste cold-start turns re-reading general prose. Then send seven labeled lines in concise English:
`BRIEF FOR` (provider/model) | `ROLE` | `GOAL` (1 sentence) | `CONTEXT` (files, decisions, blueprint, compact diff, test output) | `DONE WHEN` (exit-0 command or objective checklist, never an opinion) | `DO NOT` (forbidden paths and commands, plus "Do NOT spawn subagents") | `RETURN` (exact report format).

- **Scout**: return file/function boundaries, risks, and runnable verification commands (`<=6` tool calls).
- **Builder**: give the task specification, target paths, and constraints in `CONTEXT` (using Scout results when available, without redundantly pre-reading the source files into the Director). In `DONE WHEN`, name observable outcomes, invariants, the 5-point edge-case self-check (Section 5), and required regression tests. Request changed files, callers, a compact unified diff (or key hunk summary), test locations, batched `test && tsc` results, and gaps in `RETURN`.
- **Reviewer**: use a fresh read-only reviewer. State `DO NOT edit or fix. Report only.` Give the compact task diff, intent, user flow, invariants, and test output in `CONTEXT`. Target `<=4` tool calls: check the diff, direct callers, flow, preserved behavior, and relevant failure paths first, and identify which shipped assertions catch each required regression. Separate product defects from missing coverage.
- **Re-review**: supply finding IDs, original repros, expected results, fix diff since review, and one batched repro+regression test command. Target `<=2` tool calls. Require a verdict per ID (`resolved`, `open` or `unverified`) with observed results for the original repro, retained tests and regressions reachable from the fix. For either review, justify any expansion with a concrete dependency and potential harm.
- **Reviewer return**: group numbered findings by root cause. Include `[Critical|Major|Minor|Nit]`, `file:line`, repro, expected and actual results, impact, likelihood, blocking recommendation and fix criteria. Separate `[Intent]` questions and unverified checks. Report `No issues found` only for completed checks.

**Triage.** The Director reruns repros and checks cited evidence. Track each finding by ID. Record the reported and final severity and cite evidence for any change or rejection. Ask before changing the intent of a user rule. Data loss (even if rare) and failed acceptance criteria, including missing required tests, are at least Major. Confirmed `[Critical]` and `[Major]` always block delivery, regardless of the reviewer's recommendation. Fix trivial `[Minor]` or `[Nit]` items directly and verify. Give reasons for deferring other nonblocking items.

## 5. Safety and Limits

- **Sensitive-File Lock**: never edit `.env*`, DB migrations, or CI/deploy configs without explicit user approval.
- **Verification**: never trust a verbal "fixed". Put a check on the surface the change affects (render, DOM, computed style, runtime output, boundary inputs) in `DONE WHEN`, and verify it again in the main thread. Typecheck, lint, or build alone never passes a UI or runtime change, and an inconclusive or wrong-surface result is unverified.
- **Project Verification & Structural Promotion (Built-in Skill Links)**:
  - When `hstack-preflight.mjs` detects neither automated project checks nor any `verify-*` skill in a repository with ongoing or repeated work, recommend generating a project-local verification skill with [`/hstack:create-verification-skill`](../hstack-create-verification-skill/SKILL.md).
  - When a project-local `verify-<app>` skill exists and runtime, UI, CLI, or API behavior changes, run its conditional live loop (`Launch -> Doctor -> Drive -> Evidence -> Cleanup`), attach the captured evidence via `hstack-pack.mjs --evidence`, and when path or behavior drift is detected suggest [`/hstack:maintain-verification-skill`](../hstack-maintain-verification-skill/SKILL.md).
  - When a reviewer repeatedly flags the same class of defect across changes, suggest promoting the guardrail into the target repository's lint, type, or test suite via [`/hstack:correct`](../hstack-correct/SKILL.md) instead of adding more prose rules.
- **Regression tests** belong in the delivered suite for testable fixes, accepted coverage gaps and required behavior across changed boundaries. Map each outcome to an assertion (e.g. save on toggle, update each editor on toggle and reload). Assert successful completion when errors can be caught silently. Manual runs and temporary probes alone cannot satisfy a required test. If automation is impractical, document why, run the closest check and flag any unmet requirement.
- **Token & Turn Efficiency**: minimize total API turns and output bloat. Batch all initial reads (task, target files using targeted `grep -n` + line-range slices on `>400`-line files — never dump whole huge files) into **one** call; batch edits together; write compact, high-signal table-driven regression tests covering every requirement and edge case without repetitive boilerplate; batch `node --test --test-reporter=dot` (or summary tail) + `tsc` + `diff -u` + `read-sheet.sh` alongside `orchestrator_capabilities` into **one** verify-and-prep turn; keep the final Korean reply concise (`<=20` lines). Never copy repositories into `/tmp` or manually revert files to prove fail-before on brand-new features. For bug fixes and blocker fixes, write the failing behavioral test directly on the current working tree first, observe the intended failure, apply the minimal fix, and run one batched pass+typecheck.
- **Pre-Review Edge-Case Self-Check** (prevents avoidable defects and saves entire fix/re-review loops): before declaring implementation complete, verify all five classes when applicable — (1) reentrant callbacks and abort listeners (`dispose`, `stop`, `cancel`, `setText`, or input triggered mid-callback), (2) untrusted/null-prototype/nonfinite/oversized inputs before regex or string coercion (`Object.create(null)`, huge payloads, `NaN`/`±Infinity`), (3) keybinding and early-return ordering (e.g., shared `Ctrl+C` copy vs cancel), (4) edit-and-return-to-identical-state staleness (use monotonic generation/revision tokens, never string equality alone), and (5) swallowed errors, timer/listener cleanup, and detached snapshots.
- **Detection** requires the retained test to fail for the intended reason before the fix (for bug fixes and blocker fixes) and pass on the final change. For a coverage-only fix, reproduce the missed defect in isolation, one path at a time, when safe. Record the failing assertion and restored pass. Report unsafe or unavailable checks as unverified.
- **Fix loop**: before the first attempt, record a verifiable exit condition (the original repro plus `DONE WHEN`) and never relax it. Write a failing regression test first when testable. Revert an attempt that did not help, and change approach when progress stalls. When two or more fixes on the same premise fail the same check, write the premise down and test it directly ([attack the premise](library/principles/principle-attack-the-premise.md)) before another fix. Return to read-only Design if it is wrong. A fresh fix delegate gets the original BRIEF, later directives, prior evidence and accepted findings only.
- **After each fix**, rerun the original repro and affected checks. For every blocker fix, including test-only fixes and newly tested R1 changes, dispatch a fresh independent cross-family reviewer scoped strictly to the finding IDs, fix diff, and one batched repro+regression test command (`low` effort in `<=2` calls for targeted verification of scoped fixes; `medium`/`high` only when the fix itself introduces new `R2+`/`R3` risk). Also re-review new risks that independently trigger review. Verified minor edits alone need no re-review.
- **Closure** requires the fresh reviewer to rerun the original repro and applicable regression tests on the current fix and report `resolved` with evidence. Missing, `open` or `unverified` results keep that ID open. Repeat for fixes to reopened or new blockers.
- **Completion** requires verified acceptance criteria and invariants, retained required tests, all required reviews and no open blockers. Report each blocker's ID, final severity, test evidence and re-review verdict with the review link. Include severity changes, deferrals and rejections with reasons and any verification gaps. If a required check cannot run or no viable approach remains, report incomplete work, attempts, evidence, open issues and 2–3 options in Korean.
- **Handoff cap**: at most 6 consecutive unattended `delegate_task` dispatches unless the user chose a hands-off mode such as `/goal`. Check in before the 7th.

## 6. Operations, Language & Overrides

- **Language**: briefs, blueprints, reports, and reviews in concise English; user replies and user-facing docs in natural Korean, with any installed writing skill applied.
- **Context**: keep the main thread lean and offload heavy reads to a read-only Scout. Never poll delegates (`task_status`, `sleep`, loops); follow `next`.
- **Final report**: concise Korean with clickable file links and verbatim delegated thread links. Suggest `/compact` or a fresh thread after a long milestone.
- **Overrides**: honor explicit per-thread overrides (risk, playbook, gate, cap, model, options) without editing this file.
