import { createClient } from "@supabase/supabase-js";
const {
  VITE_SUPABASE_URL: url,
  VITE_SUPABASE_ANON_KEY: key,
  VITE_VAPID_PUBLIC: vapid,
} = import.meta.env;
const localDemo = import.meta.env.DEV && (!url || !key);
export const db = localDemo ? null : createClient(url, key);
export async function api(op: string, p: any) {
  if (db) {
    const { data, error } = await db.rpc("rally_api", { op, p });
    if (error) throw error;
    return data;
  }
  if (!import.meta.env.DEV)
    throw Error("Supabase 환경 변수를 설정하고 다시 빌드해 주세요.");
  const res = await fetch("/api/run", {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      op,
      p,
      demoUid:
        sessionStorage.rallyDemo === "owner" ? null : sessionStorage.rallyDemo,
    }),
  });
  const data = await res.json();
  if (!res.ok) throw Error(data.message);
  return data;
}
export const sw =
  "serviceWorker" in navigator
    ? navigator.serviceWorker
        .register("/sw.js")
        .then(() => navigator.serviceWorker.ready)
        .catch(() => null)
    : Promise.resolve(null);
export async function subscription() {
  return (await sw)?.pushManager?.getSubscription();
}
export async function enable() {
  if (
    !("Notification" in window && "PushManager" in window) ||
    (await Notification.requestPermission()) !== "granted"
  )
    throw Error("홈 화면에 앱을 추가하고 브라우저 알림을 허용해 주세요.");
  const reg = await sw;
  if (!reg) throw Error("HTTPS 연결과 브라우저 설정을 확인하세요.");
  const applicationServerKey = db
    ? vapid
    : await (await fetch("/api/key")).json();
  if (!applicationServerKey) throw Error("푸시 공개 키가 필요합니다.");
  const sub = await reg.pushManager.subscribe({
    userVisibleOnly: true,
    applicationServerKey,
  });
  await (
    await caches.open("rally-config")
  ).put(
    "/config",
    new Response(
      JSON.stringify({
        api: db ? url + "/rest/v1/rpc/rally_click" : "/api/click",
        key: key || "demo",
      }),
    ),
  );
  return sub;
}
