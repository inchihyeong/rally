import { useRef, useState, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { Settings, X } from "lucide-react";
import { scheduleTime } from "./UpcomingEvents";

import {
  VenueFields,
  ScheduleFields,
  weekdays,
  type Venue,
  type Day,
  type Workout,
  type Rule,
  type Editor,
} from "./WorkoutFields";
import "./workouts.css";
const minutes = (time: string) =>
  Number(time.slice(0, 2)) * 60 + Number(time.slice(3));

export function WorkoutSettings({
  db,
  club,
  refresh,
}: {
  db: SupabaseClient;
  club: string;
  refresh: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [venues, setVenues] = useState<Venue[]>([]);
  const [rules, setRules] = useState<Rule[]>([]);
  const [events, setEvents] = useState<Workout[]>([]);
  const [editor, setEditor] = useState<Editor | null>(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [ready, setReady] = useState(false);
  const active = venues.filter((v) => v.is_active);
  function edit(next: Editor | null) {
    setEditor(next);
    setError("");
    setNotice("");
    dialog.current?.scrollTo(0, 0);
  }
  async function load(message = "") {
    setBusy(true);
    setReady(false);
    edit(null);
    const args = { p_club: club };
    const [places, weekly, upcoming] = await Promise.all([
      db.rpc("list_venues", args),
      db.rpc("list_rules", args),
      db.rpc("list_events", { ...args, p_from: new Date().toISOString() }),
    ]);
    setBusy(false);
    if (places.error || weekly.error || upcoming.error) {
      setError(message + " 설정을 불러오지 못했어요. 다시 확인해 주세요.");
      return;
    }
    setVenues(places.data);
    setRules(weekly.data);
    setEvents(upcoming.data.filter((e: Workout) => !e.is_cancelled));
    setReady(true);
    setNotice(message);
  }
  async function save(
    method: string,
    args: Record<string, unknown>,
    message: string,
  ) {
    if (busy) return;
    setBusy(true);
    setError("");
    setNotice("");
    const { data, error } = await db.rpc(method, args);
    if (error || !data) {
      setBusy(false);
      setError(
        method === "deactivate_venue"
          ? "사용 중인 운동일과 정기 운동을 먼저 확인해 주세요."
          : error?.code === "23514"
            ? "정원과 마감 시각을 확인해 주세요."
            : "처리 결과를 확인하지 못했어요. 설정을 다시 열어 권한과 저장 내용을 확인해 주세요.",
      );
      return;
    }
    refresh();
    await load(message);
  }
  function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (!editor || busy) return;
    const form = new FormData(e.currentTarget);
    const field = (name: string) => String(form.get(name) ?? "").trim();
    if (editor.kind === "venue") {
      if (!field("name")) return setError("장소 이름을 입력해 주세요.");
      return save(
        "save_venue",
        {
          p_club: club,
          p_venue: editor.item?.id ?? null,
          p_name: field("name"),
          p_address: field("address") || null,
          p_latitude: Number(field("lat")),
          p_longitude: Number(field("lng")),
          p_primary: form.has("primary"),
        },
        "장소를 저장했어요.",
      );
    }
    const common = {
      p_title: field("title"),
      p_capacity: Number(field("capacity")) || null,
      p_venue: field("venue"),
    };
    if (!common.p_title) return setError("운동 이름을 입력해 주세요.");
    if (editor.kind === "event") {
      const time = (name: string) => field(name) + "+09:00";
      const start = time("start"),
        deadline = field("deadline") ? time("deadline") : start,
        remind = time("remind");
      if (Date.parse(start) <= Date.now())
        return setError("앞으로 열릴 운동일을 선택해 주세요.");
      if (
        Date.parse(remind) >= Date.parse(deadline) ||
        Date.parse(deadline) > Date.parse(start)
      )
        return setError(
          "알림은 마감보다 앞서야 하고, 마감은 운동 시작까지 가능해요.",
        );
      const item = editor.item;
      return save(
        item ? "save_event" : "create_event",
        {
          ...common,
          ...(item ? { p_event: item.id } : { p_club: club }),
          p_note: item?.note ?? null,
          p_start: start,
          p_deadline: deadline,
          p_remind: remind,
        },
        "운동 일정을 저장했어요.",
      );
    }
    const days: Record<string, Day> = {};
    for (const id of form.getAll("day").map(String)) {
      const start = field("start" + id),
        remind = field("remind" + id),
        days_before = Number(field("before" + id)),
        early = Number(field("early" + id));
      if (minutes(remind) - days_before * 1440 >= minutes(start) - early)
        return setError(
          weekdays[Number(id) - 1] +
            "요일 알림을 투표 마감보다 일찍 설정해 주세요.",
        );
      days[id] = { start, remind, days_before, early };
    }
    if (!Object.keys(days).length)
      return setError("운동 요일을 선택해 주세요.");
    return save(
      "save_rule",
      {
        ...common,
        p_club: club,
        p_rule: editor.item?.id ?? null,
        p_days: days,
      },
      "정기 운동을 저장했어요. 회차는 서버에서 생성된 뒤 홈에 표시돼요.",
    );
  }
  const venueName = (id: string | null) =>
    venues.find((v) => v.id === id)?.name ?? "장소 미정";
  return (
    <>
      <button
        className="line"
        onClick={() => {
          dialog.current?.showModal();
          load();
        }}
      >
        <Settings size={18} />
        장소·운동일 설정
      </button>
      <dialog
        className="workouts"
        ref={dialog}
        aria-label="장소·운동일 설정"
        onCancel={(e) => {
          if (busy) e.preventDefault();
        }}
      >
        <article>
          <div className="spread">
            <h2>
              {editor
                ? { venue: "운동 장소", rule: "정기 운동", event: "개별 운동" }[
                    editor.kind
                  ]
                : "장소·운동일 설정"}
            </h2>
            <button
              aria-label="닫기"
              disabled={busy}
              onClick={() => dialog.current?.close()}
            >
              <X />
            </button>
          </div>
          {notice && <p role="status">{notice}</p>}
          {ready && !editor && !busy && (
            <>
              <div className="spread">
                <h3>운동 장소</h3>
                <button onClick={() => edit({ kind: "venue" })}>
                  장소 추가
                </button>
              </div>
              {!active.length && <p>운동할 장소를 먼저 등록해 주세요.</p>}
              {active.map((v) => (
                <div className="workoutRow" key={v.id}>
                  <b>
                    {v.name}
                    {v.is_primary ? " · 대표" : ""}
                  </b>
                  {v.address && <p>{v.address}</p>}
                  <div className="line">
                    <button onClick={() => edit({ kind: "venue", item: v })}>
                      장소 수정
                    </button>
                    <button
                      disabled={busy}
                      onClick={() =>
                        confirm(v.name + " 장소를 사용 중지할까요?") &&
                        save(
                          "deactivate_venue",
                          { p_venue: v.id },
                          "장소 사용을 중지했어요.",
                        )
                      }
                    >
                      사용 중지
                    </button>
                  </div>
                </div>
              ))}
              <div className="spread">
                <h3>정기 운동</h3>
                <button
                  disabled={!active.length}
                  onClick={() => edit({ kind: "rule" })}
                >
                  정기 운동 추가
                </button>
              </div>
              <p>
                매주 반복하는 설정이에요. 이미 생성된 운동은 개별 일정에서
                변경해 주세요.
              </p>
              {rules.map((r) => (
                <div className="workoutRow" key={r.id}>
                  <b>
                    {r.schedule_spec.title} ·{" "}
                    {r.is_active ? "반복 중" : "중지됨"}
                  </b>
                  <p>{venueName(r.venue_id)}</p>
                  <p>
                    {Object.entries(r.schedule_spec.days)
                      .map(([i, d]) => weekdays[Number(i) - 1] + " " + d.start)
                      .join(" · ")}
                  </p>
                  {r.expanded_through_on && (
                    <p>{r.expanded_through_on}까지 생성 완료</p>
                  )}
                  <div className="line">
                    <button
                      disabled={!active.length}
                      onClick={() => edit({ kind: "rule", item: r })}
                    >
                      {r.is_active ? "반복 수정" : "수정 후 재개"}
                    </button>
                    {r.is_active && (
                      <button
                        disabled={busy}
                        onClick={() =>
                          confirm(
                            "앞으로의 반복을 중지할까요? 이미 생성된 일정은 유지돼요.",
                          ) &&
                          save(
                            "stop_rule",
                            { p_rule: r.id },
                            "반복을 중지했어요.",
                          )
                        }
                      >
                        반복 중지
                      </button>
                    )}
                  </div>
                </div>
              ))}
              <div className="spread">
                <h3>개별 일정</h3>
                <button
                  disabled={!active.length}
                  onClick={() => edit({ kind: "event" })}
                >
                  하루 운동 추가
                </button>
              </div>
              {events.map((item) => (
                <div key={item.id} className="workoutRow">
                  <b>{item.title}</b>
                  <p>
                    {scheduleTime.format(new Date(item.start_at))} ·{" "}
                    {venueName(item.venue_id)}
                  </p>
                  <div className="line">
                    <button
                      disabled={!active.length}
                      onClick={() => edit({ kind: "event", item })}
                    >
                      일정 수정
                    </button>
                    <button
                      disabled={busy}
                      onClick={() =>
                        confirm(item.title + " 일정을 취소할까요?") &&
                        save(
                          "cancel_event",
                          { p_event: item.id },
                          "일정을 취소했어요.",
                        )
                      }
                    >
                      일정 취소
                    </button>
                  </div>
                </div>
              ))}
            </>
          )}
          {editor && (
            <form onSubmit={submit} onChange={() => setError("")}>
              <fieldset disabled={busy}>
                {editor.kind === "venue" ? (
                  <VenueFields venue={editor.item} first={!active.length} />
                ) : (
                  <ScheduleFields editor={editor} venues={active} />
                )}
              </fieldset>
              <div className="spread">
                <button
                  type="button"
                  disabled={busy}
                  onClick={() => edit(null)}
                >
                  뒤로
                </button>
                <button className="primary" disabled={busy}>
                  {editor.kind === "rule" &&
                  editor.item &&
                  !editor.item.is_active
                    ? "저장하고 재개"
                    : "저장하기"}
                </button>
              </div>
            </form>
          )}
          {busy && <p role="status">처리 중이에요</p>}
          {error && (
            <p
              role="alert"
              ref={(node) => {
                node?.scrollIntoView({ block: "nearest" });
              }}
            >
              {error}
            </p>
          )}
          {!ready && !busy && <button onClick={() => load()}>다시 시도</button>}
        </article>
      </dialog>
    </>
  );
}
