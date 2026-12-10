# Oh-My-Orchestration

A self-contained **Hub-and-Spoke Director with Lazy Leaves** for **T3 Code** and **Antigravity**. Codex can invoke each of the 30 `omo-*` skills directly.

The Director routes each request through an entry gate and a Risk x Uncertainty check, opens only the gates it needs, delegates to specialized models across providers when isolation or independent review pays off, verifies results, and owns documentation and copy. Each child reads the common worker contract and two to four task-specific leaves when it starts. The bundle includes 24 principles and the resources used by the 30 skills.

> [!TIP]
> **한국어 실전 블로그 가이드**: AI 코딩 에이전트 오케스트레이션의 개요, 장단점, 도구 생태계 비교(T3 Code · Orca · Paseo · Herdr 등), 세부 설계 원칙과 도입 로드맵은 [`docs/ai-agent-orchestration-guide-ko.md`](./docs/ai-agent-orchestration-guide-ko.md)에서 자세히 확인할 수 있습니다. 직접 설정하기 어렵다면 이 저장소 링크(`https://github.com/Leehyunbin0131/Oh-My-Orchestration`)를 사용 중인 코딩 에이전트에게 그대로 전달해 스킬 적용을 요청하시기 바랍니다.

---

## Architecture

### Risk-Based Routing

![Risk-Based Routing](./assets/auto-routing.png)

| Step | Rule |
| :--- | :--- |
| **Entry gate** | Questions are answered directly. A micro edit (one value in one place) gets a `file:line` snippet and is applied only on request. Everything else is classified first. |
| **Classify** | Risk `R0`-`R3` (no behavior change, local, shared, irreversible or sensitive) x Uncertainty (`Known` or `Unknown`). A small `Known` `R0` change, or a small `Known` `R1` change with a test, takes the fast path: the Director edits and verifies it directly. |
| **Gates** | Scout, Design, Ask, and Review open only when triggered. Review strength follows risk and always comes from a model family different from the change's author. |
| **Playbooks** | Feature, Bug fix, Refactor, Docs & Chore, and Deliver. |
| **Executor** | Delegate only for context isolation, visual assets, or independent review. Docs and copy stay with the Director. |

The exact conditions live in [`SKILL.md`](./skills/my-orchestration/SKILL.md).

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

The Director loads stage guidance from the [leaf routing matrix](./skills/my-orchestration/library/leaves.md). Each handoff starts with the [worker contract](./skills/my-orchestration/library/worker.md) and absolute paths to the selected leaves. Children execute their assigned work and return command evidence. The Director reruns review evidence and syncs docs at verified milestones or PR closeout.

## Run a leaf directly

Use `/omo-<name>` on hosts with slash skill invocation or `$omo-<name>` in Codex. For example, `/omo-how` explains a subsystem and `$omo-blast-radius` checks how a change could affect its callers. Each leaf is configured for explicit invocation and can also be read by path in a Director handoff.

---

## Model Roster

The source of truth is [`models.md`](./skills/my-orchestration/models.md). Edit it to swap delegate models without touching the routing rules.

| Role | Provider | Model | Options | Scope |
| :--- | :--- | :--- | :--- | :--- |
| **Director / PM & Docs** | Active session provider | Current active session model | Session options | Routing, 7-field briefs, verification, fix-cycle cap, reporting, small direct edits that do not earn a delegate, and direct docs and copy (`docs/`, `README.md`, `CHANGELOG.md`, UI/i18n) |
| **Architect / Scout** | `claudeAgent` | `claude-opus-5-5` | `{"effort": "xhigh"}` | Read-only scouting, architecture blueprints, mid-flight design pivots |
| **Code Worker / Builder** | `claudeAgent` | `claude-opus-5-5` | `{"effort": "medium"}` | Large or parallel edits, worktree slices, failing-test-first fixes |
| **Visual / Asset Designer** | Native / `codex` | `image-generator` / `gpt-6.2-sol` | `--` / `{"reasoningEffort": "medium"}` | Raster art/icons/banners (`image-generator`); charts/SVG/GIF scripts (`gpt-6.2-sol`) |
| **Playtester / Senior Reviewer** | `codex` | `gpt-6.2-astra` | `{"reasoningEffort": "xhigh"}` for R2+, `"medium"` for R1 without a test | Read-only independent cross-provider playtesting & test-quality audit |

---

## Key Engineering Disciplines

- **7-Field `BRIEF`**: Every child starts with zero parent history, so each handoff carries `BRIEF FOR`, `ROLE`, `GOAL`, `CONTEXT`, `DONE WHEN` (an exit-0 command or objective checklist, never an opinion), `DO NOT`, and `RETURN`. See [`templates/BRIEF.md`](./templates/BRIEF.md).
- **Evidence Over Claims**: Completion is decided by `DONE WHEN` output and the Director's own check on the affected surface. Testable bugs get a failing regression test before the fix.
- **Reviewer Checklist**: The Reviewer audits code and test quality against empty/null and boundary inputs, concurrency, failing I/O, Unicode, auth, and blueprint drift, and reports only reproducible defects. The Director triages every finding before acting and asks you before a fix that would change the intent of a rule you set.
- **Circuit Breakers**: At most 3 fix cycles, then a hard stop with options. `.env*`, DB `migrations`, and CI/deploy configs need explicit approval. At most 6 unattended handoffs before checking in.
- **Worktree Hygiene**: One writer per overlapping path on the main checkout, `isolation: "worktree"` for large independent features, and at most 2-3 concurrent builders.
- **Language Separation**: Internal briefs, reports, and reviews stay in concise English; user-facing replies and docs default to natural Korean (customizable in `SKILL.md`).

---

## Installation

### Global Install

```bash
git clone https://github.com/Leehyunbin0131/Oh-My-Orchestration.git
cd Oh-My-Orchestration

./install.sh  # Director, library, and all 30 omo-* skills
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
```

---

## Repository Layout

```text
Oh-My-Orchestration/
├── README.md
├── LICENSE
├── install.sh                          # Installs the Director, library, and omo-* skills
├── assets/
│   ├── auto-routing.png
│   ├── dynamic-routing.png
│   └── src/
│       └── auto-routing.py             # Pillow generator for auto-routing.png
├── docs/
│   └── ai-agent-orchestration-guide-ko.md  # Deep-dive Korean blog guide (overview, tools, architecture)
├── examples/
│   └── claude-code-subagents/          # Starter read-only subagent definitions for Claude Code
│       ├── scout-readonly.md
│       └── reviewer-readonly.md
├── skills/
│   ├── my-orchestration/
│   │   ├── SKILL.md                    # Director routing, playbooks, BRIEF, and safety rules
│   │   ├── models.md                   # Delegate model sheet (provider, model, options per role)
│   │   └── library/                    # Worker contract, leaf routing, 24 principles, and MIT notices
│   └── omo-<name>/                    # 30 on-demand skills with their resources
└── templates/
    └── BRIEF.md                        # Reusable 7-field handoff brief templates by role
```

---

## Customization

- **Swap models/providers**. Select a session model to change the Director. To change a delegate, edit [`models.md`](./skills/my-orchestration/models.md) and reinstall.
- **Change user-facing language**: Edit Section 6 (`Operations, Language & Overrides`) in `SKILL.md` if you prefer English or another language for user replies and documentation.
- **Per-thread overrides**: Simply tell the Director in chat (e.g., *"treat this as R2"* or *"use `xhigh` for the builder"*); per-thread overrides work without modifying `SKILL.md`.

## License

[MIT](./LICENSE). Bundled upstream work is credited in the [library notice](./skills/my-orchestration/library/NOTICE.md).
