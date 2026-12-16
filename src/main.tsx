import { brand, options, VoteChoices, VoteBar } from "./ui";
import React, { useState, useEffect, useRef } from "react";
import { createRoot } from "react-dom/client";
import {
  Bell,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  CalendarDays,
  MapPin,
  Check,
  X,
  Users,
  Plus,
  Settings,
  Share2,
  House,
  CircleUserRound,
  UserPlus,
  Timer,
} from "lucide-react";
import "@fontsource-variable/pretendard/dynamic-subset.css";
import "./style.css";
import { Welcome, Preview } from "./Welcome";
import { api, db, subscription, enable } from "./api";
const kst = () => new Date(Date.now() + 32400000).toISOString().slice(0, 19);
const date = (s: string) => s.slice(0, 10),
  time = (s: string) => s.slice(11, 16),
  week = "일월화수목금토",
  day = (s: string) => week[new Date(date(s) + "T12:00").getDay()];
const short = (s: string) =>
    Number(s.slice(5, 7)) + "월 " + Number(s.slice(8, 10)) + "일",
  format = (s: string) => short(s) + " (" + day(s) + ") " + time(s);

const sum = (list: any[], fn: any) => list.reduce((a, x) => a + fn(x), 0);
const tabs = ["홈", "일정", "회원", "내 정보"],
  navIcons = [House, CalendarDays, Users, CircleUserRound];
const params = new URLSearchParams(
  location.search || sessionStorage.getItem("rallyReturn") || "",
);

