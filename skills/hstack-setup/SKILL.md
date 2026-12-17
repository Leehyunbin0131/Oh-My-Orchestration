---
name: hstack:setup
description: "Choose T3 providers, models and a reasoning budget for this machine. Run /hstack:setup on first use or to update the local delegate settings."
disable-model-invocation: true
---

# Set up hstack models

Save all four delegate choices outside the repository at `read-sheet.sh --path`. Never write local choices into the installation or project.

Set these shell variables in each shell and double-quote every expansion:

- `skills_root`: parent of this skill's folder, single-quoted (`skills_root='/path/to/skills'`).
- `tmp`: working folder from step 1.
- `sheet`: `sheet=$(sh "$skills_root/hstack-setup/scripts/read-sheet.sh" --path)`.

## Steps

### 1. Detect available models

Check that Node.js is available; if missing, explain that setup requires Node.js and stop without changing settings. Run `tmp=$(mktemp -d)`. Call `orchestrator_capabilities` (or `acp-mcp-call orchestrator_capabilities '{}'` where T3 tools are not exposed) and save the JSON verbatim to `"$tmp/catalog.json"`.

### 2. Load current state and complete the catalog

Run `sh "$skills_root/hstack-setup/scripts/read-sheet.sh" > "$tmp/current.md"` and record its exit code: `0` = current sheet (`# budget` and role lines), `1` = no sheet yet (treat roles as unconfigured), any other exit = report stderr and stop.

Keep the snapshot and exit code for step 5. For any saved or requested model missing from its provider's results, call `orchestrator_capabilities` with `search` set to its ID and merge matches into `"$tmp/catalog.json"`. Offer only runnable targets and never invent a replacement for an unavailable model.

### 3. Choose roles and budget

Show current choices and ask for any missing roles (including omissions in older partial sheets), letting the user keep or change selections. Present runnable providers and model IDs grouped by role; `architect`, `builder`, and code `visual` also accept `inherit-parent` or `auto` (raster images use the native tool). If no compatible cross-family reviewer supporting `medium` and `xhigh` exists, explain what is missing and stop without saving.

Ask for a budget (`large`, `medium`, or `small`; show the previous budget if present). Write the selected roles to `"$tmp/choices.md"`, one `role: providerInstanceId/modelId` or `role: alias` per line, set `budget`, and draft:

```sh
node "$skills_root/hstack-setup/scripts/hstack-sheet.mjs" draft --budget "$budget" --catalog "$tmp/catalog.json" --current "$tmp/choices.md" > "$tmp/candidate.md"
```

Show all four effective roles, options, and diagnostics from stderr, and resolve every `choose:`. Re-draft after target or budget changes. Preserve manual effort choices when keeping the same budget and target unless the user requests a reset; apply confirmed effort edits to `"$tmp/candidate.md"` before validation.

### 4. Validate and confirm

Run `node "$skills_root/hstack-setup/scripts/hstack-sheet.mjs" check "$tmp/candidate.md" --catalog "$tmp/catalog.json"` and resolve every problem until exit 0. Show all warnings and final settings (including diffs from the saved sheet) and obtain user confirmation before saving.

### 5. Write the sheet

Capture `sheet=$(sh "$skills_root/hstack-setup/scripts/read-sheet.sh" --path)` and recheck `sh "$skills_root/hstack-setup/scripts/read-sheet.sh" > "$tmp/recheck.md"`:

- Exit `0` = present, exit `1` = absent; on any other exit, report stderr and stop without writing.
- If presence changed, or both snapshots exist and `cmp -s "$tmp/current.md" "$tmp/recheck.md"` differs, show the change and ask whether to overwrite. Stop on error or rejection; on approval, adopt the new snapshot and repeat this check.
- Write only when the snapshot still matches:

```sh
node "$skills_root/hstack-setup/scripts/hstack-sheet.mjs" write "$tmp/candidate.md" "$sheet"
```

### 6. Confirm

Report success only after write exits 0 and a read-back matches `"$tmp/candidate.md"`. Show the saved path, note that new threads use it, and remove `"$tmp"` on exit.

### 7. Offer a verification skill (optional)

If the project lacks a `verify-*` skill or harness driving the real app, offer once: "want a project-local verification skill, so agents can drive the app the way a user does and prove changes work? I can generate one with /hstack:create-verification-skill." On yes, read `"$skills_root/hstack-create-verification-skill/SKILL.md"` and follow it (do not call the Skill tool, which refuses user-only skills).

### 8. Offer a formal verification skill (optional)

If the project lacks a formal verification skill (model checker, proof, or verifier), offer once: "want a formal verification skill, so agents can prove a key property of your code holds in every case in scope, not only the cases tests reach? I can generate one with /hstack:create-formal-verification-skill." On yes, read `"$skills_root/hstack-create-formal-verification-skill/SKILL.md"` and follow it without calling the Skill tool.
