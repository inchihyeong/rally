import { useEffect, useRef, useState, type FormEvent } from "react";
import type { SupabaseClient } from "@supabase/supabase-js";
import { ChevronRight, Plus, Users, X } from "lucide-react";
import { brand } from "../../ui";
import { UpcomingEvents } from "../event/UpcomingEvents";
import { MyRequests, MembershipReview } from "../member/Membership";
import { WorkoutSettings } from "../event/WorkoutSettings";
import "./clubs.css";

const roles = { owner: "회장", manager: "운영진", member: "회원" };
type Club = {
  id: string;
  name: string;
  description: string | null;
  role: keyof typeof roles;
};

export function ClubHome({ db }: { db: SupabaseClient }) {
  const [revision, refresh] = useState(0);
  const [clubs, setClubs] = useState<Club[] | null>(null);
  const [failure, setFailure] = useState("");
  const [formError, setFormError] = useState("");
  const [saving, setSaving] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);
  const [showInfo, setShowInfo] = useState(false);
  const params = new URLSearchParams(location.search);
  const requested = params.get("club");
  const current = requested
    ? clubs?.find((club) => club.id === requested)
    : !params.has("clubs") && clubs?.length === 1
      ? clubs[0]
      : null;

  function enter(id: string) {
    location.assign("/?club=" + encodeURIComponent(id));
  }

  useEffect(() => {
    async function load() {
      const { data, error } = await db.rpc("my_clubs");
      if (error) {
        setFailure(
          error.code === "PGRST202"
            ? "모임 조회 기능을 준비하고 있어요. 잠시 후 다시 시도해 주세요."
            : "모임을 불러오지 못했어요. 연결을 확인해 주세요.",
        );
        return;
      }
      setClubs(data);
    }
    load();
  }, [db]);

  async function create(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (saving) return;
    const form = event.currentTarget;
    const fields = new FormData(form);
    const name = String(fields.get("name")).trim();
    const description = String(fields.get("description")).trim() || null;
    if (!name) return setFormError("모임 이름을 입력해 주세요.");
    setSaving(true);
    setFormError("");
    const { data, error } = await db.rpc("create_club", {
      p_name: name,
      p_description: description,
    });
    if (error || !data?.id) {
      setSaving(false);
      dialog.current?.close();
      setClubs(null);
      setFailure(
        "생성 결과를 확인할 수 없어요. 다시 만들기 전에 목록을 새로고침해 주세요.",
      );
      return;
    }
    enter(data.id);
  }

  async function logout() {
    // An inactive worker may never resolve navigator.serviceWorker.ready.
    const worker = await navigator.serviceWorker
      ?.getRegistration()
      .catch(() => null);
    const device = await worker?.pushManager
      ?.getSubscription()
      .catch(() => null);
    if (device) {
      const result = await db.rpc("remove_device", {
        p_endpoint: device.endpoint,
      });
      if (result.error) {
        setFailure("알림 기기를 해제하지 못했어요. 다시 로그아웃해 주세요.");
        return;
      }
    }
    const { error } = await db.auth.signOut({ scope: "local" });
    if (error) return setFailure("로그아웃하지 못했어요. 다시 시도해 주세요.");
    location.replace("/login");
  }

  return (
    <>
      <header>
        <div className="wrap top spread">
          {brand}
          <button onClick={logout}>로그아웃</button>
        </div>
      </header>
      <main className="wrap clubHome">
        {current ? (
          <>
            <div className="spread title">
              <h1>{current.name}</h1>
              <button onClick={() => location.assign("/?clubs=all")}>
                모임 전환
              </button>
            </div>
            {failure && <p role="alert">{failure}</p>}
            <div className="spread clubActions">
              <b>{roles[current.role]}</b>
              <button onClick={() => setShowInfo(true)} aria-haspopup="dialog">
                모임 정보 <ChevronRight />
              </button>
            </div>
            {(current.role === "owner" || current.role === "manager") && (
              <WorkoutSettings
                db={db}
                club={current.id}
                refresh={() => refresh((n) => n + 1)}
              />
            )}
            <UpcomingEvents key={revision} db={db} clubId={current.id} />
            {current.role !== "member" && (
              <MembershipReview
                db={db}
                club={current.id}
                owner={current.role === "owner"}
              />
            )}
            {showInfo && (
              <ClubDetail
                db={db}
                id={current.id}
                onClose={() => setShowInfo(false)}
              />
            )}
          </>
        ) : (
          <>
            {requested && clubs && (
              <p role="alert">
                해당 모임에 접근할 수 없어요. 내 모임을 확인해 주세요.
              </p>
            )}
            <div className="spread title">
              <h1>내 모임</h1>
              {clubs && (
                <button
                  className="primary"
                  onClick={() => {
                    setFormError("");
                    dialog.current?.showModal();
                  }}
                >
                  <Plus />
                  모임 만들기
                </button>
              )}
            </div>
            {failure && (
              <div className="card pad stack" role="alert">
                {failure}
                <button onClick={() => location.reload()}>다시 시도</button>
              </div>
            )}
            {!clubs && !failure && (
              <p role="status">모임을 불러오는 중입니다</p>
            )}
            {clubs && <MyRequests db={db} />}
            {clubs?.length === 0 && (
              <section className="card clubEmpty">
                <Users size={36} />
                <h2>아직 활동 중인 모임이 없어요</h2>
                <p>모임을 만들면 회장으로 등록돼요.</p>
              </section>
            )}
            <div className="clubList" aria-live="polite">
              {clubs?.map((club) => (
                <article className="card" key={club.id}>
                  <div className="spread">
                    <h2>
                      <button onClick={() => enter(club.id)}>
                        {club.name}
                      </button>
                    </h2>
                    <b>{roles[club.role]}</b>
                    <ChevronRight aria-hidden="true" />
                  </div>
                  {club.description && <p>{club.description}</p>}
                </article>
              ))}
            </div>
            <dialog
              ref={dialog}
              aria-labelledby="create-title"
              onCancel={(event) => {
                if (saving) event.preventDefault();
              }}
            >
              <article>
                <div className="spread">
                  <h2 id="create-title">모임 만들기</h2>
                  <button
                    disabled={saving}
                    aria-label="닫기"
                    onClick={() => dialog.current?.close()}
                  >
                    <X />
                  </button>
                </div>
                <form onSubmit={create}>
                  <label>
                    모임 이름
                    <input
                      name="name"
                      required
                      maxLength={60}
                      disabled={saving}
                    />
                  </label>
                  <label>
                    모임 소개 (선택)
                    <textarea name="description" rows={3} disabled={saving} />
                  </label>
                  {formError && <p role="alert">{formError}</p>}
                  <button className="primary" disabled={saving}>
                    {saving ? "만드는 중…" : "만들기"}
                  </button>
                </form>
              </article>
            </dialog>
          </>
        )}
      </main>
    </>
  );
}

