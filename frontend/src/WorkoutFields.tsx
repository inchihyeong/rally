import { useState } from "react";
export type Venue = {
  id: string;
  name: string;
  address: string | null;
  latitude: number;
  longitude: number;
  is_primary: boolean;
  is_active: boolean;
};
export type Day = {
  start: string;
  remind: string;
  days_before?: number;
  early?: number;
};
export type Rule = {
  id: string;
  venue_id: string | null;
  is_active: boolean;
  expanded_through_on: string | null;
  schedule_spec: {
    title: string;
    capacity: number | null;
    days: Record<string, Day>;
  };
};
export type Workout = {
  id: string;
  venue_id: string | null;
  title: string;
  start_at: string;
  remind_at: string;
  vote_deadline_at: string;
  capacity: number | null;
  note: string | null;
  is_cancelled: boolean;
};
export type Editor =
  | { kind: "venue"; item?: Venue }
  | { kind: "rule"; item?: Rule }
  | { kind: "event"; item?: Workout };
export const weekdays = ["월", "화", "수", "목", "금", "토", "일"];
const kst = (date: string) =>
  new Date(Date.parse(date) + 9 * 3600000).toISOString().slice(0, 16);
export function VenueFields({
  venue,
  first,
}: {
  venue?: Venue;
  first: boolean;
}) {
  const [lat, setLat] = useState(String(venue?.latitude ?? ""));
  const [lng, setLng] = useState(String(venue?.longitude ?? ""));
  const [hint, setHint] = useState("");
  function locate() {
    const fail = () =>
      setHint("위치를 확인하지 못했어요. 좌표를 직접 입력해 주세요.");
    if (!navigator.geolocation) return fail();
    setHint("위치를 확인하고 있어요.");
    navigator.geolocation.getCurrentPosition(
      ({ coords }) => {
        setLat(coords.latitude.toFixed(6));
        setLng(coords.longitude.toFixed(6));
        setHint("좌표를 확인한 뒤 저장해 주세요.");
      },
      fail,
      { timeout: 10000, enableHighAccuracy: true },
    );
  }
  return (
    <>
      <label>
        장소 이름
        <input
          name="name"
          defaultValue={venue?.name}
          required
          maxLength={100}
        />
      </label>
      <label>
        주소 (선택)
        <input name="address" defaultValue={venue?.address ?? ""} />
      </label>
      <p>
        운동 장소의 좌표를 입력하세요. 현장이라면 현재 위치를 불러올 수 있어요.
        저장한 좌표는 모임 회원이 조회할 수 있어요.
      </p>
      <button type="button" onClick={locate}>
        현재 위치 사용
      </button>
      {hint && <p role="status">{hint}</p>}
      <div className="timePair">
        <label>
          위도
          <input
            name="lat"
            required
            type="number"
            min="-90"
            max="90"
            step="any"
            value={lat}
            onChange={(e) => setLat(e.target.value)}
          />
        </label>
        <label>
          경도
          <input
            name="lng"
            required
            type="number"
            min="-180"
            max="180"
            step="any"
            value={lng}
            onChange={(e) => setLng(e.target.value)}
          />
        </label>
      </div>
      <label>
        <input
          type="checkbox"
          name="primary"
          defaultChecked={venue?.is_primary ?? first}
        />
        대표 장소로 설정
      </label>
    </>
  );
}

export function ScheduleFields({
  editor,
  venues,
}: {
  editor: Exclude<Editor, { kind: "venue" }>;
  venues: Venue[];
}) {
  const event = editor.kind === "event" ? editor.item : undefined;
  const spec = editor.kind === "rule" ? editor.item?.schedule_spec : undefined;
  const [selected, select] = useState(Object.keys(spec?.days ?? {}));
  const place = editor.item?.venue_id;
  return (
    <>
      <label>
        운동 이름
        <input
          required
          name="title"
          maxLength={100}
          defaultValue={
            spec?.title ??
            event?.title ??
            (editor.kind === "rule" ? "정기 운동" : "")
          }
        />
      </label>
      <label>
        운동 장소
        <select
          required
          name="venue"
          defaultValue={
            place && !venues.some((v) => v.id === place)
              ? ""
              : (place ?? venues[0].id)
          }
        >
          <option value="" disabled>
            장소를 선택하세요
          </option>
          {venues.map((v) => (
            <option key={v.id} value={v.id}>
              {v.name}
              {v.is_primary ? " (대표)" : ""}
            </option>
          ))}
        </select>
      </label>
      <label>
        정원 (비우면 제한 없음)
        <input
          type="number"
          name="capacity"
          min="1"
          max="2147483647"
          defaultValue={spec?.capacity ?? event?.capacity ?? ""}
        />
      </label>
      <p>한국 시간 기준입니다. 알림은 투표 마감 전에 설정하세요.</p>
      {editor.kind === "event" ? (
        <>
          <label>
            운동 시작
            <input
              required
              type="datetime-local"
              name="start"
              defaultValue={event ? kst(event.start_at) : ""}
            />
          </label>
          <label>
            알림 시각
            <input
              required
              type="datetime-local"
              name="remind"
              defaultValue={event ? kst(event.remind_at) : ""}
            />
          </label>
          <label>
            투표 마감 (비우면 운동 시작 시각)
            <input
              type="datetime-local"
              name="deadline"
              defaultValue={event ? kst(event.vote_deadline_at) : ""}
            />
          </label>
        </>
      ) : (
        <>
          <strong>매주 운동할 요일</strong>
          <div className="weekdayPick">
            {weekdays.map((day, i) => {
              const id = String(i + 1);
              return (
                <label key={id}>
                  <input
                    type="checkbox"
                    name="day"
                    value={id}
                    checked={selected.includes(id)}
                    onChange={(e) =>
                      select(
                        e.target.checked
                          ? [...selected, id]
                          : selected.filter((d) => d !== id),
                      )
                    }
                  />
                  <span>{day}</span>
                </label>
              );
            })}
          </div>
          {weekdays.map((day, i) => {
            const id = String(i + 1),
              d = spec?.days[id];
            return (
              selected.includes(id) && (
                <div key={id} className="workoutRow">
                  <strong>{day}요일</strong>
                  <div className="timePair">
                    <label>
                      운동 시작
                      <input
                        type="time"
                        required
                        name={"start" + id}
                        defaultValue={d?.start ?? "19:00"}
                      />
                    </label>
                    <label>
                      시작 전 마감(분)
                      <input
                        required
                        type="number"
                        min="0"
                        max="9999"
                        name={"early" + id}
                        defaultValue={d?.early ?? 0}
                      />
                    </label>
                    <label>
                      알림 날짜
                      <select
                        name={"before" + id}
                        defaultValue={d?.days_before ?? 0}
                      >
                        <option value="0">당일</option>
                        <option value="1">전날</option>
                      </select>
                    </label>
                    <label>
                      알림 시각
                      <input
                        required
                        type="time"
                        name={"remind" + id}
                        defaultValue={d?.remind ?? "12:00"}
                      />
                    </label>
                  </div>
                </div>
              )
            );
          })}
        </>
      )}
    </>
  );
}
