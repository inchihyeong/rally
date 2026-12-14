# Rally DB 네이밍 컨벤션

[MVP ERD](ERD.md)와 [목표 DBML](mvp.dbml)에 적용한다. 기존 SQL·RPC의 이름은 마이그레이션 단계까지 유지한다.

| 대상 | 규칙 | 예시 |
|---|---|---|
| 스키마와 식별자 | 소문자 영문 snake_case, 따옴표가 필요한 이름과 임의 약어 금지 | rally.club_venues |
| 테이블 | 복수 명사, 집합·불가산 명사는 그대로 사용 | events, attendance, history |
| 기본키 | 독립 엔티티는 id UUID, 관계는 중복을 막는 자연 복합키 | votes(event_id, user_id) |
| 외래키 | 단수 대상명 + _id. 사용자 참조는 user_id, 행위자는 역할로 구분 | venue_id, actor_id, checked_by, created_by |
| 인증 | profiles.id는 auth.users.id를 공유 | 별도 user_id 없음 |
| 일시·날짜 | 실제 시각은 timestamptz와 _at, 날짜는 date와 _on | start_at, joined_on |
| 반복 설정 | 지역 시각은 _time, 시간대는 time_zone, 날짜 차이는 _day_offset | reminder_day_offset |
| 참거짓 | is_, has_, can_ 중 하나로 시작하고 NULL 금지 | is_primary, is_cancelled |
| 수치 | 단위를 붙이고 위도·경도는 전체 이름 사용 | attendance_radius_m, latitude, longitude |
| 상태 값 | 신규 내부 코드는 소문자 snake_case, 표시 문구는 UI에서 변환 | gps, manual, vote_request |
| 제약·인덱스 | pk_, fk_, uq_, ck_, idx_ 뒤에 테이블과 구분 기준을 명시 | uq_club_venues_primary, fk_events_club_venue |

## 현행 SQL에서 전환할 이름

| 범위 | 현재 → 목표 |
|---|---|
| 공통 | club → club_id, uid → user_id, event → event_id, device → device_id, created → created_at |
| clubs / members | about → description, code → invite_code, joined → joined_on |
| rules | spec → schedule_spec, expanded → expanded_through_on |
| events | rule → rule_id, original → original_on, place → venue_name, lat/lng → latitude/longitude, cap → capacity, deadline → vote_deadline_at, remind → remind_at, cancelled → is_cancelled |
| devices / deliveries | sub → subscription, token → response_token, retry → retry_at |
| notices / history | pinned → is_pinned, actor → actor_id |

clubs.place는 등록 장소와 대표 표시로 분리한다. deliveries.done은 status와 sent_at으로 전환한다. 둘 다 단순 이름 변경으로 처리할 수 없다. 과거 발송 시각을 모르면 임의 생성하지 않는다.

기존 한국어 역할·상태·투표값 전환 시 SQL 제약, RPC 입출력, 프론트 타입, 푸시 처리와 테스트를 함께 대조한다. 기존 한국 시각은 Asia/Seoul 기준임을 확인하고 변환한다. created_at은 최초 기록 시각을 유지하고 updated_at은 수정 시 서버에서 갱신한다.
