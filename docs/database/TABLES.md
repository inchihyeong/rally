# Rally MVP 테이블 정의서 v1.2

**설계 확정 · Supabase 미적용**　앱 테이블 9개 / 컬럼 64개 / FK 15개
[GitHub #28](https://github.com/inchihyeong/rally/issues/28) · [기준 DBML](https://github.com/inchihyeong/rally/blob/9938aa7/docs/database/mvp.dbml)

## 읽는 법
PostgreSQL의 rally 스키마 기준이다. auth.users는 외부 인증 참조로만 집계한다. 필수는 NULL 금지를 뜻한다. 기본값이 없으면 —로 표시한다. 복합키는 아래 키 목록에서 한 묶음으로 읽는다. 시각은 timestamptz로 저장하고 Asia/Seoul 기준으로 표시한다. updated_at의 now()는 생성 기본값이므로 수정 시 서버가 갱신한다.

타입·키·기본값은 v1.2 DBML 기준이다. 표 아래 업무 규칙은 마이그레이션과 RPC에서 구현하고 확인할 항목이다. 현재 로컬 SQL과 구조가 다르다.

## 01　사용자 프로필 · profiles

| 컬럼 | 타입 | 필수 | 기본값 | 의미 |
|---|---|---|---|---|
| `id` | uuid | 예 | — | 인증 계정 ID · PK |
| `name` | varchar(40) | 예 | — | 이름 |
| `avatar_url` | text | 아니요 | — | 프로필 이미지 URL |
| `created_at` | timestamptz | 예 | `now()` | 가입 시각 |

- FK　`profiles.id → auth.users.id`

id는 auth.users.id와 같은 값이다. 이름은 공백 제거 후 1~40자로 제한한다.

## 02　동호회 · clubs

| 컬럼 | 타입 | 필수 | 기본값 | 의미 |
|---|---|---|---|---|
| `id` | uuid | 예 | `gen_random_uuid()` | 모임 ID · PK |
| `name` | varchar(60) | 예 | — | 모임 이름 |
| `description` | text | 아니요 | — | 소개 |
| `invite_code` | varchar(32) | 예 | — | 초대 코드 · UNIQUE |
| `created_at` | timestamptz | 예 | `now()` | 생성 시각 |
| `updated_at` | timestamptz | 예 | `now()` | 수정 시각 |

초대 코드는 서버에서 생성하고 재발급 시 이전 값을 무효화한다. 이름은 공백 제거 후 1~60자다.

## 03　모임 회원 · members

| 컬럼 | 타입 | 필수 | 기본값 | 의미 |
|---|---|---|---|---|
| `club_id` | uuid | 예 | — | 모임 ID |
| `user_id` | uuid | 예 | — | 회원 ID |
| `role` | varchar(20) | 예 | 'member' | 권한 |
| `status` | varchar(20) | 예 | 'pending' | 가입 상태 |
| `joined_on` | date | 아니요 | — | 가입 승인일 |

- 키와 인덱스　(club_id, user_id) PK · (club_id, status) · user_id
- FK　`members.club_id → clubs.id`
- FK　`members.user_id → profiles.id`

role은 owner·manager·member, status는 pending·active·inactive·withdrawn이다. 가입 대기 중 승인일은 NULL이다. 모임당 회장은 최대 한 명으로 제한하고 위임은 한 트랜잭션에서 처리한다.

## 04　운동 장소 · club_venues

| 컬럼 | 타입 | 필수 | 기본값 | 의미 |
|---|---|---|---|---|
| `id` | uuid | 예 | `gen_random_uuid()` | 장소 ID · PK |
| `club_id` | uuid | 예 | — | 모임 ID |
| `name` | varchar(100) | 예 | — | 장소명 |
| `address` | text | 아니요 | — | 주소 |
| `latitude` | double precision | 예 | — | 위도 |
| `longitude` | double precision | 예 | — | 경도 |
| `is_primary` | boolean | 예 | false | 대표 장소 |
| `is_active` | boolean | 예 | true | 사용 가능 여부 |

- 키와 인덱스　(club_id, id) UNIQUE
- FK　`club_venues.club_id → clubs.id`

위도 −90~90, 경도 −180~180. 활성 대표 장소는 모임당 최대 하나다. 장소가 바뀌면 새 행을 만들고 기존 장소를 비활성화한다. 과거 일정 참조는 유지한다.

## 05　반복 규칙 · rules

| 컬럼 | 타입 | 필수 | 기본값 | 의미 |
|---|---|---|---|---|
| `id` | uuid | 예 | `gen_random_uuid()` | 규칙 ID · PK |
| `club_id` | uuid | 예 | — | 모임 ID |
| `venue_id` | uuid | 아니요 | — | 기본 장소 ID |
| `schedule_spec` | jsonb | 예 | — | 반복 요일 및 알림 설정 |
| `expanded_through_on` | date | 아니요 | — | 마지막 생성 기준일 |
| `is_active` | boolean | 예 | true | 자동 생성 여부 |

- 키와 인덱스　(club_id, id) UNIQUE
- FK　`rules.club_id → clubs.id`
- FK　`rules.(club_id, venue_id) → club_venues.(club_id, id)`

기본 장소 변경은 새 회차부터 반영한다. 기존 일정은 개별 수정한다. 규칙은 삭제 대신 비활성화한다.

## 06　운동 일정 · events

| 컬럼 | 타입 | 필수 | 기본값 | 의미 |
|---|---|---|---|---|
| `id` | uuid | 예 | `gen_random_uuid()` | 회차 ID · PK |
| `club_id` | uuid | 예 | — | 모임 ID |
| `rule_id` | uuid | 아니요 | — | 반복 규칙 ID |
| `original_on` | date | 아니요 | — | 원래 예정일 |
| `venue_id` | uuid | 아니요 | — | 회차별 장소 ID |
| `title` | varchar(100) | 예 | — | 운동 제목 |
| `note` | text | 아니요 | — | 안내 문구 |
| `start_at` | timestamptz | 예 | — | 운동 시작 |
| `vote_deadline_at` | timestamptz | 예 | — | 투표 마감 |
| `remind_at` | timestamptz | 예 | — | 알림 예약 시각 |
| `capacity` | integer | 아니요 | — | 정원, NULL이면 무제한 |
| `is_cancelled` | boolean | 예 | false | 취소 여부 |
| `created_by` | uuid | 아니요 | — | 생성자, 자동 생성 시 생략 가능 |
| `created_at` | timestamptz | 예 | `now()` | 생성 시각 |
| `updated_at` | timestamptz | 예 | `now()` | 수정 시각 |

- 키와 인덱스　(rule_id, original_on) UNIQUE · (club_id, start_at) · remind_at
- FK　`events.club_id → clubs.id`
- FK　`events.(club_id, rule_id) → rules.(club_id, id)`
- FK　`events.(club_id, venue_id) → club_venues.(club_id, id)`
- FK　`events.created_by → profiles.id`

rule_id와 original_on은 단발일 때 모두 NULL, 반복일 때 모두 필수다. 동일 규칙은 하루 한 회차만 생성한다. 운동 시작 시각이 기본 마감이다. 운영진은 시작 전으로만 앞당길 수 있다. 알림 시각은 마감보다 빨라야 한다. 마감 시각부터는 등록·변경·취소를 막되 투표하지 않아도 현장 참여가 가능하다. 정원은 양수 또는 NULL이다.

## 07　참석 투표 · votes

| 컬럼 | 타입 | 필수 | 기본값 | 의미 |
|---|---|---|---|---|
| `event_id` | uuid | 예 | — | 회차 ID |
| `user_id` | uuid | 예 | — | 응답 회원 ID |
| `answer` | varchar(20) | 예 | — | 응답 |
| `first_source` | varchar(20) | 예 | — | 최초 경로 |
| `source` | varchar(20) | 예 | — | 최종 경로 |
| `created_at` | timestamptz | 예 | `now()` | 최초 응답 시각 |
| `updated_at` | timestamptz | 예 | `now()` | 최종 응답 시각 |

- 키와 인덱스　(event_id, user_id) PK · user_id
- FK　`votes.event_id → events.id`
- FK　`votes.user_id → profiles.id`

attending(참석)과 late(늦게 참석)만 저장하며 두 응답 모두 정원에 포함한다. 마감 전에는 본인이 변경하거나 취소할 수 있다. 취소는 행 삭제이며 다시 응답하면 최초 경로와 시각을 새로 기록한다. 행이 없으면 마감 전 미응답, 이후 불참 간주다. 실제 출석 기록과 구분한다. 두 참석 명단은 활동 회원에게, 별도 미응답 명단은 운영진에게만 표시한다. 경로는 web·push이며 변경 시 최초 경로와 시각은 유지한다.

## 08　푸시 구독 · devices

| 컬럼 | 타입 | 필수 | 기본값 | 의미 |
|---|---|---|---|---|
| `id` | uuid | 예 | `gen_random_uuid()` | 기기 등록 ID · PK |
| `user_id` | uuid | 예 | — | 소유 회원 ID |
| `subscription` | jsonb | 예 | — | Web Push 구독 객체 |
| `endpoint` | text | 예 | — | 구독 주소 · UNIQUE |
| `created_at` | timestamptz | 예 | `now()` | 등록 시각 |

- 키와 인덱스　user_id
- FK　`devices.user_id → profiles.id`

subscription은 endpoint와 keys(p256dh, auth)를 포함한다. 별도 endpoint 컬럼과 일치시킨다. 구독 정보는 일반 회원 조회 및 로그에서 제외한다.

## 09　푸시 발송 · deliveries

| 컬럼 | 타입 | 필수 | 기본값 | 의미 |
|---|---|---|---|---|
| `device_id` | uuid | 예 | — | 기기 등록 ID |
| `event_id` | uuid | 예 | — | 회차 ID |
| `response_token` | uuid | 아니요 | `gen_random_uuid()` | 일회용 응답 토큰 · UNIQUE |
| `expires_at` | timestamptz | 예 | — | 토큰 만료 시각 |
| `status` | varchar(20) | 예 | 'pending' | 발송 상태 |
| `retry_at` | timestamptz | 아니요 | — | 다음 재시도 시각 |
| `retry_count` | integer | 예 | 0 | 재시도 횟수 |
| `sent_at` | timestamptz | 아니요 | — | 발송 성공 시각 |

- 키와 인덱스　(device_id, event_id) PK · (status, retry_at) · event_id
- FK　`deliveries.device_id → devices.id`
- FK　`deliveries.event_id → events.id`

pending → processing → sent 또는 failed. retry_count는 0 이상이다. 마감 전에만 재시도하고 만료 시각은 마감보다 늦을 수 없다. 응답 저장과 토큰 무효화를 함께 처리한다. sent는 기기 수신을 보장하지 않는다.

## 반복 설정 예시 · 제안
요일은 월요일 1부터 일요일 7까지다. 화·금과 일요일의 시간이 다르면 규칙을 분리한다. 아래 키는 v1.2 제안이며 기존 로컬 RPC의 키와 매핑이 필요하다.
```json
{"frequency":"weekly","weekdays":[2,5],"start_time":"19:00","reminder_time":"12:00","reminder_day_offset":0,"vote_deadline_minutes_before":0,"time_zone":"Asia/Seoul"}
```

## 삭제와 개인정보 보존 · 운영 전 승인 필요

| 상황 | 처리 제안 |
|---|---|
| 계정 삭제 | auth.users → profiles → members·votes·devices는 CASCADE. events.created_by는 SET NULL. 삭제 후 과거 투표 집계가 변한다. |
| 모임 탈퇴 | 해당 모임의 접근과 알림을 즉시 중지한다. 재가입 시 과거 응답 연결 여부와 보존 기간을 확정하기 전 무기한 보관하지 않는다. |
| 일정 취소 | 취소 플래그를 켜고 발송·응답을 차단한다. 승인된 영구 삭제 시 해당 votes·deliveries는 CASCADE. |
| 모임·장소·규칙 삭제 | 연결된 자식이 있으면 RESTRICT. 모임 삭제는 별도 확인 후 의존 데이터부터 정리한다. |
| 구독 해제·만료 | 기기 구독을 제거하고 연결된 deliveries를 CASCADE 처리한다. 사용·만료 토큰은 NULL 처리한다. |
| 백업 및 로그 | 구독 키·토큰·초대 코드는 로그에 남기지 않는다. 운영 전 백업 만료일과 탈퇴 데이터 파기 기한을 별도 확정한다. |

## 구현 검증
- 같은 모임의 규칙·장소만 참조하도록 복합 FK를 검증한다.
- 웹과 푸시 모두 활동 회원 본인, 취소 여부, 마감, 정원을 서버에서 재확인한다.
- 중복 생성·동시 응답·토큰 재사용·회장 위임 실패를 시험한다. [접근 정책 #29](https://github.com/inchihyeong/rally/issues/29)에서 권한을 구체화한다.
