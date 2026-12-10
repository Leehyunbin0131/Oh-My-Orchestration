# 7-Field Handoff `BRIEF` Templates

Child delegates in T3 Code start with zero parent conversation history. Replace `<skills-root>` with the absolute installed skills directory the child can read. Keep the worker contract as the first line and add 2–4 absolute leaf paths for the current role and task. The examples use the Director's [leaf routing matrix](../skills/my-orchestration/library/leaves.md).

The current active session model acts as Director and owns user-facing documentation and copy. Take each role's provider, model, and options from [`models.md`](../skills/my-orchestration/models.md). Use a Reviewer from a different model family than the change's author (the Builder, or the Director when it edited directly), including when overriding any role. Delegate only for context isolation or independent review; the Director makes small edits directly.

---

## 1. Architect / Scout (`claudeAgent` / `claude-opus-5-5`, `effort: xhigh`, read-only)

```text
Read <skills-root>/my-orchestration/library/worker.md
Read <skills-root>/omo-architect/SKILL.md
Read <skills-root>/omo-how/SKILL.md

BRIEF FOR: claudeAgent / claude-opus-5-5 (effort: xhigh)
ROLE:      architect (read-only)
GOAL:      Produce a concrete architecture and file/function-level blueprint for <feature/fix>.
CONTEXT:   <user requirements, constraints, key entry files, prior findings>
DONE WHEN: Blueprint covers exact files to modify/create, function/type contracts, edge cases,
           non-overlapping worker slices, risks, and executable verification commands.
DO NOT:    Edit any files, run destructive commands, or spawn subagents.
RETURN:    Concise English blueprint with file boundaries, risks, and exact DONE WHEN commands.
```

---

## 2. Code Worker / Builder (`claudeAgent` / `claude-opus-5-5`, `effort: medium`)

```text
Read <skills-root>/my-orchestration/library/worker.md
Read <skills-root>/omo-tdd/SKILL.md
Read <skills-root>/omo-how/SKILL.md

BRIEF FOR: claudeAgent / claude-opus-5-5 (effort: medium)
ROLE:      builder
GOAL:      <one-sentence implementation or failing-test-first fix outcome>
CONTEXT:   <blueprint excerpt, target files, failure logs or repro/expected/actual>
DONE WHEN: `<exact test/build/typecheck command>` exits 0 and new/updated tests cover the change.
DO NOT:    Touch files outside <allowed paths>, edit .env*/migrations/CI config, or spawn subagents.
RETURN:    English summary: files changed, exact verification command outputs, and any uncertainties.
```

---

## 3. Playtester / Senior Reviewer (`codex` / `gpt-6.2-astra`, `reasoningEffort: xhigh` for R2+, `medium` for R1 without a test, read-only)

```text
Read <skills-root>/my-orchestration/library/worker.md
Read <skills-root>/omo-interrogate/SKILL.md
Read <skills-root>/omo-blast-radius/SKILL.md

BRIEF FOR: codex / gpt-6.2-astra (reasoningEffort: xhigh for R2+, medium for R1 without a test)
ROLE:      playtester / senior reviewer (read-only)
GOAL:      Independently verify this change for real bugs, edge-case failures, and test-quality gaps.
CONTEXT:   <task goal; intent behind each changed rule or design choice (what it is for, what must
           not change); blueprint summary; git diff or changed file list. For a re-review: the
           accepted prior findings and the fix diff only>
DONE WHEN: Checked empty/null input, huge/boundary input, concurrency/race conditions, slow/failing
           network or I/O, Unicode/non-ASCII strings, expired auth/missing permissions, silent
           regressions, blueprint drift, and whether tests actually catch real regressions.
DO NOT:    Edit or fix tracked files, report speculative findings, or spawn subagents.
RETURN:    English numbered list ranked [Critical|Major|Minor|Nit]. Each finding includes
           file:line, the exact repro command, expected and actual output, and fix criteria.
           Raise disagreement with the stated intent as a separate [Intent] question, not a
           defect. Say "No issues found" when clean.
```

## 4. Visual / Asset

```text
Read <skills-root>/my-orchestration/library/worker.md
Read <skills-root>/my-orchestration/library/principles/principle-experience-first.md
Read <skills-root>/my-orchestration/library/principles/principle-prove-it-works.md

BRIEF FOR: <image-generator or codex / gpt-6.2-sol (reasoningEffort: medium)>
ROLE:      visual / asset
GOAL:      <one-sentence visual outcome>
CONTEXT:   <audience, reference assets, format, dimensions, and destination>
DONE WHEN: <objective checks for dimensions, format, required content, and saved artifact>
DO NOT:    Write outside <allowed paths> or spawn subagents.
RETURN:    English summary with artifact paths, verification output, and any uncertainties.
```
