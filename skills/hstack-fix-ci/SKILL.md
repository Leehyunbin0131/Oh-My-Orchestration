---
name: hstack:fix-ci
description: Find failing PR checks, inspect logs or external check links, and apply focused fixes
disable-model-invocation: true
---

# Fix CI

## Trigger

Branch or PR CI is failing and needs a fast, iterative path to green checks.

## Workflow

1. Resolve the active PR and inspect `gh pr checks --json name,bucket,state,workflow,link`.
2. Inspect failed jobs and extract the first actionable error. Use GitHub Actions logs when available; otherwise use the check link to identify the failing command or service.
3. If the failure looks transient (runner, network, or infrastructure), rerun it once. If it fails again, treat it as real.
4. Fix only failures caused by the current change. Report the others with their evidence.
5. Apply the smallest safe fix.
6. Push, re-check the PR check set, and repeat until every failure caused by the change passes.

## Guardrails

- Fix one actionable failure at a time.
- Prefer minimal, low-risk changes before broader refactors.
- Keep `gh pr checks` as the source of truth for overall PR CI state.
- As a delegated worker, return the CI state and next action. The Director manages PR status and follow-up work.

## Output

- Primary failing job and root error
- Fixes applied in iteration order
- Current CI status and next action
