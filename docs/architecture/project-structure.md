# Rally 프로젝트 폴더 구조와 관리 규칙

**설계 기준**은 `develop`의 `0cad69f`이다. 아래 트리는 전환 완료 후의 모습이다. 현재 경로는 이동표의 왼쪽 열에서 찾는다. 각 단계의 PR이 병합되면 그 PR에서 이동표와 관련 문서도 갱신한다.

한 저장소에서 루트의 `package.json`과 잠금 파일로 앱을 관리한다. npm Workspaces는 도입하지 않는다. 기존 PostgreSQL 검증 도구만 독립된 의존성과 잠금 파일을 유지한다.

## 어디에 코드를 둘까

```text
rally/
├── frontend/
│   ├── src/
│   │   ├── app/          앱 초기화와 화면 분기
│   │   ├── features/     auth, club, member, event, vote, notification
│   │   ├── shared/       여러 기능에서 쓰는 UI, 라이브러리, 스타일
│   │   ├── demo/         체험 화면과 체험용 API
│   │   ├── design/       디자인 확인 화면
│   │   └── main.tsx      React 진입점
│   ├── public/           PWA 자산과 Cloudflare 헤더
│   ├── index.html
│   ├── design.html
│   ├── tsconfig.json
│   └── vite.config.mjs
├── backend/supabase/
│   ├── migrations/       스키마, 권한, 업무 규칙과 RPC
│   └── functions/        Edge Functions 및 서버 공용 코드
├── infra/supabase/       운영 예약 작업 설정
├── tools/
│   ├── dev/              로컬 개발 서버
│   └── demo/             체험 DB 및 전용 SQL
├── tests/                frontend, backend, integration, e2e, performance
├── docs/                 설계, 운영, 검증 문서와 화면 자료
└── .github/              워크플로와 PR 템플릿
```

예를 들어 운동 알림을 변경할 때 권한 요청과 구독 UI는 `frontend/src/features/notification`, 수신 처리는 `frontend/public/sw.js`, 발송 대상과 권한은 DB 함수, 발송 처리는 `backend/supabase/functions`, 호출 주기는 `infra/supabase`에서 찾는다.

### 경계와 의존성

- 앱이 인증 상태와 목적지를 확인해 기능 화면을 조합한다. 공통 코드가 개별 기능이나 앱을 가져오지 않도록 한다. 다른 기능의 내부 상태가 필요하면 앱에서 데이터를 전달하거나 공통 계약으로 분리한다.
- 브라우저는 Supabase 클라이언트로 [공개 RPC](../database/RPC.md)를 호출한다. 권한과 무결성은 서버에서 검사한다. 프론트엔드에서 서버 구현을 직접 가져오거나 서비스 역할 키와 푸시 비밀키를 사용하지 않는다.
- 기능 전용 파일은 해당 기능 가까이에 둔다. 기능이 커질 때만 `components/`, `hooks/`, `api/`, `types/`, `utils/`를 추가한다. 예를 들어 가입 대기·검토 화면은 `member`에 두고 장소 편집이 여러 화면에서 독립적으로 쓰일 때 `venue`로 분리한다.
- 체험 서버가 발송 모듈을 재사용할 수 있다. 운영 함수는 체험 DB에 의존하지 않는다. 운영 빌드에서는 체험 계정과 `/api/run`을 사용하지 않는다.

## 현재 파일 이동표

### 웹 앱

