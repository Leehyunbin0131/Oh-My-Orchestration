# Delegate model policy

The Director stays on the current session. Run `/omo:setup` (`$omo:setup` in Codex) to choose delegates from this machine's T3 catalog. This file defines roles and starting efforts only. `choose` is a setup instruction and cannot be dispatched.

## Resolve a role

1. Honor an explicit per-thread choice for that role first. Otherwise read the local sheet with `sh "$skills_root/omo-setup/scripts/read-sheet.sh"`, where `skills_root` is the parent of this skill's directory. Exit 0 returns the sheet, 1 means absent. For any other exit, report stderr and stop.
2. If the role is missing, direct the user to `/omo:setup` before delegating. A partial sheet from an earlier installation keeps its explicit choices. Never infer omitted models from prior versions. Tasks without delegates need no sheet.
3. Check the selected provider, model and supported options against `orchestrator_capabilities`. Search for a missing ID before declaring it unavailable. Ask for a replacement if needed. Only explicit `inherit-parent` or `auto` uses the Director's model (omit `target`). Neither alias is valid for the reviewer.
4. At review time, check the actual author's family, including inherited or per-thread choices. If independence cannot be established, ask for a compatible reviewer before dispatch.

## Setup policy

```omo-sheet
architect: choose effort=xhigh
builder: choose effort=medium
visual: choose effort=medium
reviewer: choose
```

The setup budget keeps these starting efforts for `large` or lowers them by one step for `medium` and two for `small`, stopping at `low`. Setup maps effort to the selected model's supported option. Inherited roles use the session settings.

## Token-Efficient Role Pairing

To keep total orchestrated token consumption at or below a single-model (`Opus high`) baseline while preserving strict cross-family review independence and flagship model quality:
- Run implementation on **`claudeAgent/claude-opus-5-5` at `effort=medium`** (Opus's default effort, avoiding solo `high` thinking inflation because independent cross-family review covers edge-case verification; escalate to `high` only for `R3` architecture) and pair it with **`codex/gpt-6.3-astra`** as the cross-family `reviewer` (ultra-low cold-start, high prompt caching, supporting both `medium` and `xhigh`).
- For cohesive single-package `R2` tasks (`<=8` files), let the Director implement directly (`builder: inherit-parent`) rather than spawning a second Claude Builder session (which duplicates Claude's session boot overhead); delegate to a separate `builder` only for large `>8`-file multi-subsystem edits or explicit worktree isolation.

| Role | Key | Execution |
| --- | --- | --- |
| Architect / Scout | `architect` | Read-only design and exploration |
| Builder / Code Worker | `builder` | Implementation and fixes |
| Visual (code-generated) | `visual` | Charts, diagrams and asset generators |
| Visual (raster) | — | Native image tool, outside T3 model selection |
| Playtester / Senior Reviewer | `reviewer` | Read-only. Choose a target supporting both `medium` and `xhigh`. The [review gate](SKILL.md#2-routing) sets effort at dispatch. |
