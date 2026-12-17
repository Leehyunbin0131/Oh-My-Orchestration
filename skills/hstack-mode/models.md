# Delegate model policy

The Director stays on the current session. Run `/hstack:setup` (`$hstack:setup` in Codex) to save machine-local choices. This file defines starting efforts only; concrete targets live in the user's local sheet.

## Resolve a role

1. Honor a per-thread override first; otherwise run `sh "$skills_root/hstack-setup/scripts/read-sheet.sh"` (`skills_root` = parent of `hstack-mode/`). Exit `0` returns the sheet, `1` means absent, any other exit stops with stderr.
2. If a needed role is missing, prompt for `/hstack:setup` before delegating. Partial sheets keep their explicit choices; never infer omitted models. Tasks without delegates need no sheet.
3. Verify the target and options against `orchestrator_capabilities` (search missing IDs before declaring unavailable, then ask for a replacement). Only explicit `inherit-parent` or `auto` uses the Director's model (omit `target`); neither is valid for `reviewer`.
4. At review time, check the actual author's family (including inherited or per-thread overrides). If cross-family independence cannot be established, ask for a compatible reviewer before dispatch.

## Setup policy

```hstack-sheet
architect: choose effort=xhigh
builder: choose effort=medium
reviewer: choose
```

Inherited roles use session settings. For token-efficient pairing, prefer default-effort (`medium`) implementation paired with a low-cold-start cross-family reviewer supporting `medium` and `xhigh`, escalating implementation effort to `high` only for `R3`. Review effort is set at dispatch by the [review gate](SKILL.md#2-routing); visual assets stay with the Director (using the host native image tool for raster art outside T3 model selection).
