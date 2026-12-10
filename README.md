# Oh-My-Orchestration

A self-contained **Hub-and-Spoke Director with Lazy Leaves** for **T3 Code** and **Antigravity**. Codex can invoke each of the 30 `omo-*` skills directly.

The Director classifies requests across four tiers, delegates to specialized models across providers, verifies results, and owns documentation and copy. Each child reads the common worker contract and two to four task-specific leaves when it starts. The bundle includes 24 principles and the resources used by the 30 skills.

> [!TIP]
> **한국어 실전 블로그 가이드**: AI 코딩 에이전트 오케스트레이션의 개요, 장단점, 도구 생태계 비교(T3 Code · Orca · Paseo · Herdr 등), 세부 설계 원칙과 도입 로드맵은 [`docs/ai-agent-orchestration-guide-ko.md`](./docs/ai-agent-orchestration-guide-ko.md)에서 자세히 확인할 수 있습니다. 직접 설정하기 어렵다면 이 저장소 링크(`https://github.com/Leehyunbin0131/Oh-My-Orchestration`)를 사용 중인 코딩 에이전트에게 그대로 전달해 스킬 적용을 요청하시기 바랍니다.

---

## Architecture

### 4-Tier Auto-Routing

![4-Tier Auto-Routing](./assets/auto-routing.png)

### Hub-and-Spoke Dynamic Routing

```mermaid
flowchart TD
  Director["Director / PM & Docs<br/>Current active session model"]
  Director <-->|Brief and evidence| Scout["Architect / Scout"]
  Director <-->|Brief and evidence| Builder["Builder"]
  Director <-->|Brief and evidence| Visual["Visual / Asset"]
  Director <-->|Brief and evidence| Reviewer["Reviewer"]
  Director -->|Re-evaluate| Result{Verification}
  Result -->|Pass| Done["Sync docs and report"]
  Result -->|Fix cycle 1–3| Director
  Result -->|Blocker after cycle 3| Stop["Report blocker and options"]
```

