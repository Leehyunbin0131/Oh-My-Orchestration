# 7-Field Handoff `BRIEF` Templates

Replace `<skills-root>` with the absolute installed skills directory readable by the child. Resolve targets from [models.md](../skills/hstack-mode/models.md), attach specialized leaves on demand from [leaves.md](../skills/hstack-mode/library/leaves.md), and follow the routing and review rules in [SKILL.md](../skills/hstack-mode/SKILL.md).

## 1. Architect / Scout (read-only)

```text
Read <skills-root>/hstack-mode/library/worker.md
Read <skills-root>/hstack-architect/SKILL.md
Read <skills-root>/hstack-how/SKILL.md

BRIEF FOR: <architect target and effort>
ROLE:      architect (read-only)
GOAL:      Produce a concrete architecture and file/function-level blueprint for <feature/fix>.
CONTEXT:   <user requirements, constraints, key entry files, prior findings>
DONE WHEN: Blueprint covers exact files to modify/create, function/type contracts, edge cases,
           non-overlapping worker slices, risks, and executable verification commands.
DO NOT:    Edit any files, run destructive commands, or spawn subagents.
RETURN:    Concise English blueprint with file boundaries, risks, and exact DONE WHEN commands.
```

## 2. Code Worker / Builder

```text
Read <skills-root>/hstack-mode/library/worker.md
Read <skills-root>/hstack-tdd/SKILL.md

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

## 3. Independent review

Set review effort by the [review gate](../skills/hstack-mode/SKILL.md#2-routing); attach leaves from `leaves.md` only when specialized discipline is needed. Prefer generating `CONTEXT` with [`hstack-pack.mjs`](../skills/hstack-mode/scripts/hstack-pack.mjs) (`--mode initial` or `--mode rereview`) so diff, direct callers, verification summaries, and `verify-*` evidence arrive pre-verified.

### Initial review

```text
Read <skills-root>/hstack-mode/library/worker.md

BRIEF FOR: <reviewer target and effort>
ROLE:      Independent reviewer (read-only)
GOAL:      Verify <user outcome> while preserving <invariants>.
CONTEXT:   <hstack Review Packet from hstack-pack.mjs (compact unified diff, direct callers, batched test output, verify-* paths/evidence), intent, invariants, known gaps>
DONE WHEN: Audit diff and direct callers (<=4 tool calls; <=2 when a complete hstack Review Packet is supplied — avoid redundant sweeps/re-runs unless probing a suspicion). Focus on logic, invariants, concurrency, edge cases, <user flow>, <relevant failure and recovery> and <preserved behavior>. Identify the retained assertion for each <trigger and consumer>, including success where errors can be swallowed. Explain the dependency and impact of extra checks.
DO NOT:    Edit or fix. Report only. Skip unrelated changes and speculative issues. Do NOT spawn subagents.
RETURN:    Number verified findings by cause. Give [Critical|Major|Minor|Nit], file:line, repro,
           expected/actual, impact, likelihood, blocking recommendation and fix criteria.
           Separate product defects, coverage gaps, [Intent] and unverified checks.
           Missing required tests are at least Major. List completed checks even when clean.
```

### Re-review

Follow the [re-review and closure rules](../skills/hstack-mode/SKILL.md#5-safety-and-limits).

```text
Read <skills-root>/hstack-mode/library/worker.md

BRIEF FOR: <fresh reviewer target and effort>
ROLE:      Independent reviewer (read-only)
GOAL:      Verify <accepted finding IDs> and regressions reachable from <fix>.
CONTEXT:   <IDs, severities, original repros, expected results, hstack-pack.mjs --mode rereview delta packet (fix diff since review), test locations, one batched repro+test command>
DONE WHEN: Run one batched command for <repros> and <retained regression tests> on this fix (<=2 tool calls).
           Check regressions reachable from the fix diff only. Identify the dependency behind any extra check.
DO NOT:    Edit or fix. Report only. Skip unrelated scope. Do NOT spawn subagents.
RETURN:    For each ID give resolved, open or unverified with commands, exits and observed results.
           Mark missing checks unverified. For each new regression give [Critical|Major|Minor|Nit],
           file:line, repro, expected/actual, impact, likelihood, blocking recommendation and
           fix criteria. Separate [Intent] and gaps.
```

Director blocker reconciliation line format:

```text
<ID> | <reported → final severity and reason for change> | <repro result> | <test file:line and result> | <verdict and review link>
```

## 4. Visual / Asset

```text
Read <skills-root>/hstack-mode/library/worker.md
Read <skills-root>/hstack-mode/library/principles/principle-experience-first.md
Read <skills-root>/hstack-mode/library/principles/principle-prove-it-works.md

BRIEF FOR: <native image tool or configured visual target and effort>
ROLE:      visual / asset
GOAL:      <one-sentence visual outcome>
CONTEXT:   <audience, reference assets, format, dimensions, and destination>
DONE WHEN: <objective checks for dimensions, format, required content, and saved artifact>
DO NOT:    Write outside <allowed paths> or spawn subagents.
RETURN:    English summary with artifact paths, verification output, and any uncertainties.
```
