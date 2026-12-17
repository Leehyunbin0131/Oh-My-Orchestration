# Leaf Routing

The Director consults this file when an assignment needs a specialized leaf discipline. Routine handoffs whose exact criteria are already stated in `worker.md` and the 7-field `BRIEF` omit extra leaf reads to avoid redundant cold-start token overhead; attach leaves on demand when the task genuinely calls for them. Pick one row by playbook or task and one column by the delegate's role, then list only the leaves the assignment needs after the worker contract, or none. Use the linked `SKILL.md` files as the canonical leaves. A skill named `hstack:<name>` lives at `<skills-root>/hstack-<name>/SKILL.md`. Never give a Builder [hstack:how](../../hstack-how/SKILL.md): exploration is read-only work for the Architect / Scout.

For a re-review, pick the row that matches the fix. Limit the BRIEF to the accepted findings, the fix diff since the last review and regressions reachable from that diff.

| Task | Architect / Scout | Builder | Reviewer |
| --- | --- | --- | --- |
| Feature | [hstack:architect](../../hstack-architect/SKILL.md), [hstack:how](../../hstack-how/SKILL.md) | `principle-prove-it-works` by default; add [hstack:tdd](../../hstack-tdd/SKILL.md) or `principle-model-the-domain` with `principle-test-behavior-not-implementation` for logic, state, or testable behavior; add `principle-experience-first` for UI, theme, static-page, or UX work | [hstack:interrogate](../../hstack-interrogate/SKILL.md), [hstack:blast-radius](../../hstack-blast-radius/SKILL.md) |
| Bug Fix | [hstack:why](../../hstack-why/SKILL.md), [hstack:blast-radius](../../hstack-blast-radius/SKILL.md) | [hstack:tdd](../../hstack-tdd/SKILL.md), plus [hstack:fix-ci](../../hstack-fix-ci/SKILL.md) for CI | [hstack:interrogate](../../hstack-interrogate/SKILL.md), [hstack:blast-radius](../../hstack-blast-radius/SKILL.md) |
| Refactor | [hstack:architect](../../hstack-architect/SKILL.md), [hstack:blast-radius](../../hstack-blast-radius/SKILL.md) | [hstack:deslop](../../hstack-deslop/SKILL.md) | [hstack:interrogate](../../hstack-interrogate/SKILL.md), [hstack:blast-radius](../../hstack-blast-radius/SKILL.md) |
| Docs & Chore | [hstack:blast-radius](../../hstack-blast-radius/SKILL.md) for references to the changed names, `principle-guard-the-context-window` | `principle-subtract-before-you-add`, `principle-prove-it-works` | [hstack:blast-radius](../../hstack-blast-radius/SKILL.md), `principle-prove-it-works` |
| Perf / Control / Eval | [hstack:how](../../hstack-how/SKILL.md), `principle-explain-the-number` | `principle-prove-it-works` plus [hstack:benchmark-checklist](../../hstack-benchmark-checklist/SKILL.md) for perf, [hstack:create-verification-skill](../../hstack-create-verification-skill/SKILL.md) for control, [hstack:no-prose](../../hstack-no-prose/SKILL.md) for prose ablation, or `principle-explain-the-number` for other evals | [hstack:interrogate](../../hstack-interrogate/SKILL.md), `principle-explain-the-number` |
| Investigation | [hstack:how](../../hstack-how/SKILL.md), [hstack:why](../../hstack-why/SKILL.md) or [hstack:recall](../../hstack-recall/SKILL.md) for session history | [hstack:blast-radius](../../hstack-blast-radius/SKILL.md) for an authorized probe | [hstack:interrogate](../../hstack-interrogate/SKILL.md), [hstack:blast-radius](../../hstack-blast-radius/SKILL.md) |

For Visual work, use `principle-experience-first` and `principle-prove-it-works`.

## Principle Index

Add a principle only when the assignment needs it. Each lives at `principles/principle-<name>.md` next to this file.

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