The Director loads stage guidance from the [leaf routing matrix](./skills/my-orchestration/SKILL.md#7-lazy-leaf-routing). Each handoff starts with the [worker contract](./skills/my-orchestration/library/worker.md) and absolute paths to the selected leaves. Children execute their assigned work and return command evidence. The Director reruns review evidence and syncs docs at verified milestones or PR closeout.

## Run a leaf directly

Use `/omo-<name>` on hosts with slash skill invocation or `$omo-<name>` in Codex. For example, `/omo-how` explains a subsystem and `$omo-blast-radius` checks how a change could affect its callers. Each leaf is configured for explicit invocation and can also be read by path in a Director handoff.

---

## Model Roster

| Role | Provider | Model | Options | Scope |
| :--- | :--- | :--- | :--- | :--- |
| **Director / PM & Docs** | Active session provider | Current active session model | Session options | Routing, 7-field briefs, verification, fix-cycle cap, reporting, and direct docs and copy (`docs/`, `README.md`, `CHANGELOG.md`, UI/i18n) |
| **Architect / Scout** | `claudeAgent` | `claude-opus-5-5` | `{"effort": "xhigh"}` | Read-only scouting, architecture blueprints, mid-flight design pivots |
| **Code Worker / Builder** | `claudeAgent` | `claude-opus-5-5` | `{"effort": "medium"}` | Tier 2 edits, Tier 3 parallel/worktree slices, failing-test-first fixes |
| **Visual / Asset Designer** | Native / `codex` | `image-generator` / `gpt-6.2-sol` | `--` / `{"reasoningEffort": "medium"}` | Raster art/icons/banners (`image-generator`); charts/SVG/GIF scripts (`gpt-6.2-sol`) |
| **Playtester / Senior Reviewer** | `codex` | `gpt-6.2-astra` | `{"reasoningEffort": "xhigh"}` | Read-only independent cross-provider playtesting & test-quality audit |

Use a Reviewer from a different model family than the Builder, including when overriding either role.

---

## Key Engineering Disciplines

- **Mandatory 7-Field Handoff `BRIEF`**: Every child delegate starts with zero parent history. All briefs specify `BRIEF FOR`, `ROLE`, `GOAL`, `CONTEXT`, `DONE WHEN` (an executable exit-0 command or objective checklist — never an opinion), `DO NOT`, and `RETURN`. See [`templates/BRIEF.md`](./templates/BRIEF.md).
- **Direct PM Docs**. The Director owns user-facing documentation and copy. For documentation guidelines, see the optional [`write-docs` skill](./skills/write-docs/SKILL.md).
- **Failing Test First**: When fixing testable bugs or `[Critical]`/`[Major]` review findings, builders write a failing regression test reproducing the issue *before* writing the fix.
- **Evidence-Based Playtester Checklist**: `GPT 6.2 Astra` audits both **code and test quality** against empty/null inputs, huge boundaries, concurrency/race conditions, slow/failing I/O, Unicode/non-ASCII strings, auth/permission edge cases, and blueprint drift — reporting only reproducible defects or concrete test gaps (or `No issues found` when clean).
- **Hard Circuit Breakers**:
  - **Max 3 Error-Fix Cycles** (`1/3 Targeted Fix` -> `2/3 Root-Cause Pivot` -> `3/3 Final Controlled Attempt` -> **Hard Stop & Human Escalation**).
  - **Sensitive-File Lock**: `.env*`, DB `migrations`, and CI/deploy configs cannot be edited without explicit human approval.
  - **Autonomous Handoff Cap**: Max 6 unattended `delegate_task` handoffs (one Scout -> Design -> Build -> Review pass plus one fix round) before checking in with the user.
- **Explicit Tier Boundaries**: Tier 2 covers 1–2 files in one module with a known cause. Work that needs 3+ files, crosses modules, changes an interface, or has an unknown root cause goes to Tier 3. A scout can de-escalate Tier 3 to Tier 2, a failed Tier 2 check counts as fix cycle 1, and every Tier 3 production-code change gets an independent cross-family review.
- **Worktree & Resource Hygiene**: At most 1 writer on the main checkout for overlapping paths; use `isolation: "worktree"` for large independent parallel features and keep concurrent builders lean (<= 2–3) to avoid MCP/RAM bloat.
- **Language Separation**: All internal briefs, blueprints, reports, and reviews stay strictly in concise English for token efficiency and technical precision; user-facing replies and docs default to natural Korean (easily customizable in `SKILL.md`).

---

## Optional Companion Skill: `write-docs`

[`skills/write-docs/SKILL.md`](./skills/write-docs/SKILL.md) is bundled as an **opt-in** skill decoupled from `my-orchestration`. It defines a safe documentation workflow (`Draft or Revise -> [Optional Polish] -> Format`) for standalone or orchestrated docs tasks:

1. **Formal Korean Register, Precision & Revision Preservation**: Enforces formal vocabulary and endings (forbidding colloquialisms, anthropomorphism, and classroom metaphors in place of domain terms), introduces beginner concepts in `term -> 1-sentence definition -> real numeric/code example` order, caps bolding to key terms/values, and preserves existing headings/tone during revisions (flagging growth `>= 1.5x` pre-edit length).
2. **Strict Opt-In Korean Polishing (`humanize-korean`)**: Never runs without an explicit user request (agents may suggest scanning if translationese is observed); when requested, pairs with [`epoko77-ai/im-not-ai`](https://github.com/epoko77-ai/im-not-ai) using `--genre report`, conservative intensity, and locked identifiers/numbers/headings.
3. **Final Markdown Formatting (`make-md`, Always Last for Markdown)**: Applies an installed `make-md` skill (CommonMark 0.31.2) *after* the last prose edit on Markdown deliverables only (preserving native formats for JSON/i18n/presentations), with a built-in CommonMark fallback.

---

## Installation

### Global Install

```bash
git clone https://github.com/Leehyunbin0131/Oh-My-Orchestration.git
cd Oh-My-Orchestration

./install.sh              # Director, library, and all 30 omo-* skills
./install.sh --with-docs  # Core bundle and optional write-docs (alias: --all)
./install.sh --docs-only  # Optional write-docs only
```

The installer finds existing T3 Code Antigravity profiles and installs into each profile's skills directory. It also installs into the Claude Code and Codex skills directories.

```text
~/.t3/userdata/providers/antigravity/*/config/skills/
~/.claude/skills/
~/.codex/skills/
```

Set `T3CODE_HOME` if T3 Code uses a custom home directory. If no Antigravity profile exists, the installer still installs into the Claude Code and Codex directories.

### Project-Local Install

Set `GEMINI_SKILLS_DIR` to install into one directory. For a Codex project-local install, point it to the project's `.agents/skills/` directory.

```bash
GEMINI_SKILLS_DIR="/absolute/path/to/project/.agents/skills" ./install.sh
# Include the optional documentation skill with --with-docs.
```

---

## Repository Layout

```text
Oh-My-Orchestration/
├── README.md
├── LICENSE
├── install.sh                          # Installs the core bundle and optional write-docs
├── assets/
│   ├── auto-routing.png
│   └── dynamic-routing.png
├── docs/
│   └── ai-agent-orchestration-guide-ko.md  # Deep-dive Korean blog guide (overview, tools, architecture)
├── examples/
│   └── claude-code-subagents/          # Starter read-only subagent definitions for Claude Code
│       ├── scout-readonly.md
│       └── reviewer-readonly.md
├── skills/
│   ├── my-orchestration/
│   │   ├── SKILL.md                    # Director, routing matrix, and principle index
│   │   └── library/                    # Worker contract, 24 principles, and MIT notices
│   ├── omo-<name>/                    # 30 on-demand skills with their resources
│   └── write-docs/
│       └── SKILL.md                    # Optional decoupled documentation workflow skill
└── templates/
    └── BRIEF.md                        # Reusable 7-field handoff brief templates by role
```

---

## Customization

- **Swap models/providers**. Select a session model to change the Director. To change a delegate, edit the [roster](./skills/my-orchestration/SKILL.md#1-roster-exact-ids--options).
- **Customize documentation style**: Edit [`skills/write-docs/SKILL.md`](./skills/write-docs/SKILL.md) independently without touching orchestration rules.
- **Change user-facing language**: Edit Section 6 (`Operations, Language & Overrides`) in `SKILL.md` if you prefer English or another language for user replies and documentation.
- **Per-thread overrides**: Simply tell the Director in chat (e.g., *"use Tier 3 for this"* or *"use `xhigh` for the builder"*); per-thread overrides work without modifying `SKILL.md`.

## License

[MIT](./LICENSE). Bundled upstream work is credited in the [library notice](./skills/my-orchestration/library/NOTICE.md).