[#66](https://github.com/inchihyeong/rally/issues/66)에서 웹 루트를 `frontend/`로 옮기고 [#68](https://github.com/inchihyeong/rally/issues/68)에서 소스와 스타일을 기능별로 배치했다. 아래 오른쪽 경로는 모두 `frontend/` 기준이다.

| 이전 경로 | 현재 위치 |
|---|---|
| `index.html`, `design.html`, `tsconfig.json`, `vite.config.mjs` | 같은 이름으로 `frontend/` 바로 아래 |
| `public/192.png`, `public/512.png` | `public/icons/` |
| `public/court.svg`, `public/volleyball.svg` | `public/images/` |
| `public/sw.js`, `public/manifest.webmanifest`, `public/_headers` | `public/`에서 이름 유지 |
| `src/LinkDestination.tsx` | [src/app/](../../frontend/src/app)에서 초대와 일정 진입 처리 |
| `src/Welcome.tsx`, `src/welcome.css` | [src/features/auth/](../../frontend/src/features/auth) |
| `src/ClubHome.tsx`, `src/clubs.css` | [src/features/club/](../../frontend/src/features/club) |
| `src/Membership.tsx` | [src/features/member/](../../frontend/src/features/member) |
| `src/UpcomingEvents.tsx`, `src/WorkoutSettings.tsx`, `src/WorkoutFields.tsx` | [src/features/event/](../../frontend/src/features/event) |
| `src/Design.tsx`, `src/design.css` | [src/design/](../../frontend/src/design) |
| `src/style.css`, `src/tokens.css` | [src/shared/styles/](../../frontend/src/shared/styles)의 `global.css`, `tokens.css` |

운동 설정 전용 스타일은 [workouts.css](../../frontend/src/features/event/workouts.css)에서 관리한다. 모임 홈과 초대 화면이 함께 사용하는 레이아웃은 [clubs.css](../../frontend/src/features/club/clubs.css)에 둔다. `main.tsx`, `api.ts`, `ui.tsx`는 7단계 전까지 `frontend/src/`에 유지한다.

### 핵심 파일 분리

7단계에서 화면 동작을 유지하며 아래 단위로 나눈다. 경로 기준은 `frontend/src/`다.

| 원본 | 분리 후 책임 |
|---|---|
| `main.tsx` | React 실행은 `main.tsx`, 인증과 화면 분기는 `app/App.tsx`, 로그인·가입 처리는 `features/auth/`, 체험 기능은 `demo/DemoApp.tsx` |
| `Welcome.tsx` | 인증 화면은 유지하고 체험 미리보기는 `demo/Preview.tsx` |
| `api.ts` | `shared/lib/supabase.ts`, `shared/lib/serviceWorker.ts`, `features/notification/push.ts`, `demo/demoApi.ts` |
| `ui.tsx` | 로고는 `shared/components/Brand.tsx`, 투표 선택·집계와 선택지는 `features/vote/`의 `VoteChoices.tsx`, `VoteBar.tsx`, `constants.ts` |

### 서버·운영·개발 도구

[#65](https://github.com/inchihyeong/rally/issues/65)에서 개발 서버와 체험 DB를 이동했다. 아래 표의 모든 항목은 오른쪽 경로를 사용한다. 루트에서 `npm run dev`를 실행하면 [개발 서버](../../tools/dev/server.mjs)가 루트의 `.demo-v3`와 `.keys`를 사용한다. [체험 DB 모듈](../../tools/demo/db.mjs)은 새 DB에만 [체험 SQL](../../tools/demo/migrations)을 파일명 순서대로 적용한다.

| 이전 경로 | 현재 경로 | 지킬 사항 |
|---|---|---|
| `supabase/migrations/` | `backend/supabase/migrations/` | 적용된 SQL의 이름·순서·내용 유지. 스키마 변경은 새 마이그레이션으로 관리 |
| `supabase/functions/` | `backend/supabase/functions/` | `remind/index.ts`와 `_shared/dispatch.mjs`의 상대 경로 유지 |
| `supabase/cron.sql` | `infra/supabase/cron.sql` | 파일 이동과 예약 작업 실행을 분리 |
| `dev.mjs` | `tools/dev/server.mjs` | Express, Vite, 공유 발송 모듈 경로 확인 |
| `db.mjs`, `supabase/demo/` | `tools/demo/db.mjs`, `tools/demo/migrations/` | 체험 전용 SQL만 읽고 기존 로컬 DB 보존 |

[#67](https://github.com/inchihyeong/rally/issues/67)에서 백엔드와 예약 작업을 분리했다. Supabase CLI는 저장소 루트에서 `--workdir backend`를 지정한다. [운영 절차](../operations.md)에 로컬 설정 검증과 배포 명령을 구분해 두었다. 기존 루트의 미추적 설정과 연결 정보는 유지하고 새 위치의 `.temp/`와 `.branches/`는 Git에서 제외한다.

### 테스트와 문서

[#64](https://github.com/inchihyeong/rally/issues/64)에서 테스트 이동을 반영했다. 아래 테스트 항목의 왼쪽은 이전 경로, 오른쪽은 현재 경로다. 루트 npm 명령과 화면 캡처 위치 `screens/`는 유지한다. [PostgreSQL 전용 의존성 설치](../database/INTEGRITY.md)는 별도로 진행한다.

| 현재 경로 | 목표 경로 |
|---|---|
| `worker.test.mjs` | `tests/frontend/service-worker.test.mjs` |
| `test-migration.mjs`, `tests/postgres/` | `tests/backend/migration.test.mjs`, `tests/backend/postgres/` |
| `test.mjs` | `tests/integration/demo.test.mjs` |
| `smoke.mjs`, `tests/production.mjs` | `tests/e2e/demo.mjs`, `tests/e2e/production.mjs` |
| `capacity.mjs` | `tests/performance/capacity.mjs` |
| `docs/product.md`, `docs/user-flow.md` | `docs/planning/` |
| `docs/architecture.md`, `docs/design-system.md` | `docs/architecture/`, `docs/design/` |
| `docs/operations.md`, `docs/release-checklist.md` | `docs/operations/` |
| `docs/qa.md`, `docs/capacity.md` | `docs/testing/` |
| `docs/*.png` | `docs/assets/` 아래 auth, club, member, event, design으로 분류 |

[Git 컨벤션](../GIT_CONVENTION.md)과 `docs/database/`는 위치를 유지한다. 문서 이동 시 README, AGENTS, 내부 링크와 이미지 경로를 함께 고친다. GitHub 이슈와 Notion 등 외부에서 참조하는 기존 URL은 필요하면 원래 위치에 새 문서로 가는 안내를 남긴다.

## 실행과 배포에서 유지할 사항

- 루트에 `package.json`, `package-lock.json`, `.env.example`, `.gitignore`, `AGENTS.md`, `README.md`, `.github/`를 유지한다. 작업 디렉터리에 따라 경로가 달라지는 파일은 모듈 위치나 명시한 프로젝트 루트를 기준으로 읽는다.
- 루트에서 `npm ci`, `npm run dev`, `npm run build`를 실행한다. Vite의 웹 루트는 `frontend/`, 환경변수 탐색은 저장소 루트, 출력은 루트의 `dist/`로 맞춘다. 개발 서버와 운영 빌드 테스트가 동일한 Vite 설정을 사용하게 한다.
- Cloudflare의 `_headers`는 Vite가 그대로 복사할 수 있게 웹 공개 폴더에서 관리한다. 빌드 후 `dist/_headers`, `/sw.js`의 등록 범위와 캐시 정책, manifest 아이콘, HTML·CSS 이미지와 디자인 화면을 확인한다.
- `.demo*`, `.keys`, 실제 환경변수 파일은 기존 위치에 보존하고 Git과 웹 공개 경로에서 제외한다. `node_modules/`, `dist/`, `screens/`는 생성물로 관리한다. 문서에 필요한 화면만 개인정보를 가린 뒤 추가한다.

## 이슈별 전환 순서

| 단계 | 작업 | 완료 확인 |
|---|---|---|
| 1 | [#63 구조 및 관리 규칙 문서화](https://github.com/inchihyeong/rally/issues/63) | 경로표와 후속 이슈 연결 |
| 2 | [#64 테스트 파일을 목적별로 재배치](https://github.com/inchihyeong/rally/issues/64) | 기존 테스트 명령과 별도 DB 의존성 유지 |
| 3 | [#65 개발 서버와 로컬 체험 DB 분리](https://github.com/inchihyeong/rally/issues/65) | 체험 로그인과 기존 데이터 유지 |
| 4 | [#66 프론트엔드 실행 및 빌드 경로 분리](https://github.com/inchihyeong/rally/issues/66) | 개발 서버, 빌드와 미리보기 검증 |
| 5 | [#67 Supabase 백엔드와 운영 설정 분리](https://github.com/inchihyeong/rally/issues/67) | 마이그레이션 비교 및 로컬 DB 검증 |
| 6 | [#68 프론트엔드 기능별 파일과 스타일 재배치](https://github.com/inchihyeong/rally/issues/68) | 기존 화면과 기능별 import 확인 |
| 7 | [#69 앱 진입점과 공통 코드에서 체험 기능 분리](https://github.com/inchihyeong/rally/issues/69) | 운영과 체험 경로 각각 검증 |
| 8 | [#70 문서와 화면 자료 정리 및 전체 경로 검증](https://github.com/inchihyeong/rally/issues/70) | 외부 링크와 최종 경로 대조 |

각 단계는 앞 단계 병합 후 최신 `develop`에서 시작한다. 이동에 필요한 import, 스크립트, 설정과 링크는 같은 PR에서 수정한다. 기능 변경이나 동작 리팩토링은 경로 이동과 별도 커밋 및 PR로 분리한다.

코드 변경 시 루트에서 `npm test`와 `npm run build`를 확인한다. 화면·실행 경로는 개발 서버와 Edge에서 `npm run test:ui`, 모의 Supabase 운영 빌드는 `npm run test:production`으로 검증한다. DB 경로는 `npm run test:migration`과 `npm run test:postgres`로 검증한다. 배포 경로를 바꾼 단계에서는 CI와 Cloudflare 미리보기까지 확인하고 실계정 미검증 사항을 구분한다.
