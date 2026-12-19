# 시스템 설계와 API 계약

코드 배치와 단계별 이전 계획은 [프로젝트 폴더 구조와 관리 규칙](architecture/project-structure.md)을 따른다.

## 선택 근거

| 결정 | 근거와 한계 |
|---|---|
| 설치 가능한 PWA | 초대 링크와 알림이 같은 URL을 사용한다. 온라인 연결이 필요하며 오프라인 투표는 저장하지 않는다. |
| SQL 함수에 권한과 변경 규칙 집중 | 로컬 체험용 PGlite는 체험 전용 SQL을 실행하고 운영 PostgreSQL은 서비스 마이그레이션을 사용한다. 로컬 auth.uid()는 테스트 계정이며 실제 인증은 Supabase Auth가 담당한다. |
| 한 일정에 투표 하나 | events에 마감·알림을 포함한다. polls를 따로 생성할 때 생기는 누락을 줄인다. 일반 안건 투표는 별도 모델이 필요하다. |
| 현재 모임 스냅샷 반환 | 50명 파일럿에서 조회 코드를 단순화한다. 30초마다 화면이 보일 때 갱신한다. 장기 운영 시 지난 일정과 회계 자료의 페이지 분리가 필요하다. |

## 저장 구조와 권한

rally 스키마 전체에 RLS를 켜고 일반 역할의 직접 접근을 막는다. 공개 RPC는 고정 search_path를 사용한다. SECURITY DEFINER 함수가 소유자 권한으로 작동하므로 멤버십 검사와 반환 필드 제한이 핵심이다. 클라이언트가 전달한 역할을 인증에 사용하지 않는다.

- profiles ↔ members ↔ clubs. 모임별 회장 1명만 허용한다. 회장은 위임 후 일반 회원이 된다. 운영진은 일반 회원만 승인·정지·제외한다. 초대 코드를 바꾸면 기존 링크가 만료된다.
- clubs → rules → events → votes, attendance. 규칙과 원래 날짜, 일정과 회원의 조합이 각각 유일하다. 투표 시 일정 행을 잠그고 정원과 마감을 검사한다. 일정 시각은 한국 현지 시간으로 저장한다.
- fees → ledger. 같은 회원·모임·제목·기한의 중복 부과를 무시한다. fee 외래키의 유일성으로 누적 납부액을 같은 거래에 반영한다. 장부에는 실제 은행 잔액이 없다. history는 회원 변경, 수동 출석, 부과·납부와 거래 정정을 기록한다.
- devices → deliveries ← events. 기기별 endpoint와 구독 키는 일반 조회에 반환하지 않는다. 개인 GPS는 거리 계산 후 폐기한다. 일정에 운영진이 지정한 장소 좌표만 저장한다.

## 호출 규약

첫 인증 후 본인의 프로필 존재 여부는 rally_registered()로 확인한다. 앱은 Supabase의 rally_api(op, p)를 호출한다. 개발용 POST /api/run도 같은 객체를 받는다. p.club은 현재 모임 UUID, p.id는 대상 UUID이다. 성공하면 me, name, club, role, clubs, members, events, notices, fees, ledger, subscribed를 반환한다. 미승인 사용자는 소속 신청 상태만 보인다.

| op | 추가 입력 | 가능 역할 |
|---|---|---|
| load, profile, deleteUser | initial 또는 name | 로그인 계정. 회장은 위임 또는 모임 삭제 후 탈퇴 |
| create, join | name, place, about 또는 code | 로그인 계정 |
| club, rotate, deleteClub | 이름·소개·장소 또는 모임 ID | 회장 |
| member | id, status 또는 role | 회장, 운영진. 권한 지정은 회장 전용 |
| schedule | 아래 예시 | 회장, 총무, 운영진 |
| edit, cancel, stop | 일정 id, 수정 시 start, deadline, remind 등 | 회장, 총무, 운영진 |
| vote, checkin | id와 answer 또는 lat, lng | 활동 회원 본인 |
| attendance | id, uid, present | 회장, 총무, 운영진 |
| notice, removeNotice | title, body, pinned 또는 id | 회장, 총무, 운영진 |
| charge, pay, entry | 부과 대상·기한·금액, 누적 납부액·할인액, 장부 항목 | 회장, 총무 |
| subscribe, unsubscribe | sub 객체 또는 endpoint | 로그인한 기기 소유자 |

```json
{"op":"schedule","p":{"club":"<모임 UUID>","repeat":"weekly","date":"2027-01-01","days":["2","5","0"],"time":"19:00","alarm":"12:00","offset":"0","before":"60","title":"{요일} 정기 운동","place":"제1체육관","cap":"30"}}
```

## 자동 발송 경로

1. 일정 저장 시 56일 앞까지 회차를 확보한다. 이후 Cron이 매분 remind 함수를 호출한다. 규칙별로 생성한 마지막 날짜 다음부터 확장한다.
2. 서비스 역할의 rally_claim이 알림 시각 이상, 마감 전인 회차에서 활동 중인 미응답자의 구독을 찾는다. 100건씩 가져와 5분 동안 다른 실행에서 제외한다.
3. Edge가 10개씩 병렬 전송한다. rally_ack는 성공을 기록하고 404·410 구독을 제거한다. 일시 오류는 5분 후 마감 전까지 재시도한다. 푸시 서비스 수락 이후 DB 기록이 실패하면 중복 발송 가능성이 있다.
4. 서비스 워커는 알림 본문에 일정 링크를 연결한다. 버튼 클릭 시 공개 rally_click에 기기와 회차에 묶인 무작위 UUID를 보낸다. 일반 웹 투표는 로그인과 모임 승인이 필요하다. 알림 응답은 토큰 소지자를 해당 기기 사용자로 본다. 기존 투표가 있으면 덮어쓰지 않는다. 성공하면 토큰을 교체한다.
5. 실패하면 알림에서 결과 확인을 요청한다. 알림을 끄거나 앱에서 정상 로그아웃하면 해당 구독과 토큰이 삭제된다. 브라우저 저장소 삭제만으로 서버 구독이 즉시 해제되지는 않는다.

설정 파일은 frontend/public/sw.js, frontend/src/api.ts, backend/supabase/functions, backend/supabase/migrations에 있다. 운영 키, 구독 데이터, 티켓, 좌표를 진단 로그에 남기지 않는다.

