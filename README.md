# Oh-My-Orchestration

A self-contained **Hub-and-Spoke Director with Lazy Leaves** for **T3 Code** and **Antigravity**.

Once invoked, the Director routes the task through an entry gate and a Risk x Uncertainty check, opens only the gates it needs, delegates to specialized models across providers when isolation or independent review pays off, verifies results, and owns documentation and copy. Each child reads the common worker contract and only the task-specific leaves its assignment needs when it starts. The bundle includes 24 principles and the resources used by the 31 skills.

---

After [installation](#installation), run **`/omo:setup`** (`$omo:setup` in Codex) to [choose models on this machine](#pick-models-for-this-machine). The repository ships no model assignments.

To use the Director, start the task with **`/omo:mode`** in Claude Code or Antigravity, or select **`$omo:mode`** in Codex. The Director requires a direct invocation for each new task and stays active for that task's follow-ups.

## Architecture

### Risk-Based Routing

![Risk-Based Routing](./assets/auto-routing.png)

| Step | Rule |
| :--- | :--- |
| **Entry gate** | Questions are answered directly. A micro edit (one value in one place) gets a `file:line` snippet and is applied only on request. Everything else is classified first. |
| **Classify** | Record risk (`R0` unchanged, `R1` local, `R2` shared, `R3` irreversible or sensitive) and uncertainty (`Known` or `Unknown`). Updating a single role's model ID and its documentation stays R1 if the effect is local and policy stays intact. |
| **Fast path** | The Director can directly edit a Known R0 or tested R1 change that needs one file, one check and no delegation. A qualifying test fails before the change and passes afterward. |
| **Gates** | Scout, Design and Ask open only when triggered. After verification the Director checks the actual impact again. R0 and tested R1 skip initial review even outside the fast path. Other changes require a reviewer from a different model family than the author. |
| **Playbooks** | Feature, Bug fix, Refactor and Docs & Chore share the same verification, review and completion criteria before delivery. |
| **Executor** | Delegate only for context isolation, visual assets, or independent review. Docs and copy stay with the Director. |

The exact conditions live in [`SKILL.md`](./skills/omo-mode/SKILL.md).

### Hub-and-Spoke Dynamic Routing

```mermaid
flowchart TD
  Director["Director / PM & Docs<br/>Current active session model"]
  Director <-->|Brief and evidence| Scout["Architect / Scout"]
  Director <-->|Brief and evidence| Builder["Builder"]
  Director <-->|Brief and evidence| Visual["Visual / Asset"]
  Director <-->|Brief and evidence| Reviewer["Reviewer"]
  Director -->|Re-evaluate| Result{Verification}
  Result -->|Required checks and reviews passed| Done["Sync docs and report"]
  Result -->|Failure or blocker: fix and rerun the checks| Director
  Result -->|No viable approach left| Stop["Report evidence, open issues and options"]
  Result -->|Required check unavailable| Pending["Report incomplete work"]
```

The Director loads stage guidance from the [leaf routing matrix](./skills/omo-mode/library/leaves.md). Each handoff starts with the [worker contract](./skills/omo-mode/library/worker.md) and absolute paths to the selected leaves. Builders report affected callers, observable changes, preserved behavior, commands, results and gaps. The Director independently verifies the affected behavior and syncs docs at verified milestones or PR closeout.

## Run a leaf directly

Use `/omo:<name>` on hosts with slash skill invocation or `$omo:<name>` in Codex. For example, `/omo:how` explains a subsystem and `$omo:blast-radius` checks how a change could affect its callers. Each leaf is configured for explicit invocation and can also be read by path in a Director handoff.

Each `SKILL.md` registers `name: omo:<name>`, while its folder stays `omo-<name>` because `:` is not a valid path character on Windows. In T3 Code, use the form for the thread's provider.

| Host (tested version) | Direct invocation | Worker delegation |
| --- | --- | --- |
| Claude Code 2.1.346 | `/omo:<name>`. The folder name `/omo-<name>` also works and is what the command list shows. | The BRIEF lists `<skills-root>/omo-<name>/SKILL.md` and the worker reads it by path. An `omo:<name>` reference inside a leaf resolves to the same folder. |
| Codex CLI 0.177.3 | `$omo:<name>` only. `$omo-<name>` does not load the skill. | Same as Claude Code. |
| Antigravity CLI 1.5.30 | `/omo:<name>` only. `/omo-<name>` is not registered. | Same as Claude Code. |

---

## Roles and local settings

| Role | Selection | Responsibility |
| --- | --- | --- |
| Director | Current session | Routing, verification, documentation and small edits |
| Architect / Scout | `architect` | Read-only exploration and design |
| Builder | `builder` | Implementation, fixes and regression tests |
| Visual | `visual` for code, native tool for raster images | Charts, diagrams and assets |
| Reviewer | `reviewer` in a different family from the author | Read-only diff-first review (`medium` for untested R1 and standard R2, `high` for security/auth/data-loss R2, `xhigh` for R3; `low` for scoped blocker re-review) |

---

## Key Engineering Disciplines

- **7-Field `BRIEF`**: Every child starts with zero parent history, so each handoff carries `BRIEF FOR`, `ROLE`, `GOAL`, `CONTEXT`, `DONE WHEN` (an exit-0 command or objective checklist, never an opinion), `DO NOT`, and `RETURN`. See [`templates/BRIEF.md`](./templates/BRIEF.md).
- **Evidence Over Claims**: The Director checks `DONE WHEN` on the affected surface. Keep regression tests for testable fixes and required paths in the delivered suite. Show the intended failure and the final pass. Manual runs and temporary probes supplement automated coverage.
- **[Initial review](./templates/BRIEF.md#initial-review)** checks the requested flow, invariants, failure paths and retained assertions. The Director reproduces findings, asks before changing the intent of a user rule and records evidence for severity changes, deferrals and rejections. Critical and Major findings block delivery, including rare data loss and failed acceptance criteria such as missing required tests.
- **[Re-review](./templates/BRIEF.md#re-review)** requires a fresh independent reviewer for blocker fixes and new risks that trigger review. Each fixed blocker stays open until the reviewer reruns the original repro and applicable regression tests and records a verified resolution for that ID. This includes test-only fixes. Verified minor edits alone need no re-review.
- **Evidence-Driven Fix Loop**: No fixed round cap. Each fix reruns the original repro and affected checks against an exit condition that is never relaxed. Attempts that did not help are reverted, two failures on one premise trigger a direct test of that premise, and a dead end stops with evidence and options.
- **Circuit Breakers**: `.env*`, DB `migrations`, and CI/deploy configs need explicit approval. At most 6 unattended handoffs before checking in.
- **Worktree Hygiene**: One writer per overlapping path on the main checkout, `isolation: "worktree"` for large independent features, and at most 2-3 concurrent builders.
- **Language Separation**: Internal briefs, reports, and reviews stay in concise English; user-facing replies and docs default to natural Korean (customizable in `SKILL.md`).

---

## Installation

### Global Install

```bash
git clone https://github.com/Leehyunbin0131/Oh-My-Orchestration.git
cd Oh-My-Orchestration

./install.sh  # omo:mode, its library, and 31 on-demand skills
```

The installer finds existing T3 Code Antigravity profiles and installs into each profile's skills directory. It also installs into the Claude Code and Codex skills directories.

```text
~/.t3/userdata/providers/antigravity/*/config/skills/
~/.claude/skills/
~/.codex/skills/
```

Set `T3CODE_HOME` if T3 Code uses a custom home directory. If no Antigravity profile exists, the installer still installs into the Claude Code and Codex directories.

On upgrade, the installer archives the previous Director folder alongside the skills directory. Start a fresh session to use `omo:mode`.

### Project-Local Install

Set `GEMINI_SKILLS_DIR` to install into one directory. For a Codex project-local install, point it to the project's `.agents/skills/` directory.

```bash
GEMINI_SKILLS_DIR="/absolute/path/to/project/.agents/skills" ./install.sh
```

### Pick models for this machine

1. In a T3 session with Node.js available, run `/omo:setup` or `$omo:setup` in Codex. Select from the providers and models available for delegation. Architect, Builder and code-based Visual can explicitly inherit the session model. The reviewer needs both `medium` and `xhigh` and must be independent of the author.
2. Choose a budget. For explicitly selected models, `large` keeps the [starting efforts](./skills/omo-mode/models.md), `medium` lowers them one step and `small` two, down to `low`. Reviewer effort follows risk.
3. Confirm all four selections. Setup validates them and writes `~/.config/oh-my-orchestration/models.md` (under `$XDG_CONFIG_HOME` when absolute). New threads use the saved choices. A per-thread request takes precedence.

Reinstalling leaves the local file intact. If you have an older partial file, run setup again to fill in missing roles. Until a required role is configured, the Director asks for setup before delegation. Tasks handled directly do not require setup.

---

## Repository Layout

```text
Oh-My-Orchestration/
├── README.md
├── LICENSE
├── install.sh                          # Installs the Director, library, and omo:<name> skills
├── assets/
│   ├── auto-routing.png
│   └── src/
│       └── auto-routing.py             # Pillow generator for auto-routing.png
├── examples/
│   └── claude-code-subagents/          # Starter read-only subagent definitions for Claude Code
│       ├── scout-readonly.md
│       └── reviewer-readonly.md
├── skills/
│   ├── omo-mode/
│   │   ├── SKILL.md                    # Director routing, playbooks, BRIEF, and safety rules
│   │   ├── models.md                   # Role selection rules and starting efforts
│   │   └── library/                    # Worker contract, leaf routing, 24 principles, and MIT notices
│   └── omo-<name>/                    # 31 on-demand skills with their resources
└── templates/
    └── BRIEF.md                        # Reusable 7-field handoff brief templates by role
```

---

## Customization

- **Swap models/providers** by changing the active session for the Director or rerunning `/omo:setup` for delegates.
- **Change user-facing language**: Edit Section 6 (`Operations, Language & Overrides`) in `SKILL.md` if you prefer English or another language for user replies and documentation.
- **Per-thread overrides**: Simply tell the Director in chat (e.g., *"treat this as R2"* or *"use `xhigh` for the builder"*); per-thread overrides work without modifying `SKILL.md`.

## License

[MIT](./LICENSE). Bundled upstream work is credited in the [library notice](./skills/omo-mode/library/NOTICE.md).
