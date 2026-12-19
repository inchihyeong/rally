# Rally · 운동 모임 관리

회원 50명이 매주 화·금·일 운동에 참석할지 답하는 모바일 웹 앱입니다. 한국 시간으로 일정을 생성합니다. 운영진이 반복 규칙을 한 번 등록하면 매번 투표를 올릴 필요가 없습니다.

[유저 플로우](docs/user-flow.md)에서 활동 모임 수에 따른 홈 진입 경로와 남은 MVP 기능을 확인할 수 있습니다.

[프로젝트 폴더 구조와 관리 규칙](docs/architecture/project-structure.md)에서 현재 파일의 이동 계획과 기능별 코드 배치 기준을 확인할 수 있습니다.

서비스 DB와 Edge Functions는 [backend/supabase](backend/supabase), 예약 발송 설정은 [infra/supabase](infra/supabase)에 있습니다. 저장소 루트에서 Supabase CLI를 사용할 때는 [운영 절차](docs/operations.md)에 따라 `--workdir backend`를 지정합니다.

## 로컬에서 보기

Node.js 22.17 환경에서 확인했습니다. 웹 코드는 [frontend](frontend)에 있습니다. PowerShell에서 저장소 루트를 열고 실행합니다. Vite는 루트의 환경변수를 읽고 빌드 결과를 루트의 `dist/`에 저장합니다.

```powershell
npm.cmd ci
npm.cmd run dev
```

[로그인](http://127.0.0.1:5173/login) · [회원가입](http://127.0.0.1:5173/signup) · [푸시 알림 체험](http://127.0.0.1:5173/preview)

회장 계정으로 둘러보기를 선택하면 가상 회원 50명의 모임이 열립니다. 체험 가입은 공급자별로 이 브라우저에 별도 로컬 계정을 연결합니다. 가입 전에는 두 로그인 버튼 모두 예시 회장 화면을 엽니다. 응답은 .demo-v3에 유지됩니다. 이 서버에는 실제 인증이 없으므로 외부에 공개하지 마세요. 로컬 구독 키는 .keys에 생성됩니다. 실회원 자료나 계좌를 체험 환경에 입력하지 마세요.

1. 홈 → 참석 → 늦게 참석 → 참석 취소로 바꿔 인원 변화를 확인합니다. 상세 보기에서 미응답 명단을 봅니다.
2. 일정 만들기 → 매주 → 화·금·일을 확인합니다. 기본 운동은 19시, 당일 12시 알림, 시작 60분 전 마감입니다. 오전 운동은 전날 알림을 권장합니다. 요일마다 시간이 다르면 각각 등록합니다.
3. 상단 종 → 이 기기 알림 켜기. 운동 제목을 누르면 일정 수정과 공유, 출석 관리가 열립니다.
4. 체험 모임의 회원 탭에서 초대와 가입 신청 승인을 확인합니다. 실제 계정의 회장과 운영진은 모임 홈 → 장소·운동일 설정에서 장소와 정기 운동, 개별 일정을 관리합니다. 반복 회차 생성은 별도 서버 작업입니다.

## 실행 및 점검

| 명령 | 내용 |
|---|---|
| npm.cmd test | 별도 메모리 DB에 SQL 적용, 권한·투표·회비·발송·출석·복원 테스트, 서비스 워커 모의 실행 |
| npm.cmd run test:ui | 로컬 서버와 Edge가 필요합니다. 별도 메모리 DB에서 클릭과 렌더링을 확인하고 screens에 화면을 저장합니다. |
| npm.cmd run build | 타입 검사 후 dist 생성. 배포 전 환경 변수 3개를 지정해야 합니다. |

## 업무 문서

개발을 시작하기 전에 [Git 컨벤션](docs/GIT_CONVENTION.md)과 [작업 지침](AGENTS.md)을 확인하세요. 새 기능은 최신 `develop`에서 `feature/<작업명>`으로 분기합니다.

- [무료 운영 예상치와 측정 방법](docs/capacity.md)
- [제품 범위와 요구사항 추적](docs/product.md)
- [디자인 시스템과 인터랙티브 가이드](docs/design-system.md)
- [데이터 모델과 ERD](docs/database/ERD.md)
- [DB 네이밍 컨벤션](docs/database/DB_CONVENTION.md) · [MVP DBML](docs/database/mvp.dbml)
- [기술 결정 · 데이터 · API 명세](docs/architecture.md)
- [배포 · 푸시 · 장애 대응 · 복구](docs/operations.md)
- [시험 결과와 4주 파일럿 운영표](docs/qa.md)

React와 TypeScript, Vite, 자체 CSS 및 서비스 워커를 사용합니다. 운영 환경은 Supabase와 Cloudflare Pages를 기준으로 구성했습니다. 개발 서버는 Express와 PGlite로 동일한 SQL을 실행합니다. 실제 호스팅과 실기기 검증은 별도입니다.