function ClubDetail({
  db,
  id,
  onClose,
}: {
  db: SupabaseClient;
  id: string;
  onClose: () => void;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [club, setClub] = useState<Club | null>(null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    dialog.current?.showModal();
    const controller = new AbortController();
    async function load() {
      const { data, error } = await db
        .rpc("get_club", { p_club: id })
        .abortSignal(controller.signal);
      if (controller.signal.aborted) return;
      if (error)
        setMessage(
          "모임 정보를 불러오지 못했어요. 잠시 후 다시 시도해 주세요.",
        );
      else if (!data) setMessage("이 모임에 더 이상 접근할 수 없어요.");
      else setClub(data);
    }
    load();
    return () => controller.abort();
  }, [db, id]);

  return (
    <dialog ref={dialog} aria-labelledby="detail-title" onClose={onClose}>
      <article className="stack clubDetail">
        <div className="spread">
          <h2 id="detail-title">모임 상세</h2>
          <button aria-label="닫기" onClick={() => dialog.current?.close()}>
            <X />
          </button>
        </div>
        {message ? (
          <p role="alert">{message}</p>
        ) : club ? (
          <>
            <h3>{club.name}</h3>
            <p>{club.description || "등록된 모임 소개가 없어요."}</p>
            <div className="spread">
              내 역할 <strong>{roles[club.role]}</strong>
            </div>
          </>
        ) : (
          <p role="status">모임 정보를 불러오는 중입니다</p>
        )}
        <button className="primary" onClick={() => dialog.current?.close()}>
          모임 홈으로 돌아가기
        </button>
      </article>
    </dialog>
  );
}
