# Rally 작업 지침

작업 시작 전에 [Git 컨벤션](docs/GIT_CONVENTION.md)을 읽고 적용한다. 브랜치, 커밋, PR, 리뷰, 배포 규칙의 기준은 이 문서다.

1. `git status -sb`로 현재 브랜치와 변경을 확인한다. 다른 작업을 삭제하거나 함께 커밋하지 않는다.
2. Notion 요구사항과 GitHub 이슈를 확인하고 관련 Projects 카드를 In progress로 옮긴다.
3. 새 작업은 최신 develop에서 `feature/<번호>-<설명>`으로 분기한다. 진행 중인 작업은 기존 브랜치에서 이어간다. main과 develop에 직접 푸시하지 않는다.
4. 목적별로 커밋하고 컨벤션의 검증 절차를 따른다. [PR 템플릿](.github/pull_request_template.md)을 채워 develop으로 검토를 요청한다. 출시는 [배포 체크리스트](docs/release-checklist.md)를 확인해 develop에서 main으로 PR을 연다.
5. 작업 완료 시 브랜치, 커밋, 테스트 결과, 원격 반영 여부와 미검증 사항을 공유한다.