function Field({
  label,
  name,
  type = "text",
  v = "",
  optional = false,
  ...rest
}: any) {
  return (
    <label>
      {label}
      <input
        type={type}
        name={name}
        required={!optional}
        defaultValue={v ?? ""}
        {...rest}
      />
    </label>
  );
}
function Form({ save, children, label = "저장하기" }: any) {
  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        save(Object.fromEntries(new FormData(e.currentTarget)));
      }}
    >
      {children}
      <button className="primary">{label}</button>
    </form>
  );
}
function App() {
  const [d, set] = useState<any>(null),
    [tab, tabTo] = useState(0),
    [modal, show] = useState(""),
    [id, select] = useState(""),
    [msg, toast] = useState(""),
    [err, error] = useState(""),
    [query, search] = useState(""),
    [waiting, showWaiting] = useState(false),
    [filter, filterBy] = useState(""),
    [month, move] = useState(kst().slice(0, 7)),
    [repeat, change] = useState("weekly"),
    [busy, lock] = useState(false),
    [login, auth] = useState(false),
    [registered, setRegistered] = useState(false),
    [signup, register] = useState<string | null>(null),
    [preview, simulate] = useState(location.pathname === "/preview");

  const current = useRef(params.get("club") || localStorage.club || null),
    serial = useRef(0),
    dialog = useRef<HTMLDialogElement>(null);
  const now = kst(),
    today = date(now);
  const open = (name: string, x = "") => {
    show(name);
    select(x);
    error("");
    change("weekly");
  };
  const go = (i: number) => {
    tabTo(i);
    showWaiting(false);
    filterBy("");
    search("");
    open("");
    window.scrollTo(0, 0);
  };
  const fail = (e: any) =>
    error(
      e.message?.includes("events_check")
        ? "알림, 마감, 운동 시작 시간을 순서대로 설정하세요."
        : e.message?.includes("fetch")
          ? "연결을 확인하고 다시 시도하세요."
          : e.message || "다시 시도해 주세요.",
    );
  async function run(op = "load", p: any = {}, message = "", close = false) {
    const seq = ++serial.current;
    if (op !== "load") {
      lock(true);
      error("");
    }
    try {
      const sub = await subscription().catch(() => null);
      const data = await api(op, {
        club: current.current,
        sub: sub ? { endpoint: sub.endpoint } : null,
        ...p,
      });
      if (seq !== serial.current) return;
      if (op === "deleteUser") {
        await db?.auth.signOut({ scope: "local" });
        location.replace("/");
        return;
      }
      set(data);
      current.current = data.club;
      if (data.club) localStorage.club = data.club;
      else localStorage.removeItem("club");
      if (close || (op === "load" && d && d.role !== data.role)) open("");
      if (message) toast(message);
      if (["create", "deleteClub"].includes(op) || (d && d.club !== data.club))
        go(0);
      if (p.club && op === "load" && p.club !== data.club)
        toast("모임 가입 및 승인 상태를 확인하세요.");
      return data;
    } catch (e) {
      fail(e);
    } finally {
      if (op !== "load") lock(false);
    }
  }
  const save = (op: string, p: any = {}, msg = "저장했습니다") =>
    run(op, p, msg, true);
  async function enter(name?: string, provider?: string) {
    if (!db) {
      if (name) {
        const data = await api("demoRegister", { name });
        sessionStorage.rallyDemo = data.me;
        if (provider) localStorage.setItem("demo-" + provider, data.me);
      } else if (provider)
        sessionStorage.rallyDemo =
          localStorage.getItem("demo-" + provider) || "owner";
      else if (!sessionStorage.rallyDemo) sessionStorage.rallyDemo = "owner";
    } else {
      if (!name) throw Error("이름을 입력해 주세요.");
      const { error: saveError } = await db.rpc("save_profile", {
        p_name: name,
      });
      if (saveError) throw saveError;
      setRegistered(true);
      return;
    }
    const info = await run("load");
    if (!info) return;
    sessionStorage.removeItem("rallyReturn");
    if (params.has("invite")) open("가입 신청");
    else if (params.has("event")) {
      if (info.events.some((e) => e.id === params.get("event")))
        open("일정 상세", params.get("event")!);
      else error("가입 승인이 필요한 모임이거나 없는 일정입니다.");
    }
    history.replaceState({}, "", "/");
  }
  useEffect(() => {
    async function start() {
      if (params.has("event") || params.has("invite"))
        sessionStorage.setItem("rallyReturn", "?" + params.toString());
      if (db) {
        const {
          data: { session },
          error: sessionError,
        } = await db.auth.getSession();
        if (sessionError) throw sessionError;
        if (!session) {
          auth(true);
          return;
        }
        const { data: known, error: checkError } =
          await db.rpc("rally_registered");
        if (checkError) throw checkError;
        if (known) {
          setRegistered(true);
        } else {
          register(
            session.user.user_metadata.full_name ||
              session.user.user_metadata.name ||
              "",
          );
          auth(true);
        }
        return;
      } else if (
        !sessionStorage.rallyDemo ||
        ["/signup", "/login"].includes(location.pathname)
      ) {
        sessionStorage.removeItem("rallyDemo");
        auth(true);
        return;
      }
      await enter();
    }
    if (!preview) start().catch(fail);
  }, []);
  useEffect(() => {
    if (!d) return;
    const reload = () => {
      if (!busy && !document.hidden) run();
    };
    const interval = setInterval(reload, 30000);
    window.addEventListener("focus", reload);
    navigator.serviceWorker?.addEventListener("message", reload);
    return () => {
      clearInterval(interval);
      window.removeEventListener("focus", reload);
      navigator.serviceWorker?.removeEventListener("message", reload);
    };
  }, [busy, d?.club, d?.me]);
  useEffect(() => {
    if (msg) {
      const t = setTimeout(() => toast(""), 2700);
      return () => clearTimeout(t);
    }
  }, [msg]);
  useEffect(() => {
    if (modal) {
      dialog.current?.showModal();
      dialog.current?.scrollTo(0, 0);
    } else dialog.current?.close();
  }, [modal]);
  async function share(text: string, url = "") {
    try {
      if (url && navigator.share) await navigator.share({ text, url });
      else {
        await navigator.clipboard.writeText(text + " " + url);
        toast("클립보드에 복사했습니다");
      }
    } catch (e: any) {
      if (e.name !== "AbortError") fail(e);
    }
  }
  if (preview) {
    const upcoming = d?.events.find((e) => !e.cancelled && e.deadline > now);
    return (
      <Preview
        brand={brand}
        club={d?.clubs.find((c) => c.id === d.club)}
        event={upcoming}
        back={() => {
          if (location.pathname === "/preview") location.assign("/");
          else simulate(false);
        }}
      />
    );
  }
  if (registered && db)
    return (
      <main className="center card">
        {brand}
        <h2>회원가입이 완료됐어요</h2>
        <p>모임과 일정은 서비스 준비가 끝나면 확인할 수 있어요.</p>
        {err && <p role="alert">{err}</p>}
        <button
          className="primary"
          onClick={async () => {
            const result = await db?.auth.signOut({ scope: "local" });
            if (result?.error) return fail(result.error);
            location.replace("/login");
          }}
        >
          로그아웃
        </button>
      </main>
    );
  if (!d && login)
    return (
      <Welcome
        brand={brand}
        onEnter={enter}
        profile={signup !== null}
        initialName={signup}
        issue={err}
        preview={() => simulate(true)}
      />
    );
  if (!d)
    return (
      <main className="center card">
        {brand}
        <h2>{err || "모임을 불러오는 중입니다"}</h2>
        {err && <button onClick={() => location.reload()}>다시 시도</button>}
      </main>
    );
  const { me, role, events, members, clubs } = d,
    club = clubs.find((m) => m.id === d.club),
    active = members.filter((m) => m.status === "활동"),
    staff = role && role !== "회원",
    owner = role === "회장",
    admin = owner || role === "운영진";

  const upcoming = events.filter((e) => !e.cancelled && e.start_at > now),
    next = upcoming.find((e) => e.deadline > now) || upcoming[0],
    ev = events.find((e) => e.id === id),
    person = members.find((m) => m.uid === id);

  const unanswered = upcoming.filter((e) => !e.votes[me] && e.deadline > now);
  const pending = members.filter((m) => m.status === "신청");
  const matchingMembers = [
    ...pending,
    ...members.filter((m) => m.status !== "신청"),
  ].filter((m) => (m.name + m.role + m.status).includes(query.trim()));

  const name = (uid: string) =>
    members.find((m) => m.uid === uid)?.name || "이전 회원";
  const eventLink = (e: any) =>
    location.origin + "/?club=" + d.club + "&event=" + e.id;
  const create = staff && (
    <button className="primary" onClick={() => open("일정 만들기")}>
      <Plus />
      일정 만들기
    </button>
  );
  const detail = (e: any) => open("일정 상세", e.id);
  const daysAway = (s: string) =>
    Math.round((Date.parse(date(s)) - Date.parse(today)) / 86400000);
  function poll(e: any, hero = false) {
    const mine = e.votes[me],
      closed = e.deadline <= now || e.cancelled,
      total = sum(e.counts, (x) => x),
      counts = [...e.counts, active.length - total],
      dd = daysAway(e.start_at);
    return (
      <section className={hero ? "card poll" : "poll"}>
        <div className={hero ? "hero" : "summary"}>
          <div className="line">
            <b className="badge">
              {e.cancelled
                ? "취소"
                : closed
                  ? "마감"
                  : dd === 0
                    ? "D-DAY"
                    : "D-" + dd}
            </b>
            {hero
              ? e === upcoming[0]
                ? "다음 운동"
                : "투표 진행 중"
              : "운동 일정"}
            <button
              aria-label="일정 공유"
              className="share"
              onClick={() =>
                share(
                  e.title +
                    " · " +
                    format(e.start_at) +
                    " · " +
                    e.place +
                    " 참석 투표",
                  eventLink(e),
                )
              }
            >
              <Share2 />
            </button>
          </div>
          <h2>
            {hero ? (
              <button onClick={() => detail(e)}>{e.title}</button>
            ) : (
              e.title
            )}
          </h2>
          <div className="line">
            <CalendarDays />
            {format(e.start_at)}
          </div>
          <div className="line">
            <MapPin />
            {e.place}
          </div>
        </div>
        <div className={hero ? "inside" : ""}>
          <div className="spread">
            <h3>
              참석 투표 {mine && <small className="blue">· {mine} 선택</small>}
            </h3>
            <small>
              <Timer />
              {closed
                ? "투표 종료"
                : (daysAway(e.deadline) === 0
                    ? "오늘"
                    : daysAway(e.deadline) === 1
                      ? "내일"
                      : short(e.deadline)) +
                  " " +
                  time(e.deadline) +
                  " 마감"}
            </small>
          </div>
          <VoteChoices
            value={mine}
            disabled={closed || busy}
            onChange={(answer) =>
              run(
                "vote",
                { id: e.id, answer },
                answer === "cancel"
                  ? "참석을 취소했어요"
                  : answer + "으로 투표했어요",
              )
            }
          />
          <div className="spread">
            <b>
              참석 예정 <span className="blue">{total}</span>
              <span className="muted">
                {" "}
                명{e.cap ? ` / 정원 ${e.cap}명` : ""}
              </span>
            </b>
            <button className="muted" onClick={() => open("투표 현황", e.id)}>
              상세 보기
              <ChevronRight />
            </button>
          </div>
          <VoteBar closed={closed} counts={counts} />
        </div>
      </section>
    );
  }
  function voteLabel(e: any) {
    return e.cancelled
      ? "취소"
      : e.votes[me] || (e.deadline > now ? "미응답" : "불참 간주");
  }
  function rows(list: any[]) {
    return list.length ? (
      list.map((e) => (
        <button key={e.id} className="row" onClick={() => detail(e)}>
          <span className="date">
            {Number(e.start_at.slice(5, 7))}월
            <strong>{Number(e.start_at.slice(8, 10))}</strong>
          </span>
          <span className="grow">
            {e.title}
            <small>
              {day(e.start_at)}요일 {time(e.start_at)} · {e.place}
            </small>
          </span>
          <small className="people">
            <Users />
            {e.counts[0] + e.counts[1]}명
          </small>
          <em data-vote={voteLabel(e)}>{voteLabel(e)}</em>
          <ChevronRight />
        </button>
      ))
    ) : (
      <p>예정된 일정이 없습니다.</p>
    );
  }
  function calendar() {
    const first = new Date(month + "-01T12:00"),
      offset = first.getDay(),
      last = new Date(first.getFullYear(), first.getMonth() + 1, 0).getDate();
    const shift = (n: number) => {
      first.setMonth(first.getMonth() + n);
      move(
        first.getFullYear() +
          "-" +
          String(first.getMonth() + 1).padStart(2, "0"),
      );
      filterBy("");
    };
    return (
      <section className="card pad">
        <div className="spread">
          <h3>
            {month.slice(0, 4)}년 {Number(month.slice(5))}월
          </h3>
          <div className="line">
            <button aria-label="이전 달" onClick={() => shift(-1)}>
              <ChevronLeft />
            </button>
            <button aria-label="다음 달" onClick={() => shift(1)}>
              <ChevronRight />
            </button>
          </div>
        </div>
        <div className="calendar">
          {week.split("").map((w) => (
            <small key={w}>{w}</small>
          ))}
          {Array.from({ length: last }, (_, i) => {
            const s = month + "-" + String(i + 1).padStart(2, "0"),
              list = events.filter(
                (e) => date(e.start_at) === s && !e.cancelled,
              );
            return (
              <button
                className={
                  "wd" +
                  ((i + offset) % 7) +
                  " " +
                  (s === today ? "today " : "") +
                  (list.length ? "dot " : "") +
                  (s === filter ? "selected" : "")
                }
                style={!i ? { gridColumnStart: offset + 1 } : {}}
                key={s}
                onClick={() => {
                  if (list.length === 1) detail(list[0]);
                  else {
                    go(1);
                    filterBy(s);
                  }
                }}
              >
                {i + 1}
              </button>
            );
          })}
        </div>
        <div className="calkey">
          <i />
          오늘
          <i />
          운동 일정
        </div>
      </section>
    );
  }

  const profile = (
    <>
      <Form save={(p) => save("profile", p)}>
        <Field name="name" label="이름 또는 닉네임" v={d.name} maxLength={40} />
      </Form>
      {club && (
        <p>
          {club.name} · {role}
        </p>
      )}
      <button onClick={() => open("알림 설정")}>
        <Bell />
        알림 설정
      </button>
      {db ? (
        <>
          <button
            onClick={async () => {
              if (d.subscribed && !(await disable())) return;
              await db?.auth.signOut({ scope: "local" });
              location.replace("/");
            }}
          >
            로그아웃
          </button>
          <button
            className="danger"
            onClick={() =>
              confirm("모든 모임의 개인 기록과 계정을 삭제할까요?") &&
              run("deleteUser")
            }
          >
            회원 탈퇴
          </button>
        </>
      ) : (
        <>
          <p>
            로컬 체험 계정입니다. 실제 Google·카카오 계정은 연결되지 않았어요.
          </p>
          <button
            onClick={async () => {
              if (d.subscribed && !(await disable())) return;
              sessionStorage.removeItem("rallyDemo");
              location.replace("/login");
            }}
          >
            로그아웃
          </button>
        </>
      )}
    </>
  );
  async function disable() {
    try {
      const sub = await subscription();
      const ok = await run("unsubscribe", {}, "알림을 껐습니다");
      if (ok) await sub?.unsubscribe();
      return ok;
    } catch (e) {
      fail(e);
    }
  }
  const clubMenu = (
    <>
      {clubs.map((m) => (
        <button
          className="row"
          key={m.id}
          disabled={m.status !== "활동"}
          onClick={() => {
            go(0);
            run("load", { club: m.id });
          }}
        >
          {m.name} <em>{m.status}</em>
          {m.id === d.club && <Check />}
        </button>
      ))}
      <div className="actions">
        <button onClick={() => open("모임 만들기")}>
          <Plus />
          모임 만들기
        </button>
        <button onClick={() => open("가입 신청")}>코드로 가입</button>
      </div>
    </>
  );
  function editor() {
    const edit = modal === "일정 수정";
    if (edit && !ev) return null;
    return (
      <Form
        label={edit ? "일정 수정" : "일정 만들기"}
        save={(p) =>
          save(edit ? "edit" : "schedule", {
            ...p,
            id: id || null,
            ...(edit
              ? { deadline: p.deadline || p.start, lat: ev.lat, lng: ev.lng }
              : {}),
            ...(!edit
              ? {
                  before: p.before || "0",
                  days: week
                    .split("")
                    .flatMap((_, i) => (p["d" + i] ? [String(i)] : [])),
                }
              : {}),
          })
        }
      >
        <Field
          label="운동 이름"
          name="title"
          v={ev?.title || "{요일} 정기 운동"}
        />
        {!edit && (
          <small>{"{요일}"}은 운동 날짜에 맞게 자동으로 바뀝니다.</small>
        )}
        <Field label="장소" name="place" v={ev?.place ?? club.place} />
        {edit ? (
          <>
            <Field
              type="datetime-local"
              label="운동 시작"
              name="start"
              v={ev.start_at.slice(0, 16)}
            />
            <Field
              type="datetime-local"
              label="알림 시각"
              name="remind"
              v={ev.remind.slice(0, 16)}
            />
            <Field
              type="datetime-local"
              optional
              label="조기 마감 (비우면 운동 시작 시각)"
              name="deadline"
              v={ev.deadline === ev.start_at ? "" : ev.deadline.slice(0, 16)}
            />
          </>
        ) : (
          <>
            <div className="pair">
              <Field
                label="시작일"
                name="date"
                type="date"
                min={today}
                v={filter >= today ? filter : today}
              />
              <Field label="운동 시간" name="time" type="time" v="19:00" />
            </div>
            <label>
              반복
              <select
                name="repeat"
                value={repeat}
                onChange={(e) => change(e.target.value)}
              >
                <option value="once">한 번</option>
                <option value="weekly">매주</option>
                <option value="monthly">매월 같은 날짜</option>
              </select>
            </label>
            {repeat === "weekly" && (
              <div className="days">
                {week.split("").map((w, i) => (
                  <label key={i}>
                    <input
                      type="checkbox"
                      defaultChecked={[0, 2, 5].includes(i)}
                      name={"d" + i}
                    />
                    {w}
                  </label>
                ))}
              </div>
            )}
            <div className="pair">
              <label>
                미응답자 알림
                <select name="offset">
                  <option value="0">운동 당일</option>
                  <option value="1">운동 전날</option>
                </select>
              </label>
              <Field type="time" label="알림 시각" name="alarm" v="12:00" />
            </div>
            <Field
              type="number"
              min="0"
              name="before"
              label="조기 마감 (시작 몇 분 전)"
              optional
              placeholder="기본값은 운동 시작 시각"
            />
          </>
        )}
        <Field
          type="number"
          min="1"
          name="cap"
          optional
          label="정원 (비워 두면 무제한)"
          v={ev?.cap}
        />
        <Field label="안내 사항" name="note" optional v={ev?.note} />
      </Form>
    );
  }
  const invite = club?.code && (
    <>
      <h4>초대 코드</h4>
      <div className="spread">
        <b>{club.code}</b>
        <button
          className="blue"
          onClick={() =>
            share(
              club.name + " 가입 초대",
              location.origin + "/?invite=" + club.code,
            )
          }
        >
          <Share2 />
          초대 링크 공유
        </button>
      </div>
      {owner && (
        <button
          onClick={() => confirm("기존 링크를 무효화할까요?") && run("rotate")}
        >
          코드 재발급
        </button>
      )}
    </>
  );
  function content() {
    switch (modal) {
      case "내 정보":
        return profile;
      case "알림 설정":
        return (
          <>
            <p>
              투표하지 않은 운동의 알림을 이 기기로 받습니다. 지원 기기에서는
              알림에서 참석·늦게 참석을 바로 선택할 수 있어요.
            </p>
            <p>
              iPhone은 Safari에서 공유 → 홈 화면에 추가 후 앱을 열어 주세요.
              버튼이 없으면 알림을 눌러 투표하세요.
            </p>
            <button
              className="primary"
              onClick={() =>
                d.subscribed
                  ? disable()
                  : enable()
                      .then((sub) =>
                        run("subscribe", { sub }, "운동 알림을 켰습니다"),
                      )
                      .catch(fail)
              }
            >
              {d.subscribed ? "이 기기 알림 끄기" : "이 기기 알림 켜기"}
            </button>
            <button
              className="previewLink"
              onClick={() => {
                open("");
                simulate(true);
              }}
            >
              <Bell />
              푸시 알림 미리보기
              <ChevronRight />
            </button>
            {next && (
              <small>다음 운동 알림 · {format(next.remind)} (한국 시간)</small>
            )}
          </>
        );
      case "모임 전환":
        return clubMenu;
      case "회원 초대":
        return invite;
      case "가입 신청":
        return (
          <Form
            label="가입 신청"
            save={(p) =>
              save(
                "join",
                p,
                "가입 상태를 확인해 주세요. 신규 회원은 승인이 필요합니다.",
              )
            }
          >
            <Field name="code" label="초대 코드" v={params.get("invite")} />
          </Form>
        );
      case "모임 만들기":
      case "모임 설정": {
        const edit = modal === "모임 설정";
        if (edit && !club) return null;
        return (
          <>
            {edit && (
              <>
                {invite}
                <p>{club.about}</p>
              </>
            )}
            {(!edit || owner) && (
              <Form save={(p) => save(edit ? "club" : "create", p)}>
                <Field
                  name="name"
                  label="모임 이름"
                  v={edit ? club.name : ""}
                />
                <Field
                  name="place"
                  label="주 활동 장소"
                  v={edit ? club.place : ""}
                />
                <Field
                  name="about"
                  label="소개 및 활동 종목"
                  optional
                  v={edit ? club.about : ""}
                />
              </Form>
            )}
            {edit && owner && (
              <button
                className="danger"
                onClick={() =>
                  prompt(
                    "전체 기록이 영구 삭제됩니다. 모임 이름을 입력하세요.",
                  ) === club.name && save("deleteClub")
                }
              >
                모임 삭제
              </button>
            )}
          </>
        );
      }
      case "일정 만들기":
      case "일정 수정":
        return club && staff && editor();
      case "일정 상세":
        return (
          ev && (
            <>
              {poll(ev)}
              <p>
                {ev.note} {ev.cap && " · 정원 " + ev.cap + "명"}
              </p>
              {!ev.cancelled && (
                <>
                  <small>미응답 알림 {format(ev.remind)} · 한국 시간</small>

                  <div className="actions">
                    {staff && (
                      <>
                        <button onClick={() => open("일정 수정", id)}>
                          수정
                        </button>
                        <button
                          className="danger"
                          onClick={() =>
                            confirm("이 일정을 취소할까요?") &&
                            save("cancel", { id })
                          }
                        >
                          일정 취소
                        </button>
                        {ev.rule && (
                          <button
                            className="danger"
                            onClick={() =>
                              confirm(
                                "이 일정과 같은 반복 규칙의 모든 예정 일정을 취소할까요?",
                              ) && save("stop", { id })
                            }
                          >
                            반복 종료
                          </button>
                        )}
                      </>
                    )}
                  </div>
                </>
              )}
            </>
          )
        );
      case "투표 현황":
        return (
          ev && (
            <>
              <button className="blue" onClick={() => detail(ev)}>
                {ev.title}
                <ChevronRight />
              </button>
              {[...options, "미응답"].map((o, i) => (
                <div key={o}>
                  <b>
                    {i === 2 && ev.deadline <= now ? "불참 간주" : o}{" "}
                    {ev.counts[i] ?? active.length - sum(ev.counts, (x) => x)}명
                  </b>
                  <p>
                    {staff || i < 2
                      ? active
                          .filter((m) => (ev.votes[m.uid] || "미응답") === o)
                          .map((m) => m.name)
                          .join(", ") || "—"
                      : "운영진만 명단을 볼 수 있습니다."}
                  </p>
                </div>
              ))}
            </>
          )
        );

      case "회원 상세":
        return (
          person && (
            <>
              <h3>
                {person.name} · {person.role}
              </h3>
              <p>
                {person.joined} 등록 · {person.status}
              </p>
              {admin && id !== me && (owner || person.role === "회원") && (
                <div className="actions">
                  {owner &&
                    person.status === "활동" &&
                    ["회원", "운영진", "회장"]
                      .filter((r) => r !== person.role)
                      .map((r) => (
                        <button
                          key={r}
                          onClick={() =>
                            confirm(
                              r +
                                " 권한을 부여할까요?" +
                                (r === "회장"
                                  ? " 본인은 일반 회원이 됩니다."
                                  : ""),
                            ) && save("member", { id, role: r })
                          }
                        >
                          {r} 지정
                        </button>
                      ))}
                  <button
                    onClick={() =>
                      save("member", {
                        id,
                        status: person.status === "활동" ? "휴식" : "활동",
                      })
                    }
                  >
                    {person.status === "활동"
                      ? "휴식 처리"
                      : person.status === "신청"
                        ? "가입 승인"
                        : "활동 재개"}
                  </button>
                  <button
                    className="danger"
                    onClick={() =>
                      confirm("명부에서 제외할까요?") &&
                      save("member", { id, status: "삭제" })
                    }
                  >
                    {person.status === "신청" ? "거절" : "내보내기"}
                  </button>
                </div>
              )}
            </>
          )
        );
    }
  }
  return (
    <>
      <header>
        <div className="wrap top">
          <button onClick={() => go(0)}>{brand}</button>
          {club && (
            <nav aria-label="주요 메뉴">
              {tabs.map((t, i) => {
                const Icon = navIcons[i];
                return (
                  <button
                    aria-current={tab === i ? "page" : undefined}
                    className={tab === i ? "on" : ""}
                    key={t}
                    onClick={() => go(i)}
                  >
                    <Icon />
                    {t}
                  </button>
                );
              })}
            </nav>
          )}
          <div className="line account">
            <button aria-label="알림 설정" onClick={() => open("알림 설정")}>
              <Bell />
            </button>
            {!club && (
              <button aria-label="내 정보" onClick={() => open("내 정보")}>
                <b className="avatar">{d.name.slice(0, 1)}</b>
                <span>{d.name}</span>
                <ChevronDown />
              </button>
            )}
          </div>
        </div>
      </header>
      <main className="wrap">
        {club ? (
          <>
            <div className="spread title">
              <div className="line">
                <h1>
                  <button onClick={() => open("모임 전환")}>
                    {club.name}
                    <ChevronDown />
                  </button>
                </h1>
                <button
                  aria-label="모임 설정"
                  className="muted"
                  onClick={() => open("모임 설정")}
                >
                  <Settings />
                </button>
              </div>
              {tab <= 1 && create}
            </div>
            {tab === 0 && (
              <div className="grid">
                <div className="stack">
                  {next ? (
                    poll(next, true)
                  ) : (
                    <section className="card pad">
                      <h3>예정된 운동이 없습니다</h3>
                      <p>
                        {staff
                          ? "일정을 만들면 투표도 자동으로 열립니다."
                          : "운영진이 운동 일정을 등록하면 투표가 열립니다."}
                      </p>
                    </section>
                  )}
                  <section className="card pad">
                    <div className="spread">
                      <h3>다가오는 일정</h3>
                      <button className="muted" onClick={() => go(1)}>
                        전체 보기
                        <ChevronRight />
                      </button>
                    </div>
                    {rows(upcoming.filter((e) => e !== next).slice(0, 3))}
                  </section>
                </div>
                <aside className="stack">
                  {calendar()}

                  <section className="card pad">
                    <div className="spread">
                      <h3>내 투표</h3>
                      <button onClick={() => go(2)}>
                        회원 {active.length}명<ChevronRight />
                      </button>
                    </div>
                    <p>
                      응답한 일정{" "}
                      <b>{upcoming.filter((e) => e.votes[me]).length}개</b> ·
                      미응답 <b>{unanswered.length}개</b>
                    </p>

                    <button className="blue" onClick={() => open("알림 설정")}>
                      <Bell />
                      {d.subscribed ? "알림 설정" : "운동 알림 켜기"}
                    </button>
                  </section>
                </aside>
              </div>
            )}
            {tab === 1 && (
              <div className="grid">
                <section className="card pad">
                  <h3>
                    {filter && filter !== today ? short(filter) : "운동 일정"}
                  </h3>
                  <div role="group" aria-label="일정 필터" className="filters">
                    {["전체", "오늘", "미응답 " + unanswered.length].map(
                      (label, i) => (
                        <button
                          key={i}
                          aria-pressed={
                            i === 2
                              ? waiting
                              : i === 1
                                ? filter === today
                                : !filter && !waiting
                          }
                          onClick={() => {
                            showWaiting(i === 2);
                            filterBy(i === 1 ? today : "");
                          }}
                        >
                          {label}
                        </button>
                      ),
                    )}
                  </div>
                  {waiting ? (
                    unanswered.length ? (
                      rows(unanswered)
                    ) : (
                      <p role="status">응답할 투표가 없어요.</p>
                    )
                  ) : (
                    rows(
                      events.filter((e) =>
                        filter
                          ? date(e.start_at) === filter
                          : e.start_at >= today,
                      ),
                    )
                  )}
                  {!filter && !waiting && (
                    <details>
                      <summary>지난 일정</summary>
                      {rows(events.filter((e) => e.start_at < today).reverse())}
                    </details>
                  )}
                </section>
                {calendar()}
              </div>
            )}
            {tab === 2 && (
              <section className="card pad">
                <div className="spread">
                  <h3>
                    활동 회원 {active.length}명 · 신청 {pending.length}명
                  </h3>
                  {admin && (
                    <button
                      className="primary"
                      onClick={() => open("회원 초대")}
                    >
                      <UserPlus />
                      초대
                    </button>
                  )}
                </div>
                <input
                  aria-label="회원 검색"
                  placeholder="이름, 권한, 상태 검색"
                  value={query}
                  onChange={(e) => search(e.target.value)}
                />
                {!matchingMembers.length && (
                  <p role="status">
                    검색 결과가 없어요. 다른 이름이나 권한을 입력해 주세요.
                  </p>
                )}
                {matchingMembers.map((m) => (
                  <button
                    className="row"
                    key={m.uid}
                    onClick={() => open("회원 상세", m.uid)}
                  >
                    <span className="grow">{m.name}</span>
                    {m.role}
                    <em>{m.status}</em>
                    <ChevronRight />
                  </button>
                ))}
              </section>
            )}
            {tab === 3 && (
              <section className="card pad myProfile">
                <div className="line">
                  <b className="avatar">{d.name.slice(0, 1)}</b>
                  <h3>내 정보</h3>
                </div>
                {profile}
              </section>
            )}
          </>
        ) : (
          <section className="card pad center">
            <h2>내 모임</h2>
            {clubMenu}
          </section>
        )}
      </main>
      <dialog
        aria-label={modal}
        ref={dialog}
        onCancel={() => open("")}
        onClick={(e) => {
          if (e.target === dialog.current) open("");
        }}
      >
        <article key={modal + id} inert={busy}>
          <div className="spread">
            <h3>{modal}</h3>
            <button aria-label="닫기" onClick={() => open("")}>
              <X />
            </button>
          </div>
          {modal && content()}
          {err && <p role="alert">{err}</p>}
        </article>
        {msg && <div className="toast">{msg}</div>}
      </dialog>
      {!modal && (msg || err) && (
        <button
          className="toast"
          aria-live="polite"
          onClick={() => {
            toast("");
            error("");
          }}
        >
          {err || msg}
          <X />
        </button>
      )}
    </>
  );
}
createRoot(document.getElementById("root")!).render(<App />);
