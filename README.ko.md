# hstack

[English](./README.md) · **한국어**

> *"AI 시대의 개발자는 코더가 아니라 에이전트 시스템을 설계하는 관리자다"*

AI로 코딩할 때 진짜 어려운 건 코드를 짜게 만드는 게 아니라, **그 결과를 믿을 수 있게 만드는 것**입니다. 에이전트 하나만 두면 빌드만 통과해도 "수정 완료"를 외치고, 반대로 매번 멀티에이전트를 줄줄이 띄우면 콜드스타트 워커들이 같은 파일을 반복해서 읽으며 토큰만 태우게 됩니다.

**hstack**은 이 두 문제를 동시에 풀려는 시도입니다. 단순한 오케스트레이션 스킬을 넘어, [Lauren Tan(`@poteto`)](https://github.com/cursor/plugins/tree/main/pstack)이 강조하는 **검증 가능한 에이전트(Verifiable Agents)**, 실제 표면에서의 증명, 그리고 **신뢰의 역피라미드(Inverted Pyramid of Trust)** 철학을 **T3 Code**, **Antigravity**, **Claude Code**, **Codex CLI** 어디서든 쓸 수 있는 자급자족 번들로 녹여냈습니다. 동시에 멀티에이전트 특유의 비용 낭비를 덜어내 **토큰 소모를 싱글 모델 수준으로 유지하는 것**을 끝까지 지켰습니다.

- **에이전트의 자기보고를 믿지 않고, 실제로 증명합니다.** 타입체크나 빌드 통과는 런타임·UI 동작의 증거가 아닙니다. 실제 표면 검증, 프로젝트 로컬 검증 하네스, 테스트로 닿지 않는 영역의 형식 검증, 그리고 **다른 모델 패밀리**의 독립 리뷰로 결과를 닫습니다.
- **코드가 할 수 있는 일을 프롬프트에 맡기지 않습니다.** `.env`·마이그레이션·CI 수정 차단, 변경 범위 확인, 테스트 실행, 리뷰용 diff·호출부 정리처럼 결정론적으로 처리할 수 있는 일은 LLM 토큰을 쓰지 않는 로컬 스크립트와 훅으로 내렸습니다. 반복되는 실수는 마크다운 문장을 늘리는 대신 아키텍처·타입·린트·테스트로 승격합니다.
- **싱글 모델 수준의 토큰 비용을 지킵니다.** 엄격한 검증이 곧 멀티에이전트 토큰 세금을 뜻해서는 안 됩니다. 작고 응집된 작업은 현재 세션에서 바로 끝내고, 기계적인 준비 작업은 모델 바깥에서 처리하며, 격리된 워커와 교차 패밀리 리뷰어는 정말 값을 할 때만 띄웁니다.

![토큰 소모 비교: 싱글 모델 vs. 기존 오케스트레이션 vs. hstack](./assets/token-comparison-ko.svg)

하드코딩된 모델도, 외부 런타임 의존성도 없습니다. 사용자가 직접 호출할 때만 조용히 동작합니다.

---

## 설치

```bash
git clone https://github.com/Leehyunbin0131/hstack.git
cd hstack
./install.sh
```

`install.sh`는 `hstack:mode`와 31개 온디맨드 스킬을 Claude Code(`~/.claude/skills/`), Codex CLI(`~/.codex/skills/`), 감지된 T3 Code Antigravity 프로필에 설치합니다.

<details>
<summary>호스트별 호출 방법 및 단일 경로 설치</summary>

모든 스킬은 명시 호출 전용입니다. Windows 경로 제한 때문에 폴더명은 `hstack-<name>`을 유지하고, 등록된 스킬 이름은 `hstack:<name>`을 씁니다.

| 호스트 (검증 버전) | 호출 방법 |
| --- | --- |
| **Claude Code** `2.1.346` | `/hstack:<name>` (`/hstack-<name>`도 동작) |
| **Codex CLI** `0.177.3` | `$hstack:<name>`만 지원 |
| **Antigravity CLI** `1.5.30` | `/hstack:<name>`만 지원 |

특정 프로젝트 로컬 디렉터리 하나에만 설치하려면(예: Codex `.agents/skills/`):

```bash
GEMINI_SKILLS_DIR="/absolute/path/to/project/.agents/skills" ./install.sh
```

T3 `/` 메뉴 등에 표시되는 스킬 설명을 한국어 한 문장으로 설치하려면(기본값은 영어 `--lang en`):

```bash
./install.sh --lang ko
```

`T3CODE_HOME` 및 업그레이드 옵션은 `./install.sh --help`로 확인할 수 있습니다(구버전 `omo-*`·`my-orchestration` 스킬은 스킬 디렉터리 옆 `hstack-legacy.*`로 자동 아카이브됩니다). 기존 `~/.config/oh-my-orchestration/models.md`는 수정하지 않으며, `/hstack:setup`으로 새 설정을 저장하기 전까지 계속 읽습니다.

</details>

## 시작하기

두 단계면 끝납니다.

1. **`/hstack:setup`**(Codex: **`$hstack:setup`**)을 실행해 이 머신에서 역할별로 쓸 모델을 고릅니다. 설정은 저장소 바깥에 저장되어 재설치해도 유지됩니다.
2. 본격적인 엔지니어링 작업을 시작할 때 **`/hstack:mode`**(Codex: **`$hstack:mode`**)를 붙입니다.

그게 전부입니다. 위임 없이 현재 세션 안에서 끝나는 작업은 setup 없이도 바로 쓸 수 있습니다.

---

## 사용법

작업을 시작할 때 `/hstack:mode`를 붙이면 그 작업과 후속 턴에만 유지되고, 새 작업으로 넘어가면 자동으로 꺼집니다. 일반 대화를 가로채지 않습니다.

```text
/hstack:mode 자동완성 팝업이 Ctrl+C를 눌러도 닫히지 않아. 먼저 재현하고 근본 원인을 고친 뒤 회귀 테스트까지 남겨서 검증해 줘.
```

```text
/hstack:mode packages/tui와 packages/coding-agent의 설정 저장·리로드 경로를 리팩터링해서 리로드 오류가 조용히 삼켜지지 않게 해 줘.
```

특정 규율 하나만 필요할 때는 개별 스킬을 바로 호출하면 됩니다.

```text
/hstack:blast-radius 이번 스키마 변경이 diff 바깥에서 깨뜨릴 수 있는 지점을 찾고 실제 실행으로 안전성을 증명해 줘.
```

```text
/hstack:interrogate 이 브랜치를 리뷰하고 실제로 재현되는 결함만 보고해 줘.
```

```text
/hstack:correct 리뷰에서 오류 삼킴 결함이 자꾸 나와. 프롬프트 문장 추가 말고 린트나 테스트 규칙으로 승격해 줘.
```

<details>
<summary>더 많은 프롬프트 예시</summary>

```text
버그 수정:          /hstack:mode 값을 편집했다가 원래대로 되돌렸을 때 stale 상태가 남는 문제를 실패 테스트부터 작성해 고치고 검증해 줘.
기능 구현:          /hstack:mode export CLI에 --format json 옵션을 경계값 검증과 테스트 포함해 추가해 줘.
민감 파일 변경:     /hstack:mode migrations/에 마이그레이션을 추가하고 .github/workflows/ci.yml에 연결해 줘.
읽기 전용 탐색:     /hstack:how 세션 취소 신호가 워커들 사이에서 어떻게 전파되는지 설명해 줘.
설계 맥락 확인:     /hstack:why read-sheet.sh가 UTF-16LE까지 지원하는 이유가 뭐야?
아키텍처 설계:      /hstack:architect 구현 전에 모듈 경계와 타입 계약부터 먼저 잡자.
앱 검증 하네스:     /hstack:create-verification-skill 실제 사용자처럼 앱을 구동해 검증하는 로컬 verify 스킬을 만들어 줘.
형식 검증:          /hstack:create-formal-verification-skill 재시도 상태 머신에 livelock이 없는지 모델 체킹해 줘.
상태 다이어그램:    /hstack:statechart specs/retry.tla에 TLC를 돌리고 최단 반례 경로를 Mermaid로 그려 줘.
프롬프트 정리:      /hstack:no-prose AGENTS.md를 감사해서 코드로 강제할 수 있는 문장은 검증 규칙으로 바꾸자.
진행 상황 요약:     /hstack:ketchup 내 마지막 메시지 이후 바뀐 내용과 내가 결정해야 할 항목만 정리해 줘.
컨텍스트 복원:      /hstack:recall auth 토큰 리팩터링 어디까지 진행했었는지 현재 상태 브리프로 복원해 줘.
PR 정리:            /hstack:make-pr-easy-to-review 커밋 히스토리를 정돈하고 리뷰어 가이드를 붙여 줘.
```

</details>

---

## 스킬 및 원칙

[`hstack:mode`](./skills/hstack-mode/SKILL.md)와 함께 **31개 온디맨드 스킬**과 **24개 원칙**이 번들되어 있습니다. 앱을 실제 사용자처럼 구동하는 로컬 검증 하네스(`/hstack:create-verification-skill`), 형식 검증(`/hstack:create-formal-verification-skill`, `/hstack:statechart`), 교차 모델 검증(`/hstack:interrogate`), 반복 실수의 코드 승격(`/hstack:correct`), 마크다운 산문 다이어트(`/hstack:no-prose`)까지 이 철학을 그대로 스킬로 담아두었습니다. 필요할 때 `/hstack:mode`가 지연 로딩으로 불러오거나, 원하는 스킬을 직접 호출할 수 있습니다.

<details>
<summary>31개 온디맨드 스킬 전체 보기</summary>

| 스킬 | 언제 쓰나 |
| --- | --- |
| [`hstack:setup`](./skills/hstack-setup/SKILL.md) | 이 머신에서 역할별로 쓸 위임 모델과 추론 예산을 고르거나 바꿀 때 |
| [`hstack:architect`](./skills/hstack-architect/SKILL.md) | 구현 전에 타입, 시그니처, 모듈 구조를 먼저 잡고 싶을 때 |
| [`hstack:how`](./skills/hstack-how/SKILL.md) | 서브시스템 동작 흐름이나 패키지 소유권을 읽기 전용으로 파악하고 싶을 때 |
| [`hstack:why`](./skills/hstack-why/SKILL.md) | 코드가 왜 이렇게 만들어졌는지 커밋·PR 근거로 알고 싶을 때 |
| [`hstack:blast-radius`](./skills/hstack-blast-radius/SKILL.md) | 작아 보이는 diff가 바깥에서 뭘 깨뜨릴지 실제 코드 실행으로 확인하고 싶을 때 |
| [`hstack:typescript-best-practices`](./skills/hstack-typescript-best-practices/SKILL.md) | TypeScript 코드를 읽거나 수정할 때 엄격한 타입 규율을 적용하고 싶을 때 |
| [`hstack:tdd`](./skills/hstack-tdd/SKILL.md) | TDD를 쓰고 싶거나 저렴한 로컬 테스트 경로가 있는 버그를 실패 테스트부터 고칠 때 |
| [`hstack:interrogate`](./skills/hstack-interrogate/SKILL.md) | 다른 모델이 변경을 파고들어 실제 실행으로 증명된 결함만 보고받기를 원할 때 |
| [`hstack:benchmark-checklist`](./skills/hstack-benchmark-checklist/SKILL.md) | 성능 측정·속도 개선 수치를 보고하기 전 신뢰성을 점검하고 싶을 때 |
| [`hstack:correct`](./skills/hstack-correct/SKILL.md) | 에이전트가 반복하는 실수를 아키텍처·타입·린트·테스트 규칙으로 승격할 때 |
| [`hstack:no-prose`](./skills/hstack-no-prose/SKILL.md) | 에이전트용 마크다운 산문 비대화를 줄이고 코드 체크로 치환하고 싶을 때 |
| [`hstack:create-verification-skill`](./skills/hstack-create-verification-skill/SKILL.md) | 앱의 UI/CLI/서비스 동작을 자동으로 증명하는 프로젝트 로컬 `verify-<app>` 스킬을 만들 때 |
| [`hstack:maintain-verification-skill`](./skills/hstack-maintain-verification-skill/SKILL.md) | 로컬 `verify-<app>` 피처 맵이 실제 앱과 어긋났을 때 감사하고 갱신할 때 |
| [`hstack:create-formal-verification-skill`](./skills/hstack-create-formal-verification-skill/SKILL.md) | 레이스·재시도·상태 머신·파서·unsafe 코드에 테스트 이상의 모델 체커·증명 스킬을 만들 때 |
| [`hstack:maintain-formal-verification-skill`](./skills/hstack-maintain-formal-verification-skill/SKILL.md) | 형식 검증 대상 코드가 바뀐 뒤 모델·증명을 갱신하고 드리프트와 실제 버그를 가릴 때 |
| [`hstack:statechart`](./skills/hstack-statechart/SKILL.md) | TLA+(TLC) 모델이나 Lean 4 증명을 검사하고 반례·증명 트리를 Mermaid로 보고 싶을 때 |
| [`hstack:deslop`](./skills/hstack-deslop/SKILL.md) | 동작을 바꾸지 않으면서 AI 특유의 군더더기 코드와 스타일을 정리할 때 |
| [`hstack:fix-ci`](./skills/hstack-fix-ci/SKILL.md) | 실패한 PR 체크 로그를 보고 일시 오류는 재실행, 내 변경 원인은 집중 수정할 때 |
| [`hstack:fix-merge-conflicts`](./skills/hstack-fix-merge-conflicts/SKILL.md) | 머지 충돌을 비대화형으로 해결하고 빌드·테스트까지 검증할 때 |
| [`hstack:get-pr-comments`](./skills/hstack-get-pr-comments/SKILL.md) | 현재 PR의 리뷰 코멘트를 가져와 요약하고 싶을 때 |
| [`hstack:make-pr-easy-to-review`](./skills/hstack-make-pr-easy-to-review/SKILL.md) | 지저분한 커밋을 정돈하고 PR 설명과 리뷰어 가이드를 보강하고 싶을 때 |
| [`hstack:recall`](./skills/hstack-recall/SKILL.md) | 작업을 재개할 때 최근 컨텍스트를 압축한 현재 상태 브리프로 복원하고 싶을 때 |
| [`hstack:ketchup`](./skills/hstack-ketchup/SKILL.md) | 마지막 메시지 이후 바뀐 내용과 한 번에 답할 수 있는 보류 결정을 요약받을 때 |
| [`hstack:show-me-your-work`](./skills/hstack-show-me-your-work/SKILL.md) | 장시간·무인 작업의 의사결정 기록을 리뷰 가능한 TSV 로그로 남기고 싶을 때 |
| [`hstack:what-did-i-get-done`](./skills/hstack-what-did-i-get-done/SKILL.md) | 특정 기간 동안 내가 작성한 커밋을 간결하게 요약하고 싶을 때 |
| [`hstack:reflect`](./skills/hstack-reflect/SKILL.md) | 긴 작업을 마친 뒤 대화에서 얻은 교훈을 기존 스킬 편집으로 반영하고 싶을 때 |
| [`hstack:reframe`](./skills/hstack-reframe/SKILL.md) | 만들고 싶은 것의 정확한 이름을 모를 때 인접 분야 전문 용어로 프롬프트를 다시 쓰고 싶을 때 |
| [`hstack:sharpen`](./skills/hstack-sharpen/SKILL.md) | 작업을 바로 돌리기 전에 프롬프트의 깊이를 먼저 다듬고 싶을 때 |
| [`hstack:teach`](./skills/hstack-teach/SKILL.md) | `hstack:how` + `hstack:why`를 엮어 변경이나 서브시스템을 제대로 이해하고 싶을 때 |
| [`hstack:bro`](./skills/hstack-bro/SKILL.md) | 직전 메시지를 전문 용어 없는 쉬운 말로 다시 듣고 싶을 때 |
| [`hstack:in-your-own-words`](./skills/hstack-in-your-own-words/SKILL.md) | 시작 전에 에이전트가 내 목표와 문제를 자기 말로 먼저 되짚게 하고 싶을 때 |

</details>

<details>
<summary>24개 원칙 전체 보기</summary>

| 원칙 | 핵심 규칙 |
| --- | --- |
| [`attack-the-premise`](./skills/hstack-mode/library/principles/principle-attack-the-premise.md) | 같은 전제의 수정이 반복 실패하면 패치를 멈추고 전제 자체를 직접 검증한다. |
| [`boundary-discipline`](./skills/hstack-mode/library/principles/principle-boundary-discipline.md) | 신뢰할 수 없는 입력은 시스템 경계에서 검증하고 내부 로직은 순수하게 유지한다. |
| [`build-the-lever`](./skills/hstack-mode/library/principles/principle-build-the-lever.md) | 수작업 대신 작업을 수행하거나 증명하는 재사용 가능한 스크립트·도구를 만든다. |
| [`encode-lessons-in-structure`](./skills/hstack-mode/library/principles/principle-encode-lessons-in-structure.md) | 반복되는 규칙은 문장 추가 대신 린트·타입·런타임 검사·스크립트로 강제한다. |
| [`exhaust-the-design-space`](./skills/hstack-mode/library/principles/principle-exhaust-the-design-space.md) | 새로운 설계에서는 확정 전 경쟁 프로토타입을 나란히 비교한다. |
| [`experience-first`](./skills/hstack-mode/library/principles/principle-experience-first.md) | 구현 편의보다 최종 사용자 경험을 우선한다. |
| [`explain-the-number`](./skills/hstack-mode/library/principles/principle-explain-the-number.md) | 수치를 보고하기 전 병목 요인과 실제로 의도한 작업을 측정했는지 확인한다. |
| [`fix-root-causes`](./skills/hstack-mode/library/principles/principle-fix-root-causes.md) | 증상을 최초의 잘못된 상태까지 추적해 그 지점에서 고친다. |
| [`foundational-thinking`](./skills/hstack-mode/library/principles/principle-foundational-thinking.md) | 로직을 쓰기 전에 핵심 데이터 모델과 소유권 구조를 먼저 정한다. |
| [`guard-the-context-window`](./skills/hstack-mode/library/principles/principle-guard-the-context-window.md) | 대용량 읽기·원시 출력은 서브에이전트로 격리하고 메인 스레드는 요약만 유지한다. |
| [`laziness-protocol`](./skills/hstack-mode/library/principles/principle-laziness-protocol.md) | 삭제와 문제를 푸는 가장 작은 변경을 우선한다. |
| [`make-operations-idempotent`](./skills/hstack-mode/library/principles/principle-make-operations-idempotent.md) | 부분 실행 후 재시도해도 같은 최종 상태에 수렴하도록 만든다. |
| [`migrate-callers-then-delete-legacy-apis`](./skills/hstack-mode/library/principles/principle-migrate-callers-then-delete-legacy-apis.md) | 호환 레이어를 쌓지 말고 호출부를 옮긴 뒤 구 API를 한 단위로 삭제한다. |
| [`minimize-reader-load`](./skills/hstack-mode/library/principles/principle-minimize-reader-load.md) | 질문에서 답까지의 계층을 줄이고 단일 호출자 래퍼와 가변 범위를 축소한다. |
| [`model-the-domain`](./skills/hstack-mode/library/principles/principle-model-the-domain.md) | 흩어진 조건문 대신 지원되는 도메인 상태를 구조로 명시적으로 표현한다. |
| [`never-block-on-the-human`](./skills/hstack-mode/library/principles/principle-never-block-on-the-human.md) | 되돌릴 수 있는 결정은 합리적 기본값을 밝히고 진행하며 확인은 비가역 작업에만 쓴다. |
| [`outcome-oriented-execution`](./skills/hstack-mode/library/principles/principle-outcome-oriented-execution.md) | 계획된 재작성·마이그레이션에서는 임시 호환 코드 대신 목표 아키텍처로 수렴한다. |
| [`prove-it-works`](./skills/hstack-mode/library/principles/principle-prove-it-works.md) | 자기보고나 "컴파일됨"이 아니라 실제 산출물과 동작을 직접 검증한다. |
| [`redesign-from-first-principles`](./skills/hstack-mode/library/principles/principle-redesign-from-first-principles.md) | 요구사항이 바뀌면 덧대기 대신 처음부터 가정했던 것처럼 설계를 재검토한다. |
| [`separate-before-serializing-shared-state`](./skills/hstack-mode/library/principles/principle-separate-before-serializing-shared-state.md) | 락이나 직렬화를 도입하기 전에 공유 쓰기 자체를 먼저 제거한다. |
| [`sequence-verifiable-units`](./skills/hstack-mode/library/principles/principle-sequence-verifiable-units.md) | 다단계 작업은 각 단계가 독립 검증 가능한 상태로 끝나도록 쪼개어 순차 반영한다. |
| [`subtract-before-you-add`](./skills/hstack-mode/library/principles/principle-subtract-before-you-add.md) | 새 기능을 쌓기 전에 죽은 코드와 중복 검증기부터 덜어낸다. |
| [`test-behavior-not-implementation`](./skills/hstack-mode/library/principles/principle-test-behavior-not-implementation.md) | 내부 구현이 아닌 관찰 가능한 동작을 단언해 회귀를 잡고 리팩터링을 견디게 한다. |
| [`type-system-discipline`](./skills/hstack-mode/library/principles/principle-type-system-discipline.md) | 잘못된 상태를 타입 수준에서 표현 불가능하게 만들고 경계에서 외부 데이터를 파싱한다. |

</details>

---

## 커스터마이징

- **모델 바꾸기**: 현재 세션 모델을 바꾸거나 `/hstack:setup`을 다시 실행하면 됩니다. 파일 수정 없이 대화에서 스레드별로 모델을 지정할 수도 있습니다.
- **응답 언어 바꾸기**: [`skills/hstack-mode/SKILL.md`](./skills/hstack-mode/SKILL.md#6-operations-language--overrides) 6절을 수정하세요.
- **Claude Code 선택형 확장**: 실시간 `PreToolUse` / `PostToolUse` 가드 훅은 [`examples/claude-code-hooks/`](./examples/claude-code-hooks/README.md), 읽기 전용 서브에이전트 예시는 [`examples/claude-code-subagents/`](./examples/claude-code-subagents/reviewer-readonly.md)에 있습니다.
- **내부 규칙 보기 및 테스트**: 라우팅·리뷰 폐쇄·결정론적 스크립트 전체 규칙은 [`skills/hstack-mode/SKILL.md`](./skills/hstack-mode/SKILL.md)에 있습니다. 저장소 테스트 실행:

```bash
node --test test/*.test.mjs skills/hstack-setup/scripts/test/hstack-sheet.test.mjs skills/hstack-mode/scripts/test/*.test.mjs
```

---

## 라이선스

[MIT](./LICENSE). 번들된 업스트림 MIT 저작물(`pstack`, `cursor-team-kit`, `t3-pstack`)은 [`skills/hstack-mode/library/NOTICE.md`](./skills/hstack-mode/library/NOTICE.md)에 출처가 명시되어 있습니다.
