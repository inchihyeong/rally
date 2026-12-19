import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { brand } from "./ui";
import { scheduleTime } from "./UpcomingEvents";
import { JoinRequest } from "./Membership";
import "./clubs.css";

function destination(query: URLSearchParams) {
  for (const kind of ["invite", "event"] as const) {
    const value = query.get(kind);
    if (value !== null) return { kind, value };
  }
  return null;
}

// OAuth returns to the site root. Keep only the destination in this tab.
export function pendingLink() {
  const query = new URLSearchParams(location.search);
  const direct = destination(query);
  if (direct) {
    sessionStorage.setItem(
      "rallyReturn",
      new URLSearchParams({ [direct.kind]: direct.value }).toString(),
    );
    return direct;
  }
  if (query.has("club") || query.has("clubs")) {
    sessionStorage.removeItem("rallyReturn");
    return null;
  }
  return destination(
    new URLSearchParams(sessionStorage.getItem("rallyReturn") ?? ""),
  );
}

type Invitation = {
  name: string;
  status: "active" | "pending" | "inactive" | "eligible";
  club_id: string | null;
};

type Poll = {
  title: string;
  start_at: string;
  vote_deadline_at: string;
  capacity: number | null;
  is_cancelled: boolean;
};

export function LinkDestination({
  db,
  link,
}: {
  db: SupabaseClient;
  link: NonNullable<ReturnType<typeof destination>>;
}) {
  const [invitation, setInvitation] = useState<Invitation | null>(null);
  const [poll, setPoll] = useState<Poll | null>(null);
  const [failure, setFailure] = useState("");
  const [attempt, retry] = useState(0);
  const { kind, value } = link;
  const invite = kind === "invite";
  useEffect(() => {
    sessionStorage.removeItem("rallyReturn");
    history.replaceState({}, "", "/");
    const controller = new AbortController();
    async function load() {
      setFailure("");
      const invalid = invite
        ? "유효하지 않은 초대예요. 새 링크를 요청해 주세요."
        : "일정이 없거나 접근 권한이 없어요.";
      if (!value.trim()) return setFailure(invalid);
      const request = invite
        ? db.rpc("invite_status", { p_code: value })
        : db.rpc("get_poll", { p_event: value });
      const { data, error } = await request.abortSignal(controller.signal);
      if (controller.signal.aborted) return;
      if (error && error.code !== "22P02")
        setFailure("정보를 불러오지 못했어요. 연결을 확인해 주세요.");
      else if (!data) setFailure(invalid);
      else if (invite) setInvitation(data);
      else setPoll(data);
    }
    load();
    return () => controller.abort();
  }, [db, invite, value, attempt]);

  return (
    <main className="wrap clubHome stack">
      {brand}
      <h1>{invite ? "초대 모임 확인" : "일정 상세"}</h1>
      <section className="card pad stack">
        {failure ? (
          <>
            <p role="alert">{failure}</p>
            <button onClick={() => retry(attempt + 1)}>다시 시도</button>
          </>
        ) : invitation ? (
          <>
            <h2>{invitation.name}</h2>
            {invitation.status === "active" && invitation.club_id ? (
              <>
                <p>이미 가입한 모임이에요.</p>
                <button
                  className="primary"
                  onClick={() =>
                    location.replace(
                      "/?club=" + encodeURIComponent(invitation.club_id!),
                    )
                  }
                >
                  모임 홈으로 가기
                </button>
              </>
            ) : invitation.status === "pending" ? (
              <p>이미 가입을 신청했어요. 승인 대기 중이에요.</p>
            ) : invitation.status === "eligible" ? (
              <JoinRequest db={db} code={value} />
            ) : (
              <p>현재 가입을 신청할 수 없어요. 회장에게 문의해 주세요.</p>
            )}
          </>
        ) : poll ? (
          <>
            <h2>{poll.title}</h2>
            <p>운동 시작 · {scheduleTime.format(new Date(poll.start_at))}</p>
            {poll.is_cancelled ? (
              <strong>취소된 일정입니다</strong>
            ) : (
              <>
                <p>
                  투표 마감 ·{" "}
                  {scheduleTime.format(new Date(poll.vote_deadline_at))}
                </p>
                <p>
                  정원 ·{" "}
                  {poll.capacity == null ? "제한 없음" : poll.capacity + "명"}
                </p>
                {Date.parse(poll.vote_deadline_at) <= Date.now() && (
                  <strong>투표가 마감됐어요</strong>
                )}
              </>
            )}
          </>
        ) : (
          <p role="status">확인하고 있어요</p>
        )}
      </section>
      <button
        className={invitation?.status === "active" ? "" : "primary"}
        onClick={() => location.replace("/?clubs=all")}
      >
        내 모임 보기
      </button>
    </main>
  );
}
