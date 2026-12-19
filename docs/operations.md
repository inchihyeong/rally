# 배포와 운영 절차

## Supabase CLI 작업 위치

저장소 루트에서 `--workdir backend`를 지정한다. CLI는 이 디렉터리 아래의 [설정](../backend/supabase/config.jsonc), [마이그레이션](../backend/supabase/migrations), [함수](../backend/supabase/functions)를 사용한다. 다음 명령은 로컬 설정만 검사한다.

```powershell
npx supabase@3.6.0 config validate --workdir backend
```

기존 루트의 `supabase/.temp/` 연결 정보는 새 위치로 복사하지 않는다. 설정 검증은 운영 연결이나 배포를 확인하지 않는다. 운영 작업 전 대상 프로젝트와 이미 적용한 이력을 확인한다. 경로 변경만으로 재연결하거나 기존 마이그레이션을 다시 실행하지 않는다.

## 1. 데이터베이스와 로그인

1. [기존 SQL 3개](../tools/demo/migrations)는 로컬 체험판용이다. 신규 프로젝트에서 실행하지 않는다. [접근 정책](database/ACCESS.md)을 기준으로 작성한 [v1.2 마이그레이션](database/MIGRATION.md)은 #31 로컬 검증 및 별도 승인 후 적용한다. rally 스키마는 API에 노출하지 않는다.

   공급자 등록은 DB 구축 전에 가능하다. Google과 Kakao에는 각각 Supabase 공급자 화면의 Callback URL을 복사한다. 로컬 개발 중 Supabase Authentication → URL Configuration의 Redirect URLs에는 `http://127.0.0.1:5173/`를 추가한다. 로그인과 회원가입 모두 앱 루트로 돌아온다. 복귀 후 호출하는 rally_registered가 배포되기 전에는 가입 완료를 검증할 수 없다. 앱에는 공개용 프로젝트 URL과 공개 키만 사용한다.
