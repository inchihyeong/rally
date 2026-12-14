# Rally Git 컨벤션

2026-12-15 · 개발자와 Codex가 함께 사용하는 작업 기준

[Notion 요구사항](https://app.notion.com/p/4363c36fca318040b267ce322d6f8c50)에서 목적을 확인하고 [GitHub Issues](https://github.com/inchihyeong/rally/issues)에 완료 조건과 검증 결과를 기록한다. 진행 상태는 [Projects 칸반](https://github.com/users/inchihyeong/projects/1/views/1)에서 관리한다.

## 1. 브랜치

| 브랜치 | 분기 기준 | PR 대상과 용도 |
| --- | --- | --- |
| `main` | 기본 브랜치 | 최초 MVP와 출시 승인 버전 보관 |
| `develop` | main | 출시할 때만 main으로 통합 |
| `feature/<번호>-<설명>` | 최신 develop | 기능, 버그, 문서, 설정을 develop으로 통합 |
| `hotfix/<버전>-<설명>` | 배포된 main | 운영 장애 긴급 수정 후 main에 병합하고 develop에 동기화 |

- main과 develop에 직접 커밋하거나 푸시하지 않는다. 강제 푸시도 금지한다. 별도 release 브랜치는 사용하지 않는다.
- 설명은 영문 소문자와 하이픈을 쓴다. 이슈 없는 소규모 문서·설정 변경은 `feature/pr-template`처럼 번호를 생략한다.
- 먼저 `git status -sb`로 기존 변경을 확인한다. 다른 작업을 덮어쓰지 않는다. 진행 중인 작업은 해당 브랜치에서 이어간다.

예를 들어 [카카오 로그인 #9](https://github.com/inchihyeong/rally/issues/9)를 시작할 때 다음 순서를 따른다.

```bash
git switch develop
git pull --ff-only origin develop
git switch -c feature/9-kakao-login
```

## 2. 커밋

`type(scope): 한글 설명` 형식으로 한 커밋에 한 가지 목적을 담는다. scope와 이슈 참조는 선택 사항이다.

| 구분 | 기준 |
| --- | --- |
| 기능과 수정 | feat 기능, fix 버그, design 화면 변경, perf 성능 개선 |
| 유지보수 | refactor 구조 개선, style 동작 변화 없는 서식, docs 문서, test 검증 |
| 환경과 이력 | build 빌드·의존성, ci 자동화, chore 기타 관리, revert 되돌리기 |
| scope | auth, club, member, event, vote, push, attendance, fee, ledger, ui, db, infra, deps, release 등 변경 영역 |
| 제목 | 타입과 범위는 소문자, 전체 72자 이내, 끝에 마침표 생략 |
| 본문 | 제목 아래 한 줄을 비우고 변경 이유를 줄당 100자 이내로 작성 |

```text
feat(auth): 카카오 로그인 후 초대 화면으로 복귀 #9
fix(vote): 마감 이후 알림 응답 차단
docs: 실기기 푸시 검증 절차 보완
chore(release): v0.1.0
```

파일 경로를 지정해 스테이징한다. 한 파일에 작업이 섞였으면 `git add -p`로 나눈다. 커밋 전 `git diff --cached`와 `git diff --cached --check`를 확인한다. 로컬 DB, .env 실제 값, 푸시 키, 회원 자료를 제외한다. 현재 Husky와 commitlint는 설치되어 있지 않아 작성자가 형식을 확인한다.

## 3. Pull Request

- 일반 PR은 이슈 하나를 기준으로 작성한다. 변경이 300줄을 넘으면 독립적으로 검증할 수 있는 부분을 분리할지 검토한다.
- 제목은 `feat(auth): 카카오 로그인 연결 (#9)`처럼 작성한다. 이슈가 없으면 괄호를 생략한다. 출시 PR은 `chore(release): v0.1.0`처럼 버전을 명시한다.
- [본문 템플릿](../.github/pull_request_template.md)에 목적, 변경 전후, 검증 결과, 미검증 사유와 배포 영향을 적는다. 자동 표시 전에는 복사해 사용한다. 해당 없는 항목은 삭제한다.
- 저장소의 기존 라벨을 활용한다. 문서는 `documentation`, 기능은 `enhancement`, 버그는 `bug`, 접근성은 `accessibility`를 붙인다. 적합한 라벨이 없는 설정 작업은 제목 범위로 구분한다.
- 요구사항에 우선순위가 있으면 본문에 P0·P1·P2와 요구사항 ID를 적는다. 원안에서 우선순위를 바꾼 경우 [제품 범위](product.md)의 결정을 함께 설명한다.
- develop 대상은 본문에 `Refs #9`처럼 참조한다. 실제 배포나 실기기 확인이 남으면 이슈를 유지한다. 기본 브랜치 main에 병합하면서 완료되는 작업만 이슈마다 `Closes #번호`를 적는다.

## 4. 리뷰와 병합

| 댓글 등급 | 대응 |
| --- | --- |
| P1 | 필수 수정. 반영하고 재검증하기 전까지 병합 보류 |
| P2 | 적극 검토. 반영하거나 보류 근거를 답하고 합의 후 병합 |
| P3 | 권장 사항. 작성자가 판단하며 등급 없는 의견도 여기에 해당 |
| P4 | 선택 개선 |
| P5 | 사소한 제안 |

1. 리뷰 준비가 되면 Draft를 해제한다. 협업 시 관련 리뷰어 한 명에게 검토를 요청한다. 단독 작업은 작성자가 직접 diff와 테스트 결과를 검토하고 기록한다.
2. 완료 조건, 테스트, 비밀값과 모임별 권한, SQL·RPC·화면 간 계약, 가독성 순으로 확인한다. 푸시 변경은 미응답 대상과 중복 응답을, 회비 변경은 중복 수납을, GPS 변경은 위치 보관 여부를 포함한다.
3. 작성자는 의견에 수정 커밋 또는 판단 근거로 답한다. 협업 시 리뷰어가 수정 결과를 확인하고 스레드를 해결한다. P1·P2 처리와 검증 후 병합한다. AI가 작성한 코드도 동일하게 검토한다.
4. **Create a merge commit**으로 작업 이력을 보존한다. 병합 후 develop으로 돌아와 최신 상태를 받고 병합된 작업 브랜치를 정리한다. 이력은 `git log --first-parent --oneline develop`으로 확인한다.

### 출시와 긴급 수정

[배포 체크리스트](release-checklist.md)를 검토하고 develop → main PR로 출시한다. 승인된 출시 커밋에 `v0.1.0` 형태의 태그를 붙인다. 운영 장애는 `hotfix/0.1.1-push-retry`처럼 main에서 분기해 main 대상 PR로 검증하고 패치 버전을 올린다. 이후 main → develop 동기화 PR로 누락을 방지한다. 되돌릴 때는 별도 브랜치에서 부모 이력을 확인한 뒤 `git revert -m 1 <merge-sha>`로 복구 PR을 만든다. DB와 발송 작업은 [운영 절차](operations.md)를 별도로 확인한다.

## 5. 코드 스타일과 검증

처음에는 `npm ci`로 설치한다. 로컬 체험은 `npm run dev`로 시작한다. 원격 환경을 사용할 때만 .env.example을 참고해 .env.local을 설정한다.

- UTF-8, LF, 들여쓰기 2칸, 기존 TypeScript의 큰따옴표·세미콜론·후행 쉼표를 유지한다. Prettier는 변경 파일에만 적용한다.
- 코드 변경은 `npm test`와 `npm run build`를 실행한다. 화면 변경은 개발 서버와 Edge를 준비하고 별도 터미널에서 `npm run test:ui`도 실행한다. 회원 정보가 가려진 화면을 첨부한다.
- 문서만 바뀌면 diff, 링크, 명령 예시를 확인한다. 실제 기기 확인이 필요하면 [QA 시험표](qa.md)에 따라 확인하고 미실시 항목을 분리한다.

## 6. 칸반과 완료 기준

**Backlog → Ready → In progress → In review → Done**

작업 범위와 선행 조건이 정리되면 Ready, 착수하면 In progress, PR 검토를 요청하면 In review로 이동한다. 코드 병합 후에도 이슈의 완료 조건이 남으면 필요한 검증을 이어간다. 조건을 모두 충족하면 결과를 기록하고 이슈 종료와 Done 상태를 확인한다.

## 7. 최종 확인

- [ ] 작업 브랜치와 대상 브랜치, 이슈 번호가 맞는다.
- [ ] 커밋별 변경 목적이 분명하고 공개하면 안 되는 자료가 없다.
- [ ] PR 제목, 본문, 해당 라벨과 검증 근거를 확인했다.
- [ ] P1·P2 의견을 처리하고 남은 운영 검증을 기록했다.
