# 7-Field Handoff `BRIEF` Templates

Child delegates in T3 Code start with zero parent conversation history. Replace `<skills-root>` with the absolute installed skills directory the child can read. Keep the worker contract as the first line and add an absolute path for each leaf the role and task need, or none. The examples use the Director's [leaf routing matrix](../skills/my-orchestration/library/leaves.md).

The current active session model acts as Director and owns user-facing documentation and copy. Resolve roles from the machine settings saved by `/omo:setup` as described in [models.md](../skills/my-orchestration/models.md). Replace each target placeholder with the resolved provider, model and options before dispatch. Use a Reviewer from a different model family than the change's author (the Builder, or the Director when it edited directly), including when overriding any role. Delegate only for context isolation or independent review; the Director makes small edits directly.

---

## 1. Architect / Scout (read-only)

```text
Read <skills-root>/my-orchestration/library/worker.md
Read <skills-root>/omo-architect/SKILL.md
Read <skills-root>/omo-how/SKILL.md

BRIEF FOR: <architect target and effort>
ROLE:      architect (read-only)
GOAL:      Produce a concrete architecture and file/function-level blueprint for <feature/fix>.
CONTEXT:   <user requirements, constraints, key entry files, prior findings>
DONE WHEN: Blueprint covers exact files to modify/create, function/type contracts, edge cases,
           non-overlapping worker slices, risks, and executable verification commands.
DO NOT:    Edit any files, run destructive commands, or spawn subagents.
RETURN:    Concise English blueprint with file boundaries, risks, and exact DONE WHEN commands.
```

---

## 2. Code Worker / Builder

```text
Read <skills-root>/my-orchestration/library/worker.md
Read <skills-root>/omo-tdd/SKILL.md

BRIEF FOR: <builder target and effort>
ROLE:      builder
GOAL:      <one-sentence implementation or failing-test-first fix outcome>
CONTEXT:   <relevant files, cause and constraints (from a read-only Scout when one ran),
           blueprint excerpt, failure logs or repro/expected/actual>
DONE WHEN: <command and expected result> proves <user-visible outcome> and preserves <invariant>.
DO NOT:    Touch files outside <allowed paths>, edit .env*/migrations/CI config, or spawn subagents.
RETURN:    Changed files, callers, before/after behavior, preserved behavior, commands, results and gaps.
```

---

## 3. Independent review

Use the locally selected reviewer with the [review gate](../skills/my-orchestration/SKILL.md#2-routing) effort (`xhigh` for R2+, `medium` for untested R1). Choose one template and substitute leaves from the routing matrix.

### Initial review

```text
Read <skills-root>/my-orchestration/library/worker.md
Read <skills-root>/omo-interrogate/SKILL.md
Read <skills-root>/omo-blast-radius/SKILL.md

BRIEF FOR: <reviewer target and effort>
ROLE:      Independent reviewer (read-only)
GOAL:      Verify <user outcome> while preserving <invariants>.
CONTEXT:   <task diff and baseline, new files, intent, affected callers, evidence and known gaps>
DONE WHEN: Exercise <user flow>, <relevant failure and recovery> and <preserved behavior>.
           Check whether <test> detects the regression. Explain the dependency and impact
           behind any additional check.
DO NOT:    Edit or fix. Report only. Skip unrelated changes and speculative issues. Do NOT spawn subagents.
RETURN:    Number verified findings by cause. Give [Critical|Major|Minor|Nit], file:line, repro,
           expected/actual, impact, likelihood, blocking recommendation and fix criteria.
           Separate [Intent] and unverified checks. List completed checks even when clean.
```

### Re-review

Follow the [conditions for re-review](../skills/my-orchestration/SKILL.md#5-safety-and-limits). Start a fresh reviewer with the relevant finding details and the changes since the last review.

```text
Read <skills-root>/my-orchestration/library/worker.md
Read <skills-root>/omo-interrogate/SKILL.md
Read <skills-root>/omo-blast-radius/SKILL.md

BRIEF FOR: <fresh reviewer target and effort>
ROLE:      Independent reviewer (read-only)
GOAL:      Verify <accepted finding IDs> and regressions reachable from <fix>.
CONTEXT:   <accepted findings with original repros and expected results, fix diff, invariants>
DONE WHEN: Rerun <repros>, exercise <affected paths>, and verify <regression tests>.
           Identify the changed dependency and potential harm behind any additional check.
DO NOT:    Edit or fix. Report only. Skip unrelated scope. Do NOT spawn subagents.
RETURN:    For each ID give resolved, open or unverified with evidence. For each new regression
           give [Critical|Major|Minor|Nit], file:line, repro, expected/actual, impact, likelihood,
           blocking recommendation and fix criteria. Separate [Intent] and gaps.
```

## 4. Visual / Asset

```text
Read <skills-root>/my-orchestration/library/worker.md
Read <skills-root>/my-orchestration/library/principles/principle-experience-first.md
Read <skills-root>/my-orchestration/library/principles/principle-prove-it-works.md

BRIEF FOR: <native image tool or configured visual target and effort>
ROLE:      visual / asset
GOAL:      <one-sentence visual outcome>
CONTEXT:   <audience, reference assets, format, dimensions, and destination>
DONE WHEN: <objective checks for dimensions, format, required content, and saved artifact>
DO NOT:    Write outside <allowed paths> or spawn subagents.
RETURN:    English summary with artifact paths, verification output, and any uncertainties.
```
