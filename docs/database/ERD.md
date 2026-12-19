# Rally MVP ERD v1.2

2026-12-15 설계 확정 · [#27](https://github.com/inchihyeong/rally/issues/27) · Supabase 미적용

[확정 DBML](mvp.dbml) · [DB 네이밍](DB_CONVENTION.md) · [제품 범위](../product.md)

화·금·일 운동 일정 생성부터 미응답 회원의 푸시 투표까지를 첫 배포 범위로 한다. 앱 테이블 **9개**, 컬럼 **64개**, 외래키 **15개**다. 외부 auth.users는 테이블·컬럼 집계에서 제외하되 인증 참조는 외래키 수에 포함한다.

## 1. 확정 관계도

```mermaid
erDiagram
  auth_users ||--o| profiles : authenticates
  clubs ||--o{ members : admits
  profiles ||--o{ members : joins
  clubs ||--o{ club_venues : registers
  clubs ||--o{ rules : defines
  club_venues o|--o{ rules : defaults
  clubs ||--o{ events : hosts
  rules o|--o{ events : generates
  club_venues o|--o{ events : locates
  profiles o|--o{ events : creates
  events ||--o{ votes : receives
  profiles ||--o{ votes : answers
  profiles ||--o{ devices : subscribes
  devices ||--o{ deliveries : receives
  events ||--o{ deliveries : prompts
```

| 테이블 | 컬럼 | 책임 |
|---|---:|---|
| profiles | 4 | 인증 ID와 같은 UUID로 프로필 관리 |
| clubs | 6 | 모임과 초대 코드 |
| members | 5 | 모임별 가입 상태와 역할 |
| club_venues | 8 | 모임 전용 장소명·주소·좌표·대표 및 활성 여부 |
| rules | 6 | 반복 설정과 생성 완료 기준일 |
| events | 15 | 운동 회차와 장소·투표 마감·알림 시각 |
| votes | 7 | 회원별 응답과 최초·최종 경로 및 시각 |
| devices | 5 | 회원별 Web Push 구독 |
| deliveries | 8 | 기기별 발송 상태·재시도·응답 토큰 |

## 2. 장소와 반복 일정

- 같은 체육관도 모임별로 독립 등록한다. 주소나 좌표가 바뀌면 새 장소를 등록하고 기존 장소는 is_active를 false로 바꾼다. 비활성 장소는 과거 일정에서 조회할 수 있지만 신규 선택에서는 제외한다. 대표 장소는 활성 장소 중 모임당 최대 하나다.
- 이번 금요일만 변경할 때는 해당 events.venue_id만 바꾼다. rules.venue_id를 변경하면 이후 새로 생성하는 회차에 적용한다. 이미 생성된 회차는 개별 수정한다. 장소 미정은 NULL이다.
- rules와 events의 (club_id, venue_id)는 club_venues의 (club_id, id)를 참조한다. events의 (club_id, rule_id)는 rules의 (club_id, id)를 참조한다. 모임 간 잘못된 연결을 막는다.
- schedule_spec은 Asia/Seoul 현지 시간으로 해석한다. 반복 회차는 rule_id와 original_on을 함께 지정하고 조합 중복을 막는다. 단발 일정은 둘 다 비운다. 한 규칙에서 같은 날짜에 두 회차를 만들지 않는다.

## 3. 투표와 푸시

운동 시작 시각이 기본 마감이다. 운영진은 시작 전으로만 앞당길 수 있다. 알림 시각은 마감보다 빨라야 한다. 마감 시각부터는 등록·변경·취소를 막되 투표하지 않아도 현장 참여가 가능하다. 두 선택지를 담은 최초 알림만 기기별 1회 보내며 수동 재알림은 제외한다. 예상 도착 시각은 수집하지 않는다.

- 회차당 운동 투표 하나를 둔다. votes의 (event_id, user_id)로 한 회원의 응답을 한 번만 집계한다. attending(참석)과 late(늦게 참석)만 저장하며 두 응답 모두 정원에 포함한다. 마감 전에는 본인이 변경하거나 취소할 수 있다. 취소는 행 삭제이며 다시 응답하면 최초 경로와 시각을 새로 기록한다. 행이 없으면 마감 전 미응답, 이후 불참 간주다. 실제 출석 기록과 구분한다. 두 참석 명단은 활동 회원에게, 별도 미응답 명단은 운영진에게만 표시한다. 경로는 web·push이며 변경 시 최초 경로와 시각은 유지한다.
- 미응답 활동 회원의 기기별로 최초 알림을 예약한다. deliveries의 (device_id, event_id)는 기기별 작업을 하나로 제한한다. 재시도는 같은 행에서 처리한다. sent_at은 발송 성공 시각이며 기기 수신 여부는 알 수 없다.
- 요청 처리 시 활동 회원 여부, 본인, 정원, 취소와 마감을 재검사한다. 즉시 투표 토큰은 기기 소유자와 회차에 연결하며 마감 이내에 만료한다. 사용 후 무효화와 응답 저장은 한 트랜잭션에서 처리한다.

## 4. 구현 전 검증 항목

[RLS 및 RPC 접근 정책 설계](ACCESS.md)에서 역할별 권한과 검증 시나리오를 확인한다.

DBML의 설명은 실행되는 제약이 아니다. #28~31에서 아래 항목을 정의하고 시험한다.

- 역할·상태·응답·경로의 허용값, 위도와 경도 범위, 양수 정원 또는 NULL, 음수가 아닌 재시도 횟수
- remind_at < vote_deadline_at ≤ start_at, 반복 생성 재실행과 동시 투표 처리
- 모임별 회장과 대표 장소의 조건부 유일성, 비활성 장소를 참조하는 규칙의 교체 또는 중지
- 모임별 접근 권한, 회원 탈퇴와 구독 해제 시 이력 보존, 만료 토큰 거부

[신규 DB 설치와 복구 검증](MIGRATION.md) · [v1.2 마이그레이션](../../backend/supabase/migrations/20261216000100_mvp.sql)

## 5. 기존 SQL과의 차이

[현행 SQL DBML](schema.dbml)은 [로컬 마이그레이션](../../tools/demo/migrations)의 비교 자료다. 앱 테이블 13개, 컬럼 72개, 외래키 20개로 v1.2와 다르다. 기존 SQL을 그대로 적용하지 않는다. 출석·공지·변경 이력·회비·장부는 후속 범위다. 카카오맵 연동은 장소 좌표를 활용해 추후 구현한다.

```mermaid
erDiagram
  auth_users ||--o| profiles : id
  clubs ||--o{ members : club
  profiles ||--o{ members : uid
  clubs o|--o{ rules : club
  clubs o|--o{ events : club
  rules o|--o{ events : rule
  events ||--o{ votes : event
  profiles ||--o{ votes : uid
  events ||--o{ attendance : event
  profiles ||--o{ attendance : uid
  profiles o|--o{ devices : uid
  devices ||--o{ deliveries : device
  events ||--o{ deliveries : event
  clubs o|--o{ notices : club
  clubs o|--o{ fees : club
  profiles o|--o{ fees : uid
  clubs o|--o{ ledger : club
  fees o|--o| ledger : fee
  clubs o|--o{ history : club
  profiles o|--o{ history : actor
```

[#28 테이블 정의서](https://github.com/inchihyeong/rally/issues/28) → [#29 접근 정책](https://github.com/inchihyeong/rally/issues/29) → [#30 마이그레이션](https://github.com/inchihyeong/rally/issues/30) → [#31 무결성 시험](https://github.com/inchihyeong/rally/issues/31). 운영 적용은 별도 승인 후 진행한다.
