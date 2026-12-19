import React, { useState } from "react";
import {
  BellRing,
  ChevronRight,
  ArrowLeft,
  Smartphone,
  Wifi,
  BatteryFull,
  Signal,
  RotateCcw,
  LockKeyhole,
  Clock3,
  Eye,
} from "lucide-react";
import { db, sw } from "../../api";
import "./welcome.css";

type Provider = "google" | "kakao";
const providerName = { google: "Google", kakao: "카카오" };
function ProviderIcon({ provider }: { provider: Provider }) {
  return provider === "kakao" ? (
    <svg aria-hidden viewBox="0 0 24 24">
      <path
        fill="#191919"
        d="M12 2.5C5.95 2.5 1 6.3 1 11c0 3 2.1 5.6 5.3 7l-1.4 4q-.13.64.55.31l4.94-2.9 1.61.09c6.05 0 11-3.8 11-8.5S18.05 2.5 12 2.5Z"
      />
    </svg>
  ) : (
    <svg aria-hidden viewBox="0 0 24 24">
      <path
        fill="#4285F4"
        d="M22.56 12.25c0-.78-.07-1.53-.2-2.25H12v4.26h5.92a5.06 5.06 0 0 1-2.2 3.32v2.77h3.57c2.08-1.92 3.27-4.74 3.27-8.1Z"
      />
      <path
        fill="#34A853"
        d="M12 23c2.97 0 5.46-.98 7.28-2.66l-3.57-2.77c-.99.66-2.25 1.05-3.71 1.05-2.86 0-5.29-1.93-6.16-4.53H2.15v2.84A11 11 0 0 0 12 23Z"
      />
      <path
        fill="#FBBC05"
        d="M5.84 14.09a6.6 6.6 0 0 1 0-4.18V7.07H2.15a11 11 0 0 0 0 9.86Z"
      />
      <path
        fill="#EA4335"
        d="M12 6.38c1.62 0 3.06.56 4.2 1.64l3.14-3.15A10.52 10.52 0 0 0 12 1a11 11 0 0 0-9.85 6.07l3.69 2.84C6.71 8.31 9.14 6.38 12 6.38Z"
      />
    </svg>
  );
}
export function Welcome({
  brand,
  onEnter,
  profile,
  issue,
  preview,
  initialName,
}: any) {
  const [signup] = useState(location.pathname === "/signup"),
    [provider, choose] = useState<Provider | null>(null),
    [busy, lock] = useState(false),
    [failure, fail] = useState(""),
    [name, setName] = useState(initialName || "");
  const registering = profile || !!provider;
  async function action(task: () => Promise<any>) {
    lock(true);
    fail("");
    try {
      await task();
    } catch (e: any) {
      fail(e.message || "다시 시도해 주세요.");
    } finally {
      lock(false);
    }
  }
  async function start(p: Provider) {
    if (db) {
      const { error } = await db.auth.signInWithOAuth({
        provider: p,
        options: { redirectTo: location.origin + "/" },
      });
      if (error) throw error;
    } else if (signup && !localStorage.getItem("demo-" + p)) choose(p);
    else await onEnter(undefined, p);
  }
  return (
    <main className="welcome">
      <section className="welcomePanel">
        <div className="slogan">
          {brand}
          <h1>
            함께하는 운동,
            <br />한 번의 <span>터치</span>로.
          </h1>
          <p>
            정기 운동 일정부터 참석 투표까지
            <br />
            랠리에서 한 번에 관리하세요.
          </p>
        </div>
        <div className="access">
          <div className="compactLogo">{brand}</div>
          {registering ? (
            <form
              onSubmit={(e) => {
                e.preventDefault();
                if (!name.trim()) return fail("이름을 입력해 주세요.");
                action(() => onEnter(name.trim(), provider));
              }}
            >
              <button
                type="button"
                className="goBack"
                onClick={async () => {
                  if (profile) {
                    await db?.auth.signOut({ scope: "local" });
                    location.replace("/login");
                  } else choose(null);
                }}
              >
                <ArrowLeft />
                뒤로
              </button>
              <h2>회원가입</h2>
              <p>
                {provider
                  ? providerName[provider] + " 체험 계정으로 시작합니다."
                  : "랠리에서 사용할 이름을 정해 주세요."}
              </p>
              <label>
                이름 또는 닉네임
                <input
                  autoComplete="nickname"
                  required
                  maxLength={40}
                  value={name}
                  onChange={(e) => setName(e.target.value)}
                  placeholder="예시) 김민준"
                />
              </label>
              <small>
                모임 회원에게 이 이름과 참석 여부가 표시됩니다. 가입 후 내
                정보에서 변경할 수 있어요.
              </small>
              <button disabled={busy} className="primary">
                {db ? "가입 완료" : "체험 가입 완료"}
              </button>
            </form>
          ) : (
            <>
              <h2>{signup ? "회원가입" : "로그인"}</h2>
              <p>
                {signup
                  ? "소셜 계정으로 랠리를 시작하세요."
                  : "오늘도 함께 운동할 준비 되셨나요?"}
              </p>
              {(["kakao", "google"] as const).map((p) => (
                <button
                  key={p}
                  className={"social " + p}
                  disabled={busy}
                  onClick={() => action(() => start(p))}
                >
                  <ProviderIcon provider={p} />
                  {providerName[p]}로 {signup ? "가입하기" : "로그인"}
                </button>
              ))}
              <div className="alternate">
                {signup ? "이미 가입하셨나요?" : "랠리가 처음이신가요?"}{" "}
                <a href={signup ? "/login" : "/signup"}>
                  {signup ? "로그인" : "회원가입"}
                </a>
              </div>
            </>
          )}
          {!db && (
            <div className="demoHint">
              <small>
                <Eye />
                체험 모드 · 실제 소셜 계정은 연결되지 않아요.
              </small>
              {!registering && (
                <button onClick={() => action(() => onEnter())} disabled={busy}>
                  회장 계정으로 둘러보기
                  <ChevronRight />
                </button>
              )}
            </div>
          )}
          {(failure || issue) && <p role="alert">{failure || issue}</p>}
          <button className="previewLink" onClick={preview}>
            <BellRing />
            푸시 알림 미리보기
            <ChevronRight />
          </button>
        </div>
      </section>
    </main>
  );
}
function sample() {
  const start = new Date(Date.now() + 9 * 3600000);
  do {
    start.setUTCDate(start.getUTCDate() + 1);
  } while (![0, 2, 5].includes(start.getUTCDay()));
  const day = start.toISOString().slice(0, 10);
  return {
    title: "일월화수목금토"[start.getUTCDay()] + "요일 정기 운동",
    start_at: day + "T19:00",
    place: "한강 실내체육관",
    remind: day + "T12:00",
  };
}
export function Preview({ brand, club, event, back }: any) {
  const [e] = useState(() => event || sample());
  const [ios, device] = useState(false),
    [answer, vote] = useState(""),
    [opened, expand] = useState(false),
    [notice, message] = useState("");
  const [previous, offset] = useState(
      e.start_at.slice(0, 10) !== e.remind.slice(0, 10),
    ),
    [alarm, setAlarm] = useState(e.remind.slice(11, 16));
  const when = new Date(e.start_at.slice(0, 10) + "T00:00:00Z");
  if (previous) when.setUTCDate(when.getUTCDate() - 1);
  const title = (club?.name || "한강 배구 동호회") + " · " + e.title;
  const body =
    e.start_at.slice(5, 10).replace("-", "/") +
    " " +
    e.start_at.slice(11, 16) +
    " · " +
    (e.place || "") +
    " · 참석하시나요?";
  const reset = () => {
    vote("");
    expand(false);
    message("");
  };
  const respond = (value: string) => {
    vote(value);
    expand(false);
  };
  async function local() {
    try {
      if (
        !("Notification" in window) ||
        (await Notification.requestPermission()) !== "granted"
      )
        throw Error();
      const reg = await sw;
      if (!reg) throw Error();
      const settings: NotificationOptions & { actions?: any[] } = {
        body,
        icon: "/icons/192.png",
        data: { preview: true, title },
        tag: "rally-preview",
      };
      if (!ios)
        settings.actions = [
          { action: "yes", title: "참석" },
          { action: "late", title: "늦게 참석" },
        ];
      await reg.showNotification("[미리보기] " + title, settings);
      message("이 기기에만 테스트 알림을 요청했습니다.");
    } catch {
      message("브라우저 알림 권한과 기기 지원 여부를 확인해 주세요.");
    }
  }
  return (
    <main className="previewPage">
      <div className="previewHead">
        {brand}
        <button onClick={back}>
          <ArrowLeft />
          돌아가기
        </button>
      </div>
      <section className="studio">
        <div className="controls">
          <span className="demoTag">
            <Eye />
            미리보기
          </span>
          <h1>운동 투표 알림</h1>
          <p>
            미응답 회원에게 보이는 알림을 체험해 보세요.
            <br />
            실제 발송이나 투표 기록은 남지 않아요.
          </p>
          <h4>
            <Smartphone />
            기기 선택
          </h4>
          <div className="switcher">
            {["Android", "iPhone"].map((t, i) => (
              <button
                key={t}
                aria-pressed={ios === !!i}
                onClick={() => {
                  device(!!i);
                  reset();
                }}
              >
                {t}
              </button>
            ))}
          </div>
          <h4>
            <Clock3 />
            발송 시점
          </h4>
          <div className="pair">
            <select
              aria-label="발송일"
              value={+previous}
              onChange={(v) => {
                offset(!!+v.target.value);
                reset();
              }}
            >
              <option value="0">운동 당일</option>
              <option value="1">운동 전날</option>
            </select>
            <input
              type="time"
              aria-label="발송 시각"
              value={alarm}
              onChange={(v) => {
                if (v.target.value) setAlarm(v.target.value);
                reset();
              }}
            />
          </div>
          <p className="hint">
            {ios
              ? "알림을 눌러 앱에서 투표하는 예시입니다. iPhone은 홈 화면에 추가한 후 알림을 허용하세요."
              : "알림의 참석 또는 늦게 참석을 눌러 보세요. 기기 설정에 따라 알림을 펼쳐야 버튼이 보일 수 있어요."}
          </p>
          <button className="primary" onClick={local}>
            <BellRing />이 기기에만 테스트 알림 띄우기
          </button>
          <small role="status">
            {notice || "기기와 OS에 따라 실제 표시 방식은 달라집니다."}
          </small>
        </div>
        <div className="mockArea">
          <div className={"phone " + (ios ? "ios" : "")}>
            <div className="status">
              <Signal />
              <Wifi />
              <BatteryFull />
            </div>
            <LockKeyhole />
            <time>{alarm}</time>
            <div>
              {when.getUTCMonth() + 1}월 {when.getUTCDate()}일{" "}
              {"일월화수목금토"[when.getUTCDay()]}요일
            </div>
            <div className="pushBox">
              <button
                className="pushContent"
                onClick={() => expand(!opened)}
                aria-label="알림 열기"
              >
                <span>
                  <img src="/icons/192.png" alt="" />
                  Rally <small>지금</small>
                </span>
                <strong>
                  {opened
                    ? "참석 투표"
                    : answer
                      ? answer + "으로 투표했어요"
                      : title}
                </strong>
                <span>{answer && !opened ? title : body}</span>
              </button>
              {opened ? (
                <div className="mockChoices">
                  {["참석", "늦게 참석"].map((x) => (
                    <button key={x} onClick={() => respond(x)}>
                      {x}
                    </button>
                  ))}
                </div>
              ) : (
                !ios &&
                !answer && (
                  <div className="mockChoices">
                    <button onClick={() => respond("참석")}>참석</button>
                    <button onClick={() => respond("늦게 참석")}>
                      늦게 참석
                    </button>
                  </div>
                )
              )}
            </div>
          </div>
          <button className="refreshDemo" onClick={reset}>
            <RotateCcw />
            다시 체험하기
          </button>
        </div>
      </section>
    </main>
  );
}
