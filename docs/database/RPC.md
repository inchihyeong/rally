# Rally 모임·일정·발송 RPC

마이그레이션 00500~00800을 파일명 순으로 적용한다. [기존 함수](MIGRATION.md)와 [모임별 접근 기준](ACCESS.md)을 함께 사용한다. 클라이언트는 public 함수만 호출하며 사용자 ID와 권한은 세션에서 판정한다. 아래 표는 SQL의 p_ 접두사를 생략했다. 실제 인자는 각 파일의 public 선언을 따른다.

## [회원과 모임](../../supabase/migrations/20261216000500_roster.sql) · #38

| 함수 | 입력 | 결과와 권한 |
|---|---|---|
| get_club | club | 활동 모임의 id, name, description, role 또는 null |
| list_members | club | id, name, avatar_url, role, status 배열. 활동 회원에게 활동 명단, 운영진 이상에게 신청·정지까지 제공 |
| [invite_status](../../supabase/migrations/20261219000100_invite_status.sql) | code | 본인 기준 name, status(active·pending·inactive·eligible), club_id(활동 회원만). 무효 초대는 null. 초대 화면 배포 전 20261219000100 적용 |
| preview_invite | code | 유효한 초대의 모임명 또는 null |
| my_memberships | 없음 | 본인 신청·정지 상태 배열. 신청 중에만 모임명 포함 |
| request_join | code | 탈퇴·거절 후 일반 회원으로 재신청 가능. 정지 중 불가 |
| get_invite, rotate_invite | club | 회장만 현행 또는 교체된 코드 조회 |
| update_club | club, name, description | 회장만 수정, 성공 여부 |
| set_manager, transfer_owner | club, user, 임면 시 manager | 회장만 활동 회원의 역할 변경. 위임 후 전임자는 일반 회원 |
| set_member_active | club, user, active | 운영진 이상이 일반 회원을 정지·복구. 기존 토큰과 미래 표는 복원하지 않음 |
| leave_club | club | 본인 탈퇴·신청 취소. 회장은 위임 필요 |
| delete_club | club, confirm_name | 회장이 현재 이름을 확인하면 해당 모임 종속 자료까지 삭제. 계정과 기기는 유지 |

## [장소와 일정](../../supabase/migrations/20261216000600_schedule.sql) · #39

- list_venues(club, venue), list_events(club, event, from, until)는 활동 모임의 배열을 반환한다. 선택 ID를 주면 한 건으로 제한한다. 기간은 시작 포함, 끝 제외다.
- save_venue(club, name, latitude, longitude, address, primary, venue)는 장소 ID를 반환한다. 대표 지정 시 기존 대표를 해제한다. deactivate_venue(venue)는 활성 규칙 또는 취소되지 않은 미래 일정에서 사용 중이면 false다.
- 기존 create_event와 save_event(event, title, start, remind, deadline, capacity, venue, note)는 활성 장소만 연결한다. 수정은 전체 값 교체 방식이며 생략한 마감은 시작 시각이다. save_event와 cancel_event(event)는 성공 여부를 반환한다. 원래 날짜와 작성자는 유지한다.

## [반복 일정](../../supabase/migrations/20261216000700_rules.sql) · #40

운영진의 save_rule(club, title, days, venue, capacity, rule)은 생성·수정 시 규칙 ID를 반환한다. list_rules(club)는 배열, stop_rule(rule)은 성공 여부를 반환한다. 중지한 규칙을 저장하면 재개한다.

```json
{
  "2": { "start": "19:00", "remind": "12:00" },
  "5": { "start": "20:00", "remind": "19:00", "days_before": 1, "early": 30 },
  "7": { "start": "09:00", "remind": "07:00" }
}
```

days의 키는 ISO 요일(월 1~일 7), 시각은 서울 기준이다. days_before는 당일 0 또는 전날 1, early는 시작 전 분 단위이며 기본값은 각각 0이다.

서버의 expand_rules(p_through, p_from)는 양 끝 날짜를 포함하며 시작일 기본값은 서울 오늘이다. 날짜 차이는 최대 366일이다. 생성 수를 반환한다. 마지막 생성 기준일 이후만 생성하며 기존 회차는 개별 편집한다. 오류 시 같은 기간으로 재실행한다. 정기 호출 설정은 #11에서 진행한다.

## [기기와 푸시](../../supabase/migrations/20261216000800_push.sql) · #41

- register_device(subscription)는 본인의 Web Push 구독을 저장하고 기기 ID를 반환한다. device_registered(endpoint), remove_device(endpoint)는 본인 기기의 등록·삭제 여부를 반환한다. 삭제 시 해당 기기의 발송 토큰도 삭제된다.
- 서버 전용 rally_claim()은 미응답 활동 회원에 한해 최대 100개 작업을 선점한다. 각 작업의 sub, ttl, token, club, event, title, body는 발송기에만 전달한다. 발송 직전 can_send(p_token)으로 재확인한다.
- rally_ack(sent, expired)는 성공 및 만료 토큰 배열을 받아 성공 기록과 만료 기기 삭제를 처리한다. 미확인 건은 마감 전 2분 간격으로 최대 3회 추가 시도하며 재선점 시 이전 토큰은 폐기한다. 전송 성공 후 응답 기록이 유실되면 알림이 중복될 수 있다.
- 운영 서비스 워커는 rally_click(p_token, p_answer)에 attending 또는 late를 전송한다. 구독과 토큰은 로그에 기록하지 않는다.

## 검증 및 적용 순서

[로컬 PostgreSQL 실행법](INTEGRITY.md)에 따라 npm run test:postgres를 실행한다. [통합 시험](../../tests/postgres/rpcs.mjs)은 독립 연결에서 회원·일정·반복 생성·푸시 흐름을 확인한다. npm run test:migration으로 설치 실패 시 롤백과 복원 후 재적용을 확인한다.

운영 적용 전 별도 승인과 백업을 확인한다. DB 적용과 권한 검증 후에 서비스 워커와 발송 함수를 배포한다. 실계정 PostgREST와 실기기 수신을 검증한 뒤에만 스케줄을 켠다. 오류 시 스케줄을 중지하고 변경된 클라이언트와 발송기를 이전 버전으로 복구한다. 커밋된 데이터 보정은 후속 마이그레이션으로 처리한다.
