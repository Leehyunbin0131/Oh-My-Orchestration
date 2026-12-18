# hstack

**English** · [한국어](./README.ko.md)

> *"In the age of AI, a developer is not a coder, but a manager who designs agent systems."*

The hardest part of coding with AI isn't getting it to write code—it's trusting what it wrote. Leave one agent alone and it happily declares "fixed" because the build passed. Throw a full multi-agent setup at every task and you burn through tokens watching cold-start workers re-read the same files.

**hstack** is my attempt to solve both problems at once. Beyond being an orchestration skill, it takes the ideas [Lauren Tan (`@poteto`)](https://github.com/cursor/plugins/tree/main/pstack) champions—**verifiable agents**, proving changes on the real surface, and the **Inverted Pyramid of Trust**—and turns them into a standalone bundle for **T3 Code**, **Antigravity**, **Claude Code**, and **Codex CLI**, while keeping token usage in line with a single model.

- **Don't trust self-reports—prove it works.** Passing typecheck or build doesn't prove a runtime or UI change works. Real-surface verification, project-local verification harnesses, formal proofs when tests aren't enough, and a fresh review from a **different model family** do.
- **Stop asking prompts to do code's job.** Rules that can be enforced deterministically—blocking edits to `.env`, migrations, or CI, checking scope, running tests, packing diffs and callers—belong in local zero-token scripts and hooks, not another paragraph of markdown prose. When an agent repeats a mistake, encode the fix in architecture, types, lint, or tests instead of adding more instructions.
- **Keep token spend at single-model levels.** Verification rigor shouldn't require a multi-agent token tax. Focused work stays inside your active session; mechanical prep runs outside the LLM; isolated workers and cross-family reviewers only spin up when they actually earn their keep.

![Token usage comparison: Single model vs. Previous orchestration vs. hstack](./assets/token-comparison.svg)

No hardcoded models. No external runtime dependencies. Everything activates only when you ask for it.

---

## Install

```bash
git clone https://github.com/Leehyunbin0131/hstack.git
cd hstack
./install.sh
```

`install.sh` installs `hstack:mode` and all 31 on-demand skills into Claude Code (`~/.claude/skills/`), Codex CLI (`~/.codex/skills/`), and detected T3 Code Antigravity profiles.

<details>
<summary>Host command syntax &amp; custom install directory</summary>

Every skill is explicit-invocation only. Folders use `hstack-<name>` (Windows does not allow `:` in paths), while registered skill names use `hstack:<name>`:

| Host (tested version) | How you invoke a skill |
| --- | --- |
| **Claude Code** `2.1.346` | `/hstack:<name>` (`/hstack-<name>` also works) |
| **Codex CLI** `0.177.3` | `$hstack:<name>` only |
| **Antigravity CLI** `1.5.30` | `/hstack:<name>` only |

To install into a single project-local directory (e.g. Codex `.agents/skills/`):

```bash
GEMINI_SKILLS_DIR="/absolute/path/to/project/.agents/skills" ./install.sh
```

To install with Korean one-sentence descriptions for slash-command menus (default is English, `--lang en`):

```bash
./install.sh --lang ko
```

Run `./install.sh --help` for `T3CODE_HOME` and upgrade details (earlier `omo-*` and `my-orchestration` skills are archived to `hstack-legacy.*` next to the skills directory). An existing `~/.config/oh-my-orchestration/models.md` is never modified and stays in use until `/hstack:setup` saves a new sheet.

</details>

## Get started

Two steps:

1. Run **`/hstack:setup`** (`$hstack:setup` in Codex) to pick which models this machine uses for each role. Your choices live outside the repo and survive reinstalls.
2. Prefix any real engineering task with **`/hstack:mode`** (`$hstack:mode` in Codex).

That's it. Tasks that stay inside your current session without delegating don't even require setup first.

---

## Usage

Use `/hstack:mode` at the start of a task. It stays active for that task's follow-ups and turns off when you move to a new task—so it never hijacks ordinary chat.

```text
/hstack:mode autocomplete stays open after pressing Ctrl+C. Reproduce it first, fix the root cause, keep a regression test, and verify.
```

```text
/hstack:mode refactor settings persistence across packages/tui and packages/coding-agent so reload errors are never silently swallowed.
```

Or call any standalone skill directly when you want one specific discipline:

```text
/hstack:blast-radius check what this schema change could break outside the diff and prove it by running code.
```

```text
/hstack:interrogate review this branch and only report defects you can reproduce.
```

```text
/hstack:correct reviewers keep flagging swallowed errors; turn that into a lint or test rule instead of adding prompt prose.
```

<details>
<summary>More prompt examples</summary>

```text
bug fix:            /hstack:mode reproduce the stale state after edit-and-revert, add a failing test first, fix it, and verify.
feature:            /hstack:mode add --format json to the export CLI with boundary validation and tests.
sensitive files:    /hstack:mode add a migration under migrations/ and update .github/workflows/ci.yml.
explore read-only:  /hstack:how how does session cancellation propagate across workers?
design rationale:   /hstack:why why does read-sheet.sh support UTF-16LE?
architecture:       /hstack:architect settle the module boundary and types before implementation.
app verification:   /hstack:create-verification-skill build a local verify skill that drives this app like a user.
formal proof:       /hstack:create-formal-verification-skill model-check the retry state machine for livelock.
statechart:         /hstack:statechart run TLC on specs/retry.tla and draw the shortest counterexample path.
cut prompt bloat:   /hstack:no-prose audit AGENTS.md and replace enforceable prose with code checks.
catch up:           /hstack:ketchup summarize what changed since my last message and list open decisions.
resume context:     /hstack:recall reconstruct where I left off on the auth token refactor.
PR cleanup:         /hstack:make-pr-easy-to-review clean up the commit sequence and add reviewer guidance.
```

</details>

---

## Skills & principles

Along with [`hstack:mode`](./skills/hstack-mode/SKILL.md), hstack bundles **31 on-demand skills** and **24 principles**. That includes the verification stack—generating project-local app-driving harnesses (`/hstack:create-verification-skill`), formal verification (`/hstack:create-formal-verification-skill`, `/hstack:statechart`), cross-model interrogation (`/hstack:interrogate`), promoting repeated mistakes into code (`/hstack:correct`), and trimming markdown bloat (`/hstack:no-prose`). `/hstack:mode` pulls them in lazily when a task needs them, or you can invoke any skill directly.

<details>
<summary>All 31 on-demand skills</summary>

| Skill | Use it when |
| --- | --- |
| [`hstack:setup`](./skills/hstack-setup/SKILL.md) | You want to pick or update local delegate models and reasoning budget for this machine. |
| [`hstack:architect`](./skills/hstack-architect/SKILL.md) | You want types, signatures, and module shape settled before writing implementation code. |
| [`hstack:how`](./skills/hstack-how/SKILL.md) | You want a read-only walkthrough of how a subsystem works or which package owns what. |
| [`hstack:why`](./skills/hstack-why/SKILL.md) | You want the cited commit and PR rationale behind why something was built this way. |
| [`hstack:blast-radius`](./skills/hstack-blast-radius/SKILL.md) | You have a small-looking diff and want to check what else it could break by running code. |
| [`hstack:typescript-best-practices`](./skills/hstack-typescript-best-practices/SKILL.md) | You are reading or editing TypeScript and want strict type-system discipline applied. |
| [`hstack:tdd`](./skills/hstack-tdd/SKILL.md) | You want TDD or have a bug with a cheap local test path—failing test first, then the fix. |
| [`hstack:interrogate`](./skills/hstack-interrogate/SKILL.md) | You want different models to try to break a diff, keeping only findings proven by a run. |
| [`hstack:benchmark-checklist`](./skills/hstack-benchmark-checklist/SKILL.md) | You measured a speedup or regression and want to vet the number before trusting or reporting it. |
| [`hstack:correct`](./skills/hstack-correct/SKILL.md) | Agents keep making the same mistake; turn it into architecture, types, lint, or a test. |
| [`hstack:no-prose`](./skills/hstack-no-prose/SKILL.md) | You want to trim agent-facing markdown bloat and replace enforceable rules with code checks. |
| [`hstack:create-verification-skill`](./skills/hstack-create-verification-skill/SKILL.md) | Your project has no scripted way to prove UI/CLI/service behavior; generates a local `verify-<app>` skill. |
| [`hstack:maintain-verification-skill`](./skills/hstack-maintain-verification-skill/SKILL.md) | Your local `verify-<app>` feature map drifted from the live app and needs an audited refresh. |
| [`hstack:create-formal-verification-skill`](./skills/hstack-create-formal-verification-skill/SKILL.md) | Races, retries, state machines, parsers, or unsafe code need a model checker or proof beyond tests. |
| [`hstack:maintain-formal-verification-skill`](./skills/hstack-maintain-formal-verification-skill/SKILL.md) | Formally verified code changed and you want to update the model/proof and separate drift from real bugs. |
| [`hstack:statechart`](./skills/hstack-statechart/SKILL.md) | You want to check a TLA+ model (TLC) or Lean 4 proof and render counterexamples or proof trees as Mermaid. |
| [`hstack:deslop`](./skills/hstack-deslop/SKILL.md) | You want AI-generated code slop removed and style cleaned up without changing behavior. |
| [`hstack:fix-ci`](./skills/hstack-fix-ci/SKILL.md) | PR checks are failing; inspects logs, reruns transient flakes once, and fixes failures caused by your change. |
| [`hstack:fix-merge-conflicts`](./skills/hstack-fix-merge-conflicts/SKILL.md) | You want merge conflicts resolved non-interactively and verified with build and tests. |
| [`hstack:get-pr-comments`](./skills/hstack-get-pr-comments/SKILL.md) | You want review comments from the active PR fetched and summarized. |
| [`hstack:make-pr-easy-to-review`](./skills/hstack-make-pr-easy-to-review/SKILL.md) | You want noisy commits tidied, PR descriptions improved, and reviewer guidance added. |
| [`hstack:recall`](./skills/hstack-recall/SKILL.md) | You are resuming work and want your recent context rebuilt into a tight current-state brief. |
| [`hstack:ketchup`](./skills/hstack-ketchup/SKILL.md) | You want what changed since your last message, with every pending decision answerable in one reply. |
| [`hstack:show-me-your-work`](./skills/hstack-show-me-your-work/SKILL.md) | You want a reviewable TSV decision log for long or unattended runs. |
| [`hstack:what-did-i-get-done`](./skills/hstack-what-did-i-get-done/SKILL.md) | You want a concise summary of your authored commits over a time period. |
| [`hstack:reflect`](./skills/hstack-reflect/SKILL.md) | A long task landed and you want durable learnings captured as a concrete skill edit. |
| [`hstack:reframe`](./skills/hstack-reframe/SKILL.md) | You can't name what you're building; borrows expert terms from neighboring fields and rewrites your prompt. |
| [`hstack:sharpen`](./skills/hstack-sharpen/SKILL.md) | You want a prompt made deeper—not bigger—before you send it. |
| [`hstack:teach`](./skills/hstack-teach/SKILL.md) | You want to actually understand a change or subsystem through `hstack:how` + `hstack:why` in one clear walkthrough. |
| [`hstack:bro`](./skills/hstack-bro/SKILL.md) | You want the last message restated in plain human language with no jargon. |
| [`hstack:in-your-own-words`](./skills/hstack-in-your-own-words/SKILL.md) | You want the agent to play back your goals and problem in its own words before starting. |

</details>

<details>
<summary>All 24 principles</summary>

| Principle | Rule |
| --- | --- |
| [`attack-the-premise`](./skills/hstack-mode/library/principles/principle-attack-the-premise.md) | Test the shared assumption directly after repeated fixes fail the same check. |
| [`boundary-discipline`](./skills/hstack-mode/library/principles/principle-boundary-discipline.md) | Validate untrusted input at system boundaries; keep internal logic pure. |
| [`build-the-lever`](./skills/hstack-mode/library/principles/principle-build-the-lever.md) | Build the reusable script or tool that performs or proves the work instead of doing it by hand. |
| [`encode-lessons-in-structure`](./skills/hstack-mode/library/principles/principle-encode-lessons-in-structure.md) | Enforce recurring rules via lint, types, runtime checks, or scripts instead of more prose. |
| [`exhaust-the-design-space`](./skills/hstack-mode/library/principles/principle-exhaust-the-design-space.md) | Compare competing prototypes side by side for a novel design before committing. |
| [`experience-first`](./skills/hstack-mode/library/principles/principle-experience-first.md) | Favor user experience over implementation convenience. |
| [`explain-the-number`](./skills/hstack-mode/library/principles/principle-explain-the-number.md) | Establish what limits a measurement and confirm it measured the intended work before reporting it. |
| [`fix-root-causes`](./skills/hstack-mode/library/principles/principle-fix-root-causes.md) | Trace symptoms to the first invalid state and correct it there. |
| [`foundational-thinking`](./skills/hstack-mode/library/principles/principle-foundational-thinking.md) | Choose the core data model and ownership before writing downstream logic. |
| [`guard-the-context-window`](./skills/hstack-mode/library/principles/principle-guard-the-context-window.md) | Keep bulk reads and raw outputs out of the main thread. |
| [`laziness-protocol`](./skills/hstack-mode/library/principles/principle-laziness-protocol.md) | Bias toward deletion and the smallest change that solves the problem. |
| [`make-operations-idempotent`](./skills/hstack-mode/library/principles/principle-make-operations-idempotent.md) | Make retries converge to the same end state regardless of partial prior runs. |
| [`migrate-callers-then-delete-legacy-apis`](./skills/hstack-mode/library/principles/principle-migrate-callers-then-delete-legacy-apis.md) | Move callers and delete the legacy API as one unit instead of stacking compatibility layers. |
| [`minimize-reader-load`](./skills/hstack-mode/library/principles/principle-minimize-reader-load.md) | Shorten the path from question to answer; collapse one-caller wrappers and shrink mutable scope. |
| [`model-the-domain`](./skills/hstack-mode/library/principles/principle-model-the-domain.md) | Represent supported domain states explicitly instead of scattering conditionals. |
| [`never-block-on-the-human`](./skills/hstack-mode/library/principles/principle-never-block-on-the-human.md) | Proceed on reversible decisions with stated defaults; reserve confirmation for irreversible actions. |
| [`outcome-oriented-execution`](./skills/hstack-mode/library/principles/principle-outcome-oriented-execution.md) | Converge directly on the target architecture during planned rewrites and migrations. |
| [`prove-it-works`](./skills/hstack-mode/library/principles/principle-prove-it-works.md) | Verify against the real artifact or live behavior—never proxies, self-reports, or "it compiles." |
| [`redesign-from-first-principles`](./skills/hstack-mode/library/principles/principle-redesign-from-first-principles.md) | Revisit the underlying design when requirements change instead of bolting patches on top. |
| [`separate-before-serializing-shared-state`](./skills/hstack-mode/library/principles/principle-separate-before-serializing-shared-state.md) | Eliminate shared writers before adding locks or serialization. |
| [`sequence-verifiable-units`](./skills/hstack-mode/library/principles/principle-sequence-verifiable-units.md) | Land multi-step work in small units that each end in an independently verifiable state. |
| [`subtract-before-you-add`](./skills/hstack-mode/library/principles/principle-subtract-before-you-add.md) | Remove dead code and redundant validators before building on top. |
| [`test-behavior-not-implementation`](./skills/hstack-mode/library/principles/principle-test-behavior-not-implementation.md) | Assert observable behavior so tests catch regressions and survive internal refactors. |
| [`type-system-discipline`](./skills/hstack-mode/library/principles/principle-type-system-discipline.md) | Make illegal states unrepresentable and parse external data at boundaries. |

</details>

---

## Make it yours

- **Swap models anytime**: change your active session model for the Director, rerun `/hstack:setup` for delegates, or override a model directly in chat without editing any files.
- **Change reply language**: edit Section 6 of [`skills/hstack-mode/SKILL.md`](./skills/hstack-mode/SKILL.md#6-operations-language--overrides).
- **Optional Claude Code extras**: live `PreToolUse` / `PostToolUse` guard hooks live in [`examples/claude-code-hooks/`](./examples/claude-code-hooks/README.md), and read-only subagent templates live in [`examples/claude-code-subagents/`](./examples/claude-code-subagents/reviewer-readonly.md).
- **Under the hood**: full routing, review closure, and deterministic script rules live in [`skills/hstack-mode/SKILL.md`](./skills/hstack-mode/SKILL.md). To run the repository test suite:

```bash
node --test test/*.test.mjs skills/hstack-setup/scripts/test/hstack-sheet.test.mjs skills/hstack-mode/scripts/test/*.test.mjs
```

---

## License

[MIT](./LICENSE). Bundled upstream MIT-licensed work (`pstack`, `cursor-team-kit`, `t3-pstack`) is credited in [`skills/hstack-mode/library/NOTICE.md`](./skills/hstack-mode/library/NOTICE.md).
