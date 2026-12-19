# Rally MVP v1.2 초기 마이그레이션

2026-12-16 · [#30](https://github.com/inchihyeong/rally/issues/30) · 빈 로컬 DB 검증 완료 · 원격 미적용

## 두 SQL 경로

| 위치 | 대상 | 실행 경로 |
|---|---|---|
| [demo](../../tools/demo/migrations) | 기존 한국어 상태값 기반 13개 테이블 | tools/demo/db.mjs에서 체험판과 기존 테스트에만 사용 |
| [migrations](../../backend/supabase/migrations/20261216000100_mvp.sql) | 신규 [ERD v1.2](ERD.md) 9개 테이블 | tests/backend/migration.test.mjs에서 파일명 오름차순으로 한 트랜잭션에 실행 |

두 경로를 같은 DB에 실행하지 않는다. 기존 DB의 데이터 변환이나 운영 배포 스크립트는 포함하지 않는다. 같은 스키마·역할·함수가 이미 있으면 설치를 중단한다. 기존 구성을 자동으로 덮어쓰지 않는다.

## #31 후속 검증

초기 SQL 다음에 [회원 상태 변경과 회장 무결성](../../backend/supabase/migrations/20261216000200_membership_integrity.sql)을 적용한다. [독립 PostgreSQL 세션 검증 기록](INTEGRITY.md)에서 로컬 결과와 미검증 범위를 확인한다.

## #38 가입 후 내 모임

프론트 배포 전에 [내 모임 조회](../../backend/supabase/migrations/20261216000400_my_clubs.sql)를 적용한다.
인증 사용자가 인자 없이 호출하는 `public.my_clubs()`는 본인이 활동 중인
모임의 `id, name, description, role`을 생성일 역순으로 반환한다. 결과가 없으면
빈 배열을 반환한다. 가입 대기, 정지, 탈퇴한 모임과 초대 코드는 제외한다.
`public.create_club(p_name, p_description)`은 모임과 활동 회장을 함께 등록한다.
반환값 중 홈은 id만 사용한다. 생성 응답이 불확실하면 재시도 전에 목록을 다시 조회한다.

## 재현

저장소 루트에서 의존성을 설치한 상태로 다음 명령을 실행한다.

```sh
npm run test:migration
npm test
npm run build
```

첫 명령은 외부 URL이나 키를 읽지 않는다. 메모리 PGlite에 auth.users, auth.uid(), auth.jwt()와 API 역할만 모의 생성한다. 나머지 두 명령은 기존 데모 회귀 및 프런트 빌드 검증이다.

| 시험 | 로컬 결과 |
|---|---|
| 설치 마지막에 오류를 강제로 발생시키고 ROLLBACK | 스키마·역할·공개 함수 생성 취소 확인 |
| 정상 설치 후 동일 SQL 재실행 | 정상 설치, 중복 스키마에서 거부 |
| DBML 테이블별 컬럼명·순서, FK 수, RLS 및 FORCE, 직접 CRUD 권한 | 9개 테이블, 64개 컬럼, FK 15개 통과 |
| 본인 프로필, 모임 생성, 잘못된 초대, 가입 신청, 타 모임 및 본인 승인 차단 | 통과 |
| 회차 생성 권한, 기본·조기 마감, 다른 모임 조회, 미응답 명단 제한 | 통과 |
| 참석 변경·취소, 만석, 마감, 푸시 응답 토큰 만료 상한과 일회 사용 | 통과 |
| 설치 전 스냅샷을 별도 DB로 복원하고 재설치 | auth 유지, rally 미존재 확인 후 재설치 통과 |

## 현재 RPC 범위

[접근 정책](ACCESS.md)은 목표 설계다. public 진입점은 SECURITY INVOKER이고 rally의 지정된 함수만 소유자 권한으로 실행한다. public 함수명과 파라미터는 SQL 하단을 기준으로 한다.

- 인증 회원은 rally_registered, save_profile, create_club, request_join, review_member, create_event, get_poll, list_unanswered, cast_vote, cancel_vote를 호출한다. 실제 작업은 해당 모임의 역할과 상태로 제한한다.
- 익명 호출은 rally_click만 허용한다. 성공한 응답은 해당 회원·회차의 남은 기기 토큰도 무효화한다. 테스트에서는 발송 완료 상태의 가상 구독과 토큰을 주입한다.
- [후속 RPC와 검증 절차](RPC.md)에 회원·장소·일정·반복 규칙·발송 계약을 정리했다. 체험판 통합 RPC와 신규 함수는 호환되지 않는다.

## 복구와 승인 기준

1. 빈 대상 프로젝트인지, 백업으로 복원할 수 있는지 먼저 확인한다. Supabase 로컬 스택에서 마이그레이션 실행자의 역할 생성·소유권 변경 권한과 기본 권한, 실제 JWT 및 PostgREST 노출 범위를 확인한다. rally는 노출 스키마에 추가하지 않는다.
2. [#31](https://github.com/inchihyeong/rally/issues/31)에서 독립 세션 간 마지막 자리 경합, 일정 취소·토큰 만료와 재시도, 권한 변경을 시험한다. PGlite 순차 시험은 병렬 세션이나 실제 기기 시험을 대신하지 않는다.
3. 대상 프로젝트와 적용 범위를 명시해 별도 승인을 받은 후에만 실행한다. 설치 중 실패하면 전체 트랜잭션을 취소하고 설치 전 상태와 비교한다.
4. 커밋 이후에는 ROLLBACK으로 취소할 수 없다. 쓰기와 발송을 중지하고 사전 백업을 별도 환경에 복원해 이력과 데이터 건수를 대조한다. 이후 쓰기가 있다면 차이를 보존한 후 보정 마이그레이션 또는 복원 전환을 결정한다. 운영 데이터에 임의의 스키마 삭제를 실행하지 않는다.
