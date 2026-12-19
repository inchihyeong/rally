import { createRoot } from "react-dom/client";
import { useState } from "react";
import {
  CalendarDays,
  MapPin,
  RotateCcw,
  ArrowUpRight,
  LockKeyhole,
  LockKeyholeOpen,
} from "lucide-react";
import "@fontsource-variable/pretendard/dynamic-subset.css";
import "../shared/styles/global.css";
import "./design.css";
import { brand, options, VoteChoices, VoteBar } from "../ui";
const palette = [
  ["blue", "참석 · 주요 행동"],
  ["lime", "강조"],
  ["danger", "오류"],
  ["late", "늦게 참석"],
  ["ink", "본문"],
  ["gray", "보조 문구"],
  ["line", "구분선"],
  ["canvas", "배경"],
];
const tokens = getComputedStyle(document.documentElement);
function Guide() {
  const [social, changeTheme] = useState(false);
  const [answer, set] = useState(""),
    [closed, close] = useState(false),
    [title, rename] = useState("화요일 정기 배구");
  const counts = [26, 4, 19];
  counts[answer ? options.indexOf(answer) : 2]++;
  return (
    <div className="guide" data-theme={social ? "social" : "volleyball"}>
      <header>
        <div className="wrap spread">
          {brand}
          <a href="/">
            앱 열기 <ArrowUpRight />
          </a>
        </div>
      </header>
      <main className="wrap">
        <div className="intro">
          <strong>RALLY DESIGN SYSTEM　/　01</strong>
          <h1>디자인 시스템</h1>
          <p>운동 투표를 중심으로 살펴보는 랠리의 스타일과 컴포넌트</p>
        </div>
        <div className="samples">
          <section className="card">
            <div className="hero">
              <div className="line">
                <span className="badge">D-1</span>
                {social ? "다음 모임" : "다음 운동"}
              </div>
              <h2>{title.trim() || "운동 제목"}</h2>
              <div className="line">
                <CalendarDays />
                12월 15일 (화) 19:00
              </div>
              <div className="line">
                <MapPin />
                {social ? "랠리 라운지" : "랠리 체육관"}
              </div>
            </div>
            <div className="inside">
              <div className="spread">
                <h3>참석 투표</h3>
                <small aria-live="polite">
                  {closed
                    ? "투표 종료"
                    : answer
                      ? answer + " 선택"
                      : "내일 19:00 마감"}
                </small>
              </div>
              <VoteChoices
                value={answer}
                disabled={closed}
                onChange={(a) => set(a === "cancel" ? "" : a)}
              />
              <b>
                참석 예정　<span className="blue">{50 - counts[2]}</span>명
              </b>
              <VoteBar closed={closed} counts={counts} />
            </div>
          </section>
          <section className="card pad">
            <strong>01　/　INTERACTION</strong>
            <h3>상태와 입력</h3>
            <p>예시 데이터는 저장되지 않아요.</p>
            <label>
              모임 테마
              <select
                value={social ? "social" : "volleyball"}
                onChange={(e) => {
                  const next = e.target.value === "social";
                  changeTheme(next);
                  rename(next ? "화요일 정기 모임" : "화요일 정기 배구");
                }}
              >
                <option value="volleyball">배구</option>
                <option value="social">일반 모임</option>
              </select>
            </label>
            <label style={{ marginTop: 12 }}>
              일정 제목
              <input
                maxLength={40}
                value={title}
                onChange={(e) => rename(e.target.value)}
                placeholder="제목 입력"
              />
            </label>
            <div className="spread controls">
              <button className="primary" onClick={() => close(!closed)}>
                {closed ? <LockKeyholeOpen /> : <LockKeyhole />}
                {closed ? "투표 다시 열기" : "투표 마감"}
              </button>
              <button
                onClick={() => {
                  set("");
                  close(false);
                  changeTheme(false);
                  rename("화요일 정기 배구");
                }}
              >
                <RotateCcw />
                초기화
              </button>
            </div>
            <button className="primary" disabled>
              비활성 버튼
            </button>
          </section>
        </div>
        <section className="card pad">
          <strong>02　/　COLOR</strong>
          <h3>색상</h3>
          <div className="swatches">
            {palette.map(([key, label]) => {
              const color = tokens.getPropertyValue("--" + key).trim();
              return (
                <div key={key}>
                  <div style={{ background: color }} />
                  <b>{label}</b>
                  <code>--{key}</code>
                  <code>{color.toUpperCase()}</code>
                </div>
              );
            })}
          </div>
        </section>
        <div className="samples">
          <section className="card pad">
            <strong>03　/　TYPE</strong>
            <h3>Pretendard Variable</h3>
            {[
              ["display", "화요일 정기 배구"],
              ["heading", "참석 투표"],
              ["body", "운동 전에 참석 여부를 알려주세요."],
            ].map(([k, t]) => (
              <div className="spread specimen" key={k}>
                <span
                  style={{
                    fontSize: "var(--" + k + "-size)",
                    fontWeight: k === "body" ? 400 : 740,
                  }}
                >
                  {t}
                </span>
                <code>{tokens.getPropertyValue("--" + k + "-size")}</code>
              </div>
            ))}
          </section>
          <section className="card pad">
            <strong>04　/　SHAPE</strong>
            <h3>간격과 모서리</h3>
            {[2, 3, 4, 6].map((n) => (
              <div className="line measure" key={n}>
                <code>--space-{n}</code>
                <i style={{ width: "var(--space-" + n + ")" }} />
                <code>{n * 4}px</code>
              </div>
            ))}
            <p>버튼 12px　·　기본 카드 20px</p>
          </section>
        </div>
      </main>
    </div>
  );
}
createRoot(document.getElementById("root")!).render(<Guide />);
