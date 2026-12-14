# Rally MVP 데이터 모델

[#27](https://github.com/inchihyeong/rally/issues/27) · 2026-12-15 · 설계안 · Supabase 미적용

[목표 DBML](mvp.dbml) · [DB 네이밍 컨벤션](DB_CONVENTION.md) · [현행 SQL DBML](schema.dbml) · [제품 범위](../product.md)

동호회별 운동 장소를 표시한다. 별도 팀이나 회원 위치 추적 모델은 두지 않는다. 기존 13개 앱 테이블에서 회비와 장부를 제외하고 venues, club_venues를 추가한다. 목표는 앱 13개와 외부 인증 테이블 1개다. 출석과 지도는 후속 기능으로 설계에 포함하되 투표 출시의 선행 조건으로 두지 않는다.

## 1. MVP 관계도

```mermaid
erDiagram
  auth_users ||--o| profiles : authenticates
  clubs ||--o{ members : admits
  profiles ||--o{ members : joins
  clubs ||--o{ club_venues : registers
  venues ||--o{ club_venues : identifies
  clubs ||--o{ rules : defines
  club_venues o|--o{ rules : defaults
  clubs ||--o{ events : hosts
  rules o|--o{ events : generates
  club_venues o|--o{ events : locates
  profiles o|--o{ events : creates
  events ||--o{ votes : receives
  profiles ||--o{ votes : answers
  events ||--o{ attendance : records
  profiles ||--o{ attendance : attends
  profiles o|--o{ attendance : verifies
  profiles ||--o{ devices : subscribes
  devices ||--o{ deliveries : receives
  events ||--o{ deliveries : prompts
  clubs ||--o{ notices : publishes
  clubs ||--o{ history : logs
  profiles o|--o{ history : acts
```

## 2. 장소를 바꾸는 기준

| 운영진 선택 | 저장과 적용 범위 |
|---|---|
| 동호회 대표 장소 변경 | club_venues의 활성 대표를 트랜잭션으로 교체한다. 기존 일정과 규칙은 유지한다. 동호회 지도는 대표 장소를, 일정 지도는 해당 회차만 표시한다. |
| 이번 금요일만 B 체육관으로 변경 | 해당 events의 venue_id와 장소명·주소·안내·좌표 사본을 함께 교체하고 is_venue_overridden을 켠다. 투표와 다른 회차는 유지한다. |
| 선택한 회차부터 반복 장소 변경 | rules의 기본 장소와 이미 생성된 해당 규칙의 대상 회차를 함께 갱신한다. 시작 전이고 취소·개별 변경·출석 시작이 없는 회차만 포함한다. 적용일은 다음 생성 대상보다 늦을 경우 경계 전까지 기존 규칙으로 먼저 생성한다. |
| 장소 미정 | venue_id와 사본 전체를 비운다. 마커와 GPS 출석을 숨기고 수동 출석은 허용한다. 개별로 미정 처리한 회차도 반복 변경에서 보호한다. |

- 같은 체육관을 사용하는 다른 모임을 보호하기 위해 공유 venues의 주소나 좌표를 덮어쓰지 않는다. 정정 시 새 장소를 등록하거나 기존 장소를 선택한다. 별칭·출입 안내는 club_venues에 둔다. 카카오 장소 ID는 선택값이며 직접 등록도 허용한다.
- 장소 삭제는 비활성화로 처리한다. 활성 대표는 모임당 최대 하나로 제한한다. 기존 회차의 장소 사본을 유지한다. 규칙 종료도 비활성화로 처리한다.
- rules와 events의 (club_id, venue_id)는 club_venues를, events의 (club_id, rule_id)는 rules를 복합 FK로 참조한다. club_id는 필수다. 위도는 −90~90, 경도는 −180~180 범위로 두 값이 함께 있어야 한다.
- 지도와 GPS는 같은 회차 사본을 읽는다. 기본 공개 범위는 활동 회원(members)이다. 공개(public)는 명시적으로 허용한 장소명과 지도 좌표만 반환하며 상세 안내와 회원 정보는 제외한다. 기존 RPC는 일반 회원 좌표를 숨기므로 #29에서 권한별 조회를 설계한다.
- 제안한 잠금 기준은 출석 개시 또는 첫 출석 기록 중 빠른 시점이다. 이후 장소 변경은 차단한다. 운영진 변경 이력에는 회차 ID와 변경 전후 장소 ID를 기록한다.

## 3. 투표·출석·푸시

- 화·금·일 규칙은 Asia/Seoul 현지 시각으로 계산한다. 반복 회차는 rule_id와 original_on을 함께 지정하고 조합 중복을 금지한다. 단발 일정은 둘 다 비운다. remind_at < vote_deadline_at ≤ start_at을 유지한다.
- 일정에 투표 하나를 내장한다. votes는 회원·회차당 한 행이다. 참석·불참·미정과 미응답(행 없음)을 구분한다. 첫 응답 경로와 시각은 유지하고 수정 시 source와 updated_at만 응답과 함께 갱신한다.
- attendance는 실제 출석자만 회원·회차당 한 행으로 기록한다. 투표 없이도 출석 가능하다. 활동 회원 자격과 취소 여부를 두 방식 모두 검사한다. checked_by는 GPS 본인 또는 수동 처리 운영진이다. 기록 시 필수이며 계정 삭제 후 NULL을 허용한다.
- method는 gps와 manual만 허용한다. 출석 활성화 시 시작 전후 2시간을 기본 창으로 설정하고 시작 < 종료, 반경 > 0을 검사한다. GPS는 창 내에서 기본 200m를 서버에서 검사한다. 개인 좌표는 저장하거나 로그에 남기지 않는다. 운영진은 위치 확인 실패 시 수동 등록하거나 해제하고 history에 사유와 변경을 남긴다. QR은 보류한다.
- deliveries는 기기·회차·알림 유형별 한 건이다. 최초 유형은 vote_request다. 발송 상태와 재시도 횟수를 기록한다. 발송 성공은 수신 확인을 뜻하지 않는다. 토큰은 마감 이내 만료시키고 사용 후 무효화한다. 여러 기기의 응답도 votes 한 행으로 집계한다.
- 복합 FK 외의 조건부 유일성·범위·권한은 #28~31에서 제약과 RPC로 구현하고 시험한다. 회원 탈퇴 후 이력 보존과 익명화도 적용 전 확정한다.

## 4. 현행 SQL 비교용 물리 ERD

아래는 [기존 마이그레이션](../../supabase/migrations)의 13개 앱 테이블, 72개 컬럼, 20개 FK다. fees와 ledger는 비교용으로만 남긴다. 기존 SQL 전체를 그대로 적용하면 MVP 범위와 달라진다.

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
