# Delegate Model Sheet

The Director reads this file before the first `delegate_task` in a thread. Edit it to swap models without touching the routing rules in `SKILL.md`, then reinstall. The installer backs up an installed copy that differs before replacing it. A per-thread user override wins over this sheet.

The Director itself always runs on the current session's provider, model, and options.

| Role | Provider | Model | Options | Notes |
| --- | --- | --- | --- | --- |
| Architect / Scout | `claudeAgent` | `claude-opus-5-5` | `{"effort":"xhigh"}` | Read-only. |
| Builder / Code Worker | `claudeAgent` | `claude-opus-5-5` | `{"effort":"medium"}` | Raise to `high` for a multi-file redesign or complex state change. |
| Visual (raster) | native `invoke_subagent` | `image-generator` | — | Art, icons, banners. |
| Visual (code-generated) | `codex` | `gpt-6.2-sol` | `{"reasoningEffort":"medium"}` | Charts, diagrams, SVG, GIF scripts. Commit the generator script with the asset. |
| Playtester / Senior Reviewer | `codex` | `gpt-6.2-astra` | `{"reasoningEffort":"xhigh"}` for R2+, `{"reasoningEffort":"medium"}` for R1 without a test | Read-only. Must be a different model family from the change's author (the Builder, or the Director when it edited directly). |

If a listed model is unavailable, report it to the user and ask which substitute to use. Never fall back silently.
