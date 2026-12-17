# Claude Code Runtime Hook Templates (`PreToolUse` / `PostToolUse`)

신뢰의 역피라미드(Inverted Pyramid of Trust) 원칙에 따라 `skills/hstack-mode/SKILL.md`의 핵심 가드레일을 프롬프트 산문이 아닌 **런타임 훅 코드**로 강제하는 선택형 템플릿입니다. 외부 의존성 없는 순수 Node.js ESM(`.mjs`)으로 작성되어 프로젝트에 복사한 뒤 즉시 동작합니다.

## 제공 파일

- [`pre-edit-guard.mjs`](./pre-edit-guard.mjs) (`PreToolUse`, 필수 권장)
  - **R3 Sensitive-File Lock (`exit 2`)**: `.env*`, DB 마이그레이션(`migrations/`, `*.sql`), CI/CD 워크플로우(`.github/workflows/` 등), `Dockerfile`/`terraform/`/`deploy/` 및 개인 키 파일에 대한 `Write`/`Edit`/`MultiEdit`/`NotebookEdit` 및 쓰기성 `Bash` 명령·파괴적 git 명령(`git push --force`, `git reset --hard`)을 실행 전에 차단합니다.
  - **읽기 전용 역할 쓰기 차단 (`exit 2`)**: `HSTACK_ROLE=reviewer|scout|architect|readonly` 또는 `HSTACK_READONLY=1` 세션에서 모든 쓰기 도구 및 변경성 `Bash` 명령을 차단합니다.
  - **대형 파일 통독 가드 (`exit 2`)**: `SKILL.md` 규칙에 따라 `400`줄 초과 파일을 `offset`/`limit` 없이 `Read`로 통독하려는 호출을 차단하고 `Grep` + 범위 읽기를 안내합니다.
- [`post-edit-check.mjs`](./post-edit-check.mjs) (`PostToolUse`, 선택)
  - 편집 직후 변경 파일에 대해 빠른 증분 검사(`biome check`, `node --check`, `tsc --noEmit`, `ruff check`/`py_compile`, `bash -n`)를 실행합니다.
  - 정상 시 출력 없음(`0바이트`, `exit 0`), 오류가 있을 때만 요약된 진단을 `stderr`로 출력(`exit 2`)합니다.
- [`settings.example.json`](./settings.example.json): `.claude/settings.json`에 복사해 사용할 훅 설정 예시.

## 적용 방법 (Claude Code)

1. 훅 스크립트를 대상 프로젝트의 `.claude/hooks/`(또는 `~/.claude/hooks/`)로 복사합니다.

```bash
mkdir -p .claude/hooks
cp examples/claude-code-hooks/pre-edit-guard.mjs .claude/hooks/
cp examples/claude-code-hooks/post-edit-check.mjs .claude/hooks/   # 선택
chmod +x .claude/hooks/pre-edit-guard.mjs .claude/hooks/post-edit-check.mjs
```

2. [`settings.example.json`](./settings.example.json)의 `hooks` 블록을 `.claude/settings.json`에 병합합니다. `PostToolUse`가 필요 없다면 `PreToolUse` 블록만 남겨도 됩니다.

## 환경 변수

| 변수 | 기본값 | 설명 |
| --- | --- | --- |
| `HSTACK_APPROVE_R3` | 미설정 | 사용자가 명시적으로 승인한 R3 민감 파일 작업에 한해 `1`로 설정해 차단 해제 |
| `HSTACK_ROLE` | 미설정 | `reviewer`, `scout`, `architect`, `readonly` 설정 시 모든 쓰기 도구·변경성 Bash 차단 |
| `HSTACK_READONLY` | 미설정 | `1` 설정 시 읽기 전용 잠금 강제 |
| `HSTACK_MAX_UNBOUNDED_READ_LINES` | `400` | `offset`/`limit` 없는 `Read` 허용 최대 줄 수 |
| `HSTACK_POST_EDIT_CMD` | 미설정 | `post-edit-check.mjs`에서 자동 감지 대신 실행할 사용자 명령 (`{file}` 치환 지원) |

이름 변경 전의 `OMO_*` 변수도 같은 이름의 `HSTACK_*` 변수가 없을 때 계속 적용됩니다.

## Codex · Antigravity · 비-훅 환경 호환성

런타임 도구 훅(`PreToolUse` / `PostToolUse`)이 없는 **Codex CLI, Antigravity, 기타 하네스**에서는 `skills/hstack-mode/scripts/`의 Phase 1 결정론적 CLI가 동일한 규칙을 코드 레벨로 보장합니다.

- 작업 시작: [`hstack-preflight.mjs`](../../skills/hstack-mode/scripts/hstack-preflight.mjs) — R3 민감 파일 감지 시 `risk=R3, approval_required=true` 플래그 반환 및 `exit 2` 차단
- 리뷰 직전: [`hstack-pack.mjs`](../../skills/hstack-mode/scripts/hstack-pack.mjs) — 미승인 R3 수정 또는 `--allow` 범위 이탈 시 리뷰어 토큰 소모 전 `exit 2` 차단 및 자동 검증 배치·Compact Review Packet 조립
