# Oh-My-Orchestration

A self-contained **Hub-and-Spoke Director with Lazy Leaves** for **T3 Code** and **Antigravity**. The bundle ships the Director (`omo:mode`), 24 principles, and 31 on-demand skills with zero hardcoded model assignments.

After [installation](#installation), run **`/omo:setup`** (`$omo:setup` in Codex) to [pick models for this machine](#pick-models-for-this-machine). Start each orchestrated task with **`/omo:mode`** (`$omo:mode` in Codex); the invocation stays active for that task's follow-ups.

## Architecture

### Risk-Based Routing

![Risk-Based Routing](./assets/auto-routing.png)

Routing gates, risk levels (`R0`–`R3`), fast path, playbooks, review/re-review closure, and safety limits are defined canonically in [`skills/omo-mode/SKILL.md`](./skills/omo-mode/SKILL.md).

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

Stage leaves live in [`skills/omo-mode/library/leaves.md`](./skills/omo-mode/library/leaves.md); every delegated child begins with [`skills/omo-mode/library/worker.md`](./skills/omo-mode/library/worker.md) and a 7-field [`BRIEF`](./templates/BRIEF.md) ([initial review](./templates/BRIEF.md#initial-review) · [re-review](./templates/BRIEF.md#re-review)).

## Run a leaf directly

Use `/omo:<name>` on slash-command hosts or `$omo:<name>` in Codex (folders use `omo-<name>` because `:` is invalid on Windows). Every skill is explicit-invocation only.

| Host (tested version) | Direct invocation | Worker delegation |
| --- | --- | --- |
| Claude Code 2.1.346 | `/omo:<name>` (`/omo-<name>` also works and appears in the command list). | The BRIEF lists `<skills-root>/omo-<name>/SKILL.md` and the worker reads it by path. |
| Codex CLI 0.177.3 | `$omo:<name>` only (`$omo-<name>` does not load). | Same as Claude Code. |
| Antigravity CLI 1.5.30 | `/omo:<name>` only (`/omo-<name>` is not registered). | Same as Claude Code. |

## Roles and policy links

| Role | Selection | Reference |
| --- | --- | --- |
| Director | Current session | [Roles & Routing](./skills/omo-mode/SKILL.md#1-roles-and-models) |
| Architect / Scout | `architect` | [Leaf routing](./skills/omo-mode/library/leaves.md) |
| Builder | `builder` | [Playbooks & Execution](./skills/omo-mode/SKILL.md#3-playbooks) |
| Visual | `visual` (code) / native tool (raster) | [Model policy](./skills/omo-mode/models.md) |
| Reviewer | `reviewer` (cross-family vs author) | [Review gate](./skills/omo-mode/SKILL.md#2-routing) · [Safety & Closure](./skills/omo-mode/SKILL.md#5-safety-and-limits) |

## Installation

```bash
git clone https://github.com/Leehyunbin0131/Oh-My-Orchestration.git
cd Oh-My-Orchestration
./install.sh          # Installs omo:mode, library, and 31 on-demand skills
./install.sh --help   # Target directories, T3CODE_HOME, and GEMINI_SKILLS_DIR
```

For a single project-local directory (e.g., Codex `.agents/skills/`):

```bash
GEMINI_SKILLS_DIR="/absolute/path/to/project/.agents/skills" ./install.sh
```

On upgrade, `install.sh` archives legacy `my-orchestration` alongside the skills directory; start a fresh session to use `omo:mode`.

### Pick models for this machine

Run `/omo:setup` (`$omo:setup` in Codex) in a T3 session with Node.js available. Setup queries `orchestrator_capabilities`, validates role/family/effort constraints via [`omo-sheet.mjs`](./skills/omo-setup/scripts/omo-sheet.mjs), and writes your machine-local sheet outside the repository (preserved across reinstalls). See [`skills/omo-setup/SKILL.md`](./skills/omo-setup/SKILL.md) and [`skills/omo-mode/models.md`](./skills/omo-mode/models.md).

## Customization & Verification

- **Swap models**: change the active Director session or rerun `/omo:setup` for delegates; per-thread chat overrides work without editing `SKILL.md`.
- **User-facing language**: edit Section 6 of [`skills/omo-mode/SKILL.md`](./skills/omo-mode/SKILL.md#6-operations-language--overrides).
- **Deterministic preflight, review packing, and optional Claude Code hooks**: [`omo-preflight.mjs`](./skills/omo-mode/scripts/omo-preflight.mjs) and [`omo-pack.mjs`](./skills/omo-mode/scripts/omo-pack.mjs) enforce `R0`–`R3` risk/scope gates (`exit 2`), detect project checks and cross-harness `verify-*` skills, and assemble compact review packets across all harnesses. For Claude Code runtime enforcement (`PreToolUse`/`PostToolUse`), see [`examples/claude-code-hooks/README.md`](./examples/claude-code-hooks/README.md).
- **Run repository contract, setup, and deterministic layer tests**:

```bash
node --test test/omo-contract.test.mjs skills/omo-setup/scripts/test/omo-sheet.test.mjs skills/omo-mode/scripts/test/*.test.mjs
```

## License

[MIT](./LICENSE). Bundled upstream work is credited in [`skills/omo-mode/library/NOTICE.md`](./skills/omo-mode/library/NOTICE.md).
