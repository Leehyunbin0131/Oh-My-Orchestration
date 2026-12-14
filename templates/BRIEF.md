# 7-Field Handoff `BRIEF` Templates

Child delegates in T3 Code start with zero parent conversation history. Replace `<skills-root>` with the absolute installed skills directory the child can read. Keep the worker contract as the first line and add an absolute path for each leaf the role and task need, or none. The examples use the Director's [leaf routing matrix](../skills/omo-mode/library/leaves.md).

The current active session model acts as Director and owns user-facing documentation and copy. Resolve roles from the machine settings saved by `/omo:setup` as described in [models.md](../skills/omo-mode/models.md). Replace each target placeholder with the resolved provider, model and options before dispatch. Use a Reviewer from a different model family than the change's author (the Builder, or the Director when it edited directly), including when overriding any role. Delegate only for context isolation or independent review; the Director makes small edits directly.

---

## 1. Architect / Scout (read-only)

```text
Read <skills-root>/omo-mode/library/worker.md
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
Read <skills-root>/omo-mode/library/worker.md
Read <skills-root>/omo-tdd/SKILL.md

BRIEF FOR: <builder target and effort>
ROLE:      builder
GOAL:      <one-sentence implementation or failing-test-first fix outcome>
CONTEXT:   <relevant files, cause and constraints (from a read-only Scout when one ran),
           blueprint excerpt, failure logs or repro/expected/actual>
DONE WHEN: <command and expected result> proves <user-visible outcome> and preserves <invariant>.
           Keep automated checks for <required paths and testable fixes> in the delivered suite.
DO NOT:    Touch files outside <allowed paths>, edit .env*/migrations/CI config, or spawn subagents.
RETURN:    Changed files, callers, before/after behavior, invariants and gaps. Map each required
           outcome to a test location, command, failure evidence and final result.
```

---

## 3. Independent review

Use the locally selected reviewer with the [review gate](../skills/omo-mode/SKILL.md#2-routing) effort (`medium` for untested R1 and standard R2, `high` for security/auth/data-loss R2, `xhigh` for R3 or explicit override; `low` for scoped blocker re-review). Attach specialized leaves from the routing matrix only when needed; routine diff reviews read `worker.md` alone and target `<=4` calls (`<=2` on re-review).

### Initial review

```text
Read <skills-root>/omo-mode/library/worker.md

BRIEF FOR: <reviewer target and effort>
ROLE:      Independent reviewer (read-only)
GOAL:      Verify <user outcome> while preserving <invariants>.
CONTEXT:   <compact unified diff and baseline, new files, intent, affected callers, batched test output, known gaps>
DONE WHEN: Audit diff and direct callers (<=4 tool calls). Exercise <user flow>, <relevant failure and recovery>
           and <preserved behavior>. Identify the retained assertion for each <trigger and consumer>, including
           success where errors can be swallowed. Explain the dependency and impact of extra checks.
DO NOT:    Edit or fix. Report only. Skip unrelated changes and speculative issues. Do NOT spawn subagents.
RETURN:    Number verified findings by cause. Give [Critical|Major|Minor|Nit], file:line, repro,
           expected/actual, impact, likelihood, blocking recommendation and fix criteria.
           Separate product defects, coverage gaps, [Intent] and unverified checks.
           Missing required tests are at least Major. List completed checks even when clean.
```

### Re-review

Follow the [conditions for re-review](../skills/omo-mode/SKILL.md#5-safety-and-limits). For blocker fixes, including test-only fixes, start a fresh independent reviewer (`low` effort in `<=2` calls for targeted verification of scoped fixes; `medium`/`high` if the fix introduces new `R2+`/`R3` risk). Keep each ID open until the reviewer verifies the current fix. Record evidence for any severity change.

```text
Read <skills-root>/omo-mode/library/worker.md

BRIEF FOR: <fresh reviewer target and effort>
ROLE:      Independent reviewer (read-only)
GOAL:      Verify <accepted finding IDs> and regressions reachable from <fix>.
CONTEXT:   <IDs, severities, original repros, expected results, fix diff, test locations, one batched repro+test command>
DONE WHEN: Run one batched command for <repros> and <retained regression tests> on this fix (<=2 tool calls).
           Check regressions reachable from the fix diff only. Identify the dependency behind any extra check.
DO NOT:    Edit or fix. Report only. Skip unrelated scope. Do NOT spawn subagents.
RETURN:    For each ID give resolved, open or unverified with commands, exits and observed results.
           Mark missing checks unverified. For each new regression give [Critical|Major|Minor|Nit],
           file:line, repro, expected/actual, impact, likelihood, blocking recommendation and
           fix criteria. Separate [Intent] and gaps.
```

Before delivery, the Director reconciles each blocker against the fresh review. Use one line per ID in the report.

```text
<ID> | <reported → final severity and reason for change> | <repro result> | <test file:line and result> | <verdict and review link>
```

For example, if a reviewer calls a missing required reload test `Major` but recommends shipping, the ID remains open. Adding the test starts re-review. Close the ID when the fresh reviewer verifies the test catches the missed failure and passes on the corrected behavior.

## 4. Visual / Asset

```text
Read <skills-root>/omo-mode/library/worker.md
Read <skills-root>/omo-mode/library/principles/principle-experience-first.md
Read <skills-root>/omo-mode/library/principles/principle-prove-it-works.md

BRIEF FOR: <native image tool or configured visual target and effort>
ROLE:      visual / asset
GOAL:      <one-sentence visual outcome>
CONTEXT:   <audience, reference assets, format, dimensions, and destination>
DONE WHEN: <objective checks for dimensions, format, required content, and saved artifact>
DO NOT:    Write outside <allowed paths> or spawn subagents.
RETURN:    English summary with artifact paths, verification output, and any uncertainties.
```
