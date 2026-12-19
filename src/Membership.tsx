import { useEffect, useState } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";

type Member = { id: string; name: string; status: string };

export function JoinRequest({
  db,
  code,
}: {
  db: SupabaseClient;
  code: string;
}) {
  const [state, setState] = useState<
    "ready" | "sending" | "pending" | "blocked" | "unknown"
  >("ready");
  async function join() {
    setState("sending");
    const { data, error } = await db.rpc("request_join", { p_code: code });
    setState(error ? "unknown" : data ? "pending" : "blocked");
  }
  if (state === "pending")
    return (
      <p role="status">
        승인 대기 중이에요. 승인 후 내 모임에서 확인해 주세요.
      </p>
    );
  if (state === "blocked")
    return (
      <p role="alert">
        가입을 신청할 수 없어요. 이미 가입했다면 내 모임에서 확인해 주세요. 그
        외에는 회장에게 문의해 주세요.
      </p>
    );
  if (state === "unknown")
    return (
      <p role="alert">
        신청 결과를 확인하지 못했어요. 내 모임에서 승인 대기 목록을 확인해
        주세요.
      </p>
    );
  return (
    <button className="primary" disabled={state === "sending"} onClick={join}>
      {state === "sending" ? "신청 중…" : "가입 신청"}
    </button>
  );
}

export function MyRequests({ db }: { db: SupabaseClient }) {
  const [pending, setPending] = useState<Member[]>([]);
  const [failed, setFailed] = useState(false);
  useEffect(() => {
    db.rpc("my_memberships").then(({ data, error }) => {
      if (error) setFailed(true);
      else setPending(data.filter((m: Member) => m.status === "pending"));
    });
  }, [db]);
  return (
    <section className="card pad stack">
      {failed && (
        <p role="alert">
          가입 신청 내역을 불러오지 못했어요. 새로고침해 주세요.
        </p>
      )}
      {pending.map((m) => (
        <div className="spread" key={m.id}>
          <strong>{m.name}</strong>
          <span>승인 대기</span>
        </div>
      ))}
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const raw = String(new FormData(e.currentTarget).get("code")).trim();
          const code =
            raw.startsWith("https://") || raw.startsWith("http://")
              ? new URLSearchParams(raw.split("?")[1]).get("invite")
              : raw;
          if (code) location.assign("/?invite=" + encodeURIComponent(code));
          else window.alert("초대 코드나 초대 링크를 확인해 주세요.");
        }}
      >
        <label>
          초대 코드 또는 링크
          <input required name="code" autoComplete="off" />
        </label>
        <button type="submit">초대 모임 확인</button>
      </form>
    </section>
  );
}

export function MembershipReview({
  db,
  club,
  owner,
}: {
  db: SupabaseClient;
  club: string;
  owner: boolean;
}) {
  const [requests, setRequests] = useState<Member[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [invite, setInvite] = useState("");
  async function share() {
    setBusy(true);
    setMessage("");
    const { data, error } = await db.rpc("get_invite", { p_club: club });
    if (error || !data)
      setMessage("초대 링크를 가져올 수 없어요. 권한을 확인해 주세요.");
    else {
      const url = location.origin + "/?invite=" + encodeURIComponent(data);
      try {
        await navigator.clipboard.writeText(url);
        setMessage("초대 링크를 복사했어요.");
      } catch {
        setInvite(url);
      }
    }
    setBusy(false);
  }
  async function load() {
    setBusy(true);
    setMessage("");
    const { data, error } = await db.rpc("list_members", { p_club: club });
    setRequests(
      error ? null : data.filter((m: Member) => m.status === "pending"),
    );
    if (error) setMessage("신청 목록을 불러오지 못했어요. 다시 확인해 주세요.");
    setBusy(false);
  }
  async function review(m: Member, approve: boolean) {
    const action = approve ? "승인" : "거절";
    if (!window.confirm(m.name + "님의 가입 신청을 " + action + "할까요?"))
      return;
    setBusy(true);
    const { data, error } = await db.rpc("review_member", {
      p_club: club,
      p_user: m.id,
      p_approve: approve,
    });
    if (error || !data) {
      setRequests(null);
      setMessage(
        "처리 결과를 확인할 수 없어요. 신청 목록과 권한을 다시 확인해 주세요.",
      );
    } else {
      setRequests((list) => list?.filter((item) => item.id !== m.id) ?? null);
      setMessage(m.name + "님의 신청을 " + action + "했어요.");
    }
    setBusy(false);
  }
  return (
    <section className="card pad stack">
      <div className="spread">
        <h2>가입 관리</h2>
        {owner && (
          <button disabled={busy} onClick={share}>
            초대 링크 복사
          </button>
        )}
      </div>
      {invite && (
        <label>
          직접 복사해 주세요
          <input readOnly value={invite} onFocus={(e) => e.target.select()} />
        </label>
      )}
      <button disabled={busy} onClick={load}>
        {requests ? "신청 목록 새로고침" : "가입 신청 확인"}
      </button>
      {message && <p role="status">{message}</p>}
      {requests?.length === 0 && <p>대기 중인 신청이 없어요.</p>}
      {requests?.map((m) => (
        <div className="spread" key={m.id}>
          <strong>{m.name}</strong>
          <div className="line">
            <button disabled={busy} onClick={() => review(m, false)}>
              거절
            </button>
            <button
              className="primary"
              disabled={busy}
              onClick={() => review(m, true)}
            >
              승인
            </button>
          </div>
        </div>
      ))}
    </section>
  );
}
