# #31 DB 무결성 및 권한 검증

2026-12-16 · Windows x64 · PostgreSQL 17.12 · [이슈](https://github.com/inchihyeong/rally/issues/31) · [정책](ACCESS.md) · [설치 절차](MIGRATION.md)

## 무엇을 확인했나

[검증 코드](../../tests/backend/postgres/checks.mjs)는 새 로컬 클러스터에 마이그레이션을 파일명 순서로 적용한다. 테스트용 auth.users와 세션별 auth.uid()·auth.jwt() 대역을 사용하고 API 호출은 SET ROLE로 권한을 낮춘다. 관리자 연결은 초기 자료 준비, 검증용 상태 변경, 잠금과 결과 확인에 사용한다.

| 시험 | 로컬 결과 |
|---|---|
| 정원 1명인 회차에 서로 다른 50명이 동시 응답 | 잠금을 기다리는 서로 다른 백엔드 PID 50개를 확인한 뒤 잠금을 해제했다. 한 요청만 성공했고 한 행만 남았다. |
| 같은 회원이 두 세션에서 동시에 변경 | 요청 두 건을 처리하고 응답 행은 하나만 유지했다. 만석에서도 기존 응답 변경을 허용했다. |
| 다른 모임의 회장·가입 대기·거절·익명 계정 | 다른 모임 관리, 미승인 투표와 명단 조회를 차단했다. 타 모임 장소 참조도 거부했다. |
| anon·authenticated·service_role | 투표·기기 테이블 직접 조회, 내부 투표 함수 호출과 새 트리거 함수 실행 권한을 차단했다. |
| 두 기기의 서로 다른 토큰으로 동일 회원 동시 응답 | 한 건만 성공했다. 웹에서 변경해도 최초 경로는 push로 유지했다. |
| 사용·만료·대기·실패 토큰, 웹 취소 이후 지연된 응답 | 모두 거부했다. 마감 및 취소된 일정의 웹 등록·취소와 푸시 응답도 거부했다. |
| 활동 정지와 탈퇴 | 해당 모임의 미래 응답과 미사용 토큰을 제거했다. 과거 응답과 다른 모임의 투표·토큰은 보존했다. |
| 마지막 회장 계정 삭제·회장 없는 모임 생성·위임 | 앞의 두 작업은 롤백했다. 같은 트랜잭션의 위임은 성공했고 이전 회장의 관리 권한은 사라졌다. |

## 발견한 결함과 수정

정지 중에는 투표를 거부했지만 복구 후 정지 전에 발급한 푸시 토큰이 다시 작동했다. [후속 SQL](../../backend/supabase/migrations/20261216000200_membership_integrity.sql)은 회원 상태 변경과 같은 트랜잭션에서 응답과 토큰을 정리한다. 회장 유일성은 기존 인덱스가, 회장 존재 여부는 커밋 시점의 지연 제약 트리거가 검사한다. 회원 관리 RPC가 없는 동작은 DB에서 직접 상태를 변경해 검증했다.

## 재현

루트에서 npm ci 후 다음 명령을 실행한다. 독립 세션 시험은 별도 의존성을 사용한다. 외부 DB 주소와 운영 키는 사용하지 않는다.

```sh
npm run test:migration
npm test
npm run build
```

Windows에서 한글 설치 경로로 인해 initdb가 실행되지 않으면 영문 임시 경로에 테스트 패키지를 설치한다. PowerShell에서 다음과 같이 실행한다.

```powershell
$deps = Join-Path $env:TEMP 'rally-test-31'
New-Item -ItemType Directory -Path $deps -Force | Out-Null
Copy-Item -Path tests/backend/postgres/package*.json -Destination $deps
npm ci --prefix $deps --ignore-scripts --no-audit --no-fund
npm run test:postgres -- "$deps"
```

영문 경로에서는 npm ci --prefix tests/backend/postgres 후 npm run test:postgres를 실행할 수 있다. [실행기](../../tests/backend/postgres/run.mjs)는 루프백 임시 포트와 무작위 암호를 사용하고 종료 시 테스트 DB를 정리한다.

## 범위와 남은 검증

- 위 네 명령은 로컬에서 통과했다. 출석 중복, GPS 반경, 중복 수납과 장부 접근 제한은 기존 체험판의 npm test에서만 검증했다. MVP 9개 테이블에는 출석과 수납이 없다.
- 독립 DB 세션 시험을 운영 처리량이나 최대 사용자 수 산정에 사용하지 않는다.

## 2026-12-16 · Rally 운영 Supabase 인증 권한 수정 (#42)

초기 두 마이그레이션 적용 후에도 내부 역할에 auth 스키마 USAGE가 없어
회원가입 확인 중 42501이 발생했다. npm run test:migration에서 해당 권한을
회수하여 재현했다. 20261216000300_actor_auth_access.sql은 빈 search_path와
기존 호출 권한을 유지하고 rally.actor()의 JWT 조회만 소유자 권한으로 실행한다.

운영 DB에서 authenticated 역할과 가상 JWT 클레임으로 public.rally_registered()가
미가입 사용자에게 false를 반환함을 확인하고 트랜잭션을 롤백했다.
anon의 가입 조회, authenticated의 actor 직접 실행, rally_member의 auth 접근은
계속 차단된다. 복구 시 후속 마이그레이션에서
`alter function rally.actor() security invoker;`를 적용하면 이전 권한으로
돌아가며 동일한 인증 오류가 재발할 수 있다.

로컬 Supabase 전체 스택, 실제 JWT와 PostgREST, Google·카카오 로그인 재시험,
#17 및 실기기 푸시 검증은 남아 있다. 앱의 rally_api 호출은 프로필 저장 시
save_profile 등 신규 RPC로 전환해야 한다.
