# Rally 데이터 모델 · 검토안

[#27](https://github.com/inchihyeong/rally/issues/27) · 2026-12-15 · 운영 DB 적용 전

기준은 요구사항 정의서 v0.1, [제품 범위](../product.md), [마이그레이션 3개](../../supabase/migrations)다. 아래 논리도는 업무상 필요한 관계를, 물리도는 로컬 SQL이 실제 허용하는 관계를 나타낸다. [DBML 원본](schema.dbml)은 dbdiagram.io에서 열 수 있다.

## 1. 논리 ERD

한 회원은 여러 모임에서 다른 역할을 가진다. 회차마다 참석 의사와 실제 출석을 따로 기록한다. 알림은 회원의 기기별로 보내되 투표는 회원별로 한 번만 집계한다.

```mermaid
erDiagram
  ACCOUNT ||--o| PROFILE : registers
  PROFILE ||--o{ MEMBERSHIP : joins
  CLUB ||--o{ MEMBERSHIP : admits
  CLUB ||--o{ RECURRENCE : defines
  CLUB ||--o{ SESSION : hosts
  RECURRENCE o|--o{ SESSION : schedules
  SESSION ||--|| POLL : includes
  POLL ||--o{ RESPONSE : receives
  PROFILE ||--o{ RESPONSE : answers
  SESSION ||--o{ CHECKIN : records
  PROFILE ||--o{ CHECKIN : attends
  PROFILE ||--o{ DEVICE : subscribes
  DEVICE ||--o{ DELIVERY : receives
  SESSION ||--o{ DELIVERY : prompts
  CLUB ||--o{ CHARGE : bills
  PROFILE o|--o{ CHARGE : owes
  CLUB ||--o{ ENTRY : owns
  CHARGE o|--o| ENTRY : posts
  CLUB ||--o{ NOTICE : publishes
  CLUB ||--o{ AUDIT : logs
  PROFILE o|--o{ AUDIT : acts
```

## 2. 물리 ERD · 현재 SQL

앱 테이블 13개, 컬럼 72개, 외래키 20개다. 외부 인증 테이블은 auth.users.id만 표시한다. 원은 선택 관계다. 부모가 선택인 경우 SQL에서 외래키 NULL을 허용한다. 전체 타입, PK, UNIQUE, 기본값과 삭제 동작은 DBML에 있으며 CHECK와 조건부 인덱스는 주석으로 보존했다.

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

## 3. MVP 설계 결정

| 요구사항 | 현재 저장 방식과 한계 |
|---|---|
| AUTH-01, CLUB-03~06 | auth.users와 profiles는 같은 UUID를 쓴다. 가입 전에는 프로필이 없을 수 있다. members의 PK는 (club, uid)다. 모임당 초대 코드 하나를 clubs.code에 저장한다. 개별 만료·회수는 후속 과제다. |
| EVT-05, VOTE-01~08 | rules.spec에 반복 옵션을 저장한다. (rule, original)이 중복 생성을 막는다. events의 remind < deadline ≤ start_at으로 투표를 내장한다. 별도 polls는 일반 안건 투표 도입 시 재검토한다. |
| VOTE-05, ATT-01~03 | votes와 attendance 각각 (event, uid)가 PK다. 미응답은 활동 회원 중 votes 행이 없는 경우다. 현장 참석자는 투표 없이도 출석할 수 있다. 개인 좌표는 저장하지 않는다. |
| NOTI-06~07 | devices와 events를 deliveries로 연결한다. (device, event)가 발송 단위다. 토큰은 기기별이며 실제 중복 투표는 회원 PK와 RPC가 방지한다. done은 기기 수신 증명이 아니다. |
| FEE-02~07, ACC-08~09 | fees.paid는 누적 납부액이고 ledger.fee는 UNIQUE다. 부과 1건에 거래는 최대 1건이다. 개별 입금일별 결산이 필요하면 납부 이력 테이블을 분리한다. |
| NOTI-01~03, NFR-13 | notices는 모임별 공지와 고정 여부를 저장한다. history는 수동 출석·권한·납부 등의 변경을 기록한다. |

## 4. 마이그레이션 전 검토할 변경안

아래는 설계 제안이며 기존 SQL에는 반영하지 않았다.

1. **모임 격리** — 모임 소속 데이터의 club과 devices.uid를 필수로 지정한다. events와 rules, ledger와 fees 사이에 모임까지 일치하는 복합 FK를 검토한다. 규칙 종료 시에는 rule만 NULL이 되고 club은 유지되어야 한다.
2. **참여 자격과 보존** — 투표·출석에는 members FK가 없어 RPC가 활동 상태를 검사한다. 회원 내보내기 후에도 이력이 필요하므로 단순 연쇄 삭제를 피한다. 마감 시점 통계가 필요하면 대상 명단을 별도 보존한다.
3. **삭제 정책** — 계정 삭제 시 투표·출석·기기와 발송 이력은 연쇄 삭제되고 fees.uid와 history.actor는 NULL이 된다. history.detail 내부 식별자는 자동 삭제되지 않는다. 모임 삭제 시 장부까지 연쇄 삭제되므로 보존 기간과 익명화 범위를 먼저 확정한다.
4. **무결성** — history에 독립 PK를 추가하고 금액·권한·상태의 NULL을 제한한다. 회장 조건부 인덱스는 최대 한 명만 보장하므로 위임 도중 회장 부재가 생기지 않는지 시험한다.

## 5. 후속 검토 순서

[#28 테이블 정의서](https://github.com/inchihyeong/rally/issues/28) → [#29 접근 정책](https://github.com/inchihyeong/rally/issues/29) → [#30 마이그레이션](https://github.com/inchihyeong/rally/issues/30) → [#31 무결성 시험](https://github.com/inchihyeong/rally/issues/31). 운영 적용은 별도 승인 후 진행한다.
