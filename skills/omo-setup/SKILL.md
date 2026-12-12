---
name: omo-setup
description: "Choose T3 providers, models and a reasoning budget for this machine. Run /omo-setup on first use or to update the local delegate settings."
disable-model-invocation: true
---

# Set up Oh-My-Orchestration models

Save all four delegate choices outside the repository at the path printed by `read-sheet.sh --path` (`~/.config/oh-my-orchestration/models.md`, or under an absolute `$XDG_CONFIG_HOME`). Reinstallation preserves this sheet. The [bundled policy](../my-orchestration/models.md) specifies starting efforts only. Never write local choices into the installation or project.

Every command below uses three shell variables. Set them at the start of each shell you run commands in, and keep every use inside double quotes so spaces or `$(...)` in a path never split or expand:

- `skills_root`: the parent of this skill's folder, assigned in single quotes (`skills_root='/path/to/skills'`).
- `tmp`: the working folder from step 1.
- `sheet`: the machine sheet path, captured with `sheet=$(sh "$skills_root/omo-setup/scripts/read-sheet.sh" --path)`.

## Steps

### 1. Detect available models

Check that Node.js is available before starting. If missing, explain that drafting, validation and writing require Node.js and stop without changing settings. Make a working folder with `tmp=$(mktemp -d)`. Call `orchestrator_capabilities`, or `acp-mcp-call orchestrator_capabilities '{}'` where the T3 tools are not exposed. A target is valid only when its provider instance can run a child task and lists the model. Save the result verbatim as JSON to `"$tmp/catalog.json"`.

### 2. Load current state and complete the catalog

Run `sh "$skills_root/omo-setup/scripts/read-sheet.sh" > "$tmp/current.md"` and record its exit code. On exit 0, `"$tmp/current.md"` holds the decoded sheet: its `# budget` line and role lines are the current choices. On exit 1 there is no sheet. Treat each role as unconfigured. On any other exit (2 usage, 3 decode error, 4 a directory, dangling symlink, FIFO, or unreadable file at the path), report its stderr and stop.

Keep the original snapshot and its exit code for step 5. For a saved or requested model missing from its provider's results, call `orchestrator_capabilities` with `search` set to its ID and merge matching results into the catalog. Offer only runnable targets. Never invent a replacement for an unavailable model.

### 3. Choose roles and budget

Show current choices and ask for any missing roles, including omissions in older partial sheets. Present available providers and model IDs grouped by role. Let the user keep or change existing selections.

- `architect`, `builder` and `visual` (code generation) accept a catalog target or an explicit `inherit-parent` / `auto` to use the current session. Raster images use the native tool.
- `reviewer` requires a concrete target supporting both `medium` and `xhigh` from a different family than the Builder. If no compatible pair is available, explain what is missing and stop without saving. Check against the actual author again at review time.

Ask for a budget. Show the previous budget if present. For explicit targets, `large` keeps the starting efforts, `medium` lowers them one step and `small` two steps, with a floor of `low`. Review effort follows risk.

Write the selected roles to `"$tmp/choices.md"`, one `role: providerInstanceId/modelId` or `role: alias` per line. Never put `choose` in this file. Set `budget` to the selected label and run:

```sh
node "$skills_root/omo-setup/scripts/omo-sheet.mjs" draft --budget "$budget" --catalog "$tmp/catalog.json" --current "$tmp/choices.md" > "$tmp/candidate.md"
```

Show all four effective roles, options and diagnostics. Resolve each `choose:` with the user. Re-draft after target or budget changes. Preserve manual effort choices when keeping the same budget and target unless the user requests a reset. Apply any confirmed effort edits to the candidate before validation.

### 4. Validate and confirm

Run `node "$skills_root/omo-setup/scripts/omo-sheet.mjs" check "$tmp/candidate.md" --catalog "$tmp/catalog.json"`. Resolve each problem and repeat until exit 0. Show all warnings and the final settings, including any changes from the saved sheet. Obtain confirmation before saving. Never set reviewer effort in the sheet.

### 5. Write the sheet

Capture `sheet=$(sh "$skills_root/omo-setup/scripts/read-sheet.sh" --path)`. Before writing, run `sh "$skills_root/omo-setup/scripts/read-sheet.sh" > "$tmp/recheck.md"` and compare with the snapshot last confirmed.

- Exit 0 means present, exit 1 means absent. On any other exit, report stderr and stop without writing.
- If presence changed or both snapshots exist and `cmp -s "$tmp/current.md" "$tmp/recheck.md"` reports a difference, show the change and ask whether to replace the latest version. Stop on comparison errors or rejection. After approval, use that latest snapshot and status as the new baseline and repeat this step, including the content comparison.
- Write only when the snapshot still matches.

To write, run this command. It stages beside the resolved destination and renames into place only after a complete write (so a failed write never truncates the existing sheet), keeps symlinks intact, and refuses non-regular files (directories, FIFOs, dangling symlinks) without opening them. Overwrite the whole file so re-runs stay idempotent.

```sh
node "$skills_root/omo-setup/scripts/omo-sheet.mjs" write "$tmp/candidate.md" "$sheet"
```

### 6. Confirm

Report success only after a successful write and read-back matching the candidate. Give the saved path and explain that new threads use it. If any step fails, report the error. Remove the temporary working folder on exit.

### 7. Offer a verification skill (optional)

Check whether the project has a way to drive the real app for proof (a `verify-*` skill or an existing harness). If not, offer once: "want a project-local verification skill, so agents can drive the app the way a user does and prove changes work? I can generate one with /omo-create-verification-skill." On yes, read `"$skills_root/omo-create-verification-skill/SKILL.md"` and follow it. Do not call the Skill tool for it, since that tool refuses a skill only the user may invoke. On no, move on.

### 8. Offer a formal verification skill (optional)

Check whether the project already has a formal verification skill (one that runs a model checker, a proof, or another verifier against the code). If not, offer once: "want a formal verification skill, so agents can prove a key property of your code holds in every case in scope, not only the cases tests reach? I can generate one with /omo-create-formal-verification-skill." On yes, read `"$skills_root/omo-create-formal-verification-skill/SKILL.md"` and follow it, again without the Skill tool. On no, move on.
