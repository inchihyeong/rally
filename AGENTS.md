# Rally 브랜치 및 협업 규칙

작업을 시작할 때 이 파일과 현재 브랜치, 작업 트리 상태를 확인한다. 기본 흐름은 `develop → feature/<작업명> → develop → main`이다.

## 브랜치 역할

| 브랜치 | 역할 | 변경 방법 |
|---|---|---|
| `main` | 최초 MVP와 배포가 승인된 버전 | 출시 시 검증한 develop을 병합한다. |
| `develop` | 다음 버전을 위한 통합 기준 | 검증한 작업 브랜치를 병합한다. |
| `feature/<작업명>` | 기능 하나 또는 독립적인 작업 하나 | 최신 develop에서 분기하고 작업 단위로 커밋한다. |

- main과 develop에 직접 개발 커밋을 만들지 않는다. 두 브랜치에는 강제 푸시하지 않는다.
- 새 기능은 항상 별도의 feature 브랜치에서 구현한다. 버그 수정이나 문서 작업도 같은 분기 절차를 따른다.
- 이름은 영문 소문자와 하이픈을 사용한다. GitHub Issue가 있으면 번호를 앞에 붙인다. 예로 `feature/12-kakao-login`, `feature/push-reminder`가 있다.
- 다른 작업의 미커밋 변경이 있으면 임의로 삭제하거나 함께 커밋하지 않는다.

## 1. 작업 시작

Notion의 요구사항과 관련 GitHub Issue를 확인한다. GitHub Projects를 사용 중이면 해당 카드를 In Progress로 옮긴다.

```bash
git status -sb
git switch develop
git pull --ff-only origin develop
git switch -c feature/12-kakao-login
```

위 이름은 예시다. 이미 진행 중인 작업이면 해당 브랜치로 전환한다. 동기화가 실패하면 로컬과 원격 차이를 확인하고 기존 작업을 보존한다.

## 2. 커밋 및 검증

- 한 커밋에는 한 가지 변경 목적을 담는다. 경로를 지정해 스테이징하고 같은 파일에 여러 작업이 섞였으면 `git add -p`로 나눈다.
- 커밋 제목은 `타입(범위): 한글 설명`으로 쓴다. 범위는 생략할 수 있다. 타입은 feat, fix, refactor, design, docs, test, chore, perf, ci 중에서 고른다.
- 비밀 키, 로컬 DB, 실제 회원 자료, 배포 환경 파일은 제외한다.

```bash
git add -- src/Welcome.tsx
git diff --cached
git diff --cached --check
git commit -m "feat(auth): 카카오 로그인 연결"
```

코드 변경 시 `npm test`와 `npm run build`를 실행한다. 화면 변경 시 개발 서버를 실행하고 별도 터미널에서 `npm run test:ui`도 확인한다. 문서만 변경하면 경로, 링크, 명령 예시와 diff를 확인한다.

## 3. 통합 및 출시

### PR 작성 규칙

- 한 PR에는 하나의 작업 목적을 담는다. 제목은 커밋과 같은 `타입(범위): 한글 설명` 형식을 사용한다. 예시는 `feat(push): 미응답 회원에게만 투표 알림 발송`이다.
- [PR 본문 템플릿](.github/pull_request_template.md)을 사용한다. 자동으로 표시되지 않으면 파일 내용을 복사한다. 관련 없는 검증 항목은 삭제하고 미실시한 검증은 이유를 적는다.
- `feature/* → develop` PR에서는 `Refs #번호`로 이슈를 참조한다. 검토를 요청할 때 프로젝트 카드를 In review로 옮긴다. develop 병합만으로 이슈가 자동 종료되지 않으므로 완료 조건을 확인한 뒤 상태를 갱신한다.
- `develop → main` 출시 PR에서 병합으로 완료되는 이슈에만 `Closes #번호`를 각각 적는다. 실기기 확인이나 운영 배포가 남은 이슈는 열어 둔다.
- 모임 권한, 출석 위치, 회비, 알림 발송 대상에 영향을 주면 변경한 동작과 검증 결과를 명시한다. 캡처와 로그에서 실제 회원 정보와 인증값을 제거한다.

### 병합 순서

1. 작업 브랜치를 `git push -u origin feature/12-kakao-login`처럼 올린다. PR의 대상은 **develop**으로 지정한다.
2. PR에는 관련 이슈, 변경 목적, 테스트 결과, 미검증 사항을 적는다. 화면 변경에는 캡처를 첨부한다. 커밋별 이력을 살리려면 **Create a merge commit**을 사용한다.
3. 검토와 테스트를 마친 뒤 develop에 병합한다. 로컬에서 develop으로 돌아와 `git pull --ff-only origin develop`으로 갱신하고 병합된 작업 브랜치를 정리한다.
4. 출시할 때만 [배포 체크리스트](docs/release-checklist.md)를 확인하고 **develop → main** PR을 만든다. 승인 후 병합하고 운영 배포 결과를 확인한다. main의 변경 사항은 다음 작업 전 develop에도 동기화한다.

작업 완료 시 현재 브랜치, 커밋, 테스트 결과, 원격 반영 여부를 공유한다.