2. Google OAuth 클라이언트의 승인된 리디렉션 URI에 Supabase Google 공급자 화면의 콜백 주소를 등록한다. Google 클라이언트 ID와 비밀 키를 해당 공급자 설정에 저장하고 활성화한다. 테스트 모드라면 파일럿 계정을 허용한다.
3. [카카오 로그인 설정](https://supabase.com/docs/guides/auth/social-sign-in/auth-kakao)에 따라 Kakao Developers의 카카오 로그인을 활성화하고 공급자에 표시된 콜백 주소를 등록한다. REST API 키와 클라이언트 시크릿을 Supabase Kakao 설정에 넣는다. 닉네임 동의를 설정하고 이메일 수집을 생략하는 경우 Allow users without an email을 켠다. [Google 로그인 설정](https://supabase.com/docs/guides/auth/social-sign-in/auth-google)과 카카오 설정을 각각 검증한다.
4. Supabase Auth의 Site URL과 허용 리디렉션에 운영 HTTPS 루트 주소를 지정한다. 초대 및 일정 정보는 로그인 전 같은 탭의 sessionStorage에 임시 보관한다. 카카오톡 내장 브라우저에서 로그인이 막히면 기본 브라우저로 링크를 연다.

로그인과 가입 모두 공급자 인증 후 rally_registered()를 호출한다. 신규 회원은 표시명을 저장해야 홈으로 이동한다. 기존 회원은 가입을 다시 선택해도 현재 계정으로 돌아간다. 공급자별 식별 정보가 다르면 서로 다른 계정이 될 수 있으므로 처음 이용한 로그인 수단을 계속 사용하도록 안내한다.

## 2. 발송 키와 서버 함수

프로젝트 루트에서 키 쌍과 임의의 Cron 비밀값을 한 번 생성한다. 출력은 암호 관리 도구에 보관한다. 체험용 .keys는 재사용하지 않는다.

```powershell
node --input-type=module -e "import {generateVAPIDKeys} from 'web-push';import {randomBytes} from 'node:crypto';console.log(generateVAPIDKeys(),randomBytes(32).toString('hex'))"
```

| 저장 위치 | 이름 | 값 |
|---|---|---|
| Supabase Edge Secrets | VAPID_PUBLIC, VAPID_PRIVATE | 생성한 publicKey, privateKey |
| Supabase Edge Secrets | VAPID_SUBJECT | mailto:운영자이메일 형식의 실제 연락처 |
| Supabase Edge Secrets | CRON_SECRET | 생성한 64자리 임의 문자열 |
| Supabase Vault | rally_cron | CRON_SECRET과 같은 값 |
| Supabase Vault | rally_url | https://프로젝트참조.supabase.co 형식, 끝 슬래시 제외 |
| Pages 빌드 환경 | VITE_SUPABASE_URL | rally_url과 같은 값 |
| Pages 빌드 환경 | VITE_SUPABASE_ANON_KEY | 프로젝트의 공개 anon 키 |
| Pages 빌드 환경 | VITE_VAPID_PUBLIC | VAPID_PUBLIC과 같은 값 |

서비스 역할 키와 VAPID 비밀 키는 VITE 변수에 넣지 않는다. Edge 런타임의 SUPABASE_URL과 SUPABASE_SERVICE_ROLE_KEY가 제공되는지 확인한다. Supabase CLI에서 대상 프로젝트를 명시해 배포한다.

```powershell
npx supabase@3.6.0 login
npx supabase@3.6.0 functions deploy remind --workdir backend --remote=YOUR_PROJECT_REF --no-verify-jwt
```

함수가 x-cron-secret을 직접 검증한다. 이 헤더 없이 호출했을 때 403이 나오는지 확인한다. pg_cron, pg_net 확장을 켜고 Vault 설정 후 [cron.sql](../infra/supabase/cron.sql)을 실행한다. cron.job_run_details에서 실행 기록, net._http_response에서 함수의 HTTP 응답을 함께 확인한다. 스케줄러 호출이 성공해도 실제 기기에 도착했다는 의미는 아니다.

## 3. 웹 배포

- Pages에서 저장소를 연결하고 루트는 프로젝트 최상위, Node 22.17, 빌드는 npm run build, 출력은 dist로 설정한다. 위 공개 변수 3개를 지정하고 빌드한다. 기존 환경 변수 없이 빌드된 로컬 dist를 그대로 배포하면 인증이 동작하지 않는다.
- 로컬에서 운영 연결을 점검할 때만 .env.example을 .env.local로 복사하고 공개 변수만 채운다. 개발 서버를 재시작한다. 테스트 주소 역시 Auth에 허용한다. 이 모드의 요청은 설정한 원격 DB를 실제 변경한다.
- 브라우저에서 HTTPS, manifest.webmanifest, sw.js, 아이콘, Google 로그인, 앱 재실행 시 세션 유지, 가입 승인 및 다른 계정의 권한 거절을 확인한다. [실기기 시험표](qa.md)에 결과를 기록한 후 초대한다.
- 30일 기준 분당 1회는 월 43,200회 함수 호출이다. 주 3회 × 4주 × 50명은 기기 1대당 최대 600건의 첫 발송이다. 추가 기기와 재시도는 별도다. 출시 전 이용 중인 요금제의 DB, 전송량, 함수, 백업 한도를 확인한다. 무료 운영을 보장하지 않는다.

## 4. 운영 및 장애 대응

| 증상 | 확인과 대응 |
|---|---|
| 알림 없음 | 로그인한 기기의 종 메뉴, 브라우저 권한, 절전 설정, 미응답 여부, 한국 시각, 구독 키 일치, Cron 응답 순으로 확인한다. 막히면 투표 링크를 공유한다. |
| 알림에서 응답 불가 | 앱에서 기존 응답, 마감, 정원, 취소 및 멤버십을 확인한다. 링크로 본인이 다시 선택한다. |
| 잘못된 일정 반복 | 반복을 수정하거나 중지한다. 이미 생성된 회차는 유지되므로 필요한 회차를 개별 수정하거나 취소한다. 이미 발송된 알림은 회수되지 않는다. |
| 전체 발송 중지 | 아래 SQL로 작업을 중지한다. 원인 해결 후 [예약 발송 SQL](../infra/supabase/cron.sql)을 다시 실행한다. 이 작업은 remind 함수만 호출한다. 반복 일정 생성은 별도 작업이다. |
| 잘못된 납부 처리 | 회비 상세에서 누적액과 할인액을 정정한다. 별도 장부 수입을 추가하지 않는다. |
| 웹 배포 오류 | 직전 Pages 배포로 복귀한다. DB는 새 마이그레이션으로 보정한다. 운영 DB에 초기화 SQL을 재실행하지 않는다. |

```sql
select cron.unschedule('rally-reminders');
select status, count(*) from rally.deliveries group by status;
select count(*) from rally.devices;
```

## 5. 백업과 복원 훈련

파일럿 운영 담당자는 매일 종료 시점과 스키마 변경 전에 암호화된 별도 저장소에 백업을 남긴다. 보존 기한과 접근 담당자를 합의하고 자동 백업 제공 여부를 먼저 점검한다. 아래는 PostgreSQL 도구를 사용하는 앱 스키마 보조 백업이다. 연결 값은 보안 환경 변수로 전달한다.

```powershell
pg_dump --dbname=$env:SOURCE_DATABASE_URL --format=custom --schema=rally --no-owner --file=rally.dump
pg_restore --list rally.dump
```

이 파일은 auth.users, public RPC, 인증 공급자 설정, 키와 Cron을 포함하지 않는다. 동일한 사용자 UUID가 보존된 전체 프로젝트 백업도 필요하다. 복원 훈련은 외부 발송이 중단된 별도 프로젝트에서 실시한다.

1. 전체 백업으로 인증 사용자를 포함한 원본을 복구하거나 동일 인증 UUID가 있는 검증 환경을 준비한다. 스키마 보조 백업을 사용할 경우 두 마이그레이션을 적용한 빈 앱 테이블에만 아래 명령을 사용한다. 기존 자료가 있는 운영 DB에 실행하지 않는다.
2. 복원 후 회장 접근, 다른 모임 차단, 투표 수와 장부 합계, 중복 없는 수납을 대조한다. 복제된 실제 구독을 사용해 발송하지 않는다.
3. 복구 시작·완료 시각, 기준 백업 시각, 누락 범위와 대조 담당자를 기록한다. 운영 전환 시에는 도메인, OAuth, 비밀 키, Cron을 재확인한다.

```powershell
pg_restore --dbname=$env:EMPTY_TEST_DATABASE_URL --data-only --single-transaction --no-owner --no-privileges rally.dump
```

로컬의 메모리 DB 복원 테스트는 npm test에 포함했다. 운영 백업 자동화 및 복구 훈련은 계정 연결 후 진행한다.

