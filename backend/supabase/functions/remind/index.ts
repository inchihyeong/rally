import push from "npm:web-push@3.6.7";
import { createClient } from "npm:@supabase/supabase-js@2";
import { dispatch } from "../_shared/dispatch.mjs";
const env = (name: string) => Deno.env.get(name)!;
Deno.serve(async (request) => {
  if (
    !env("CRON_SECRET") ||
    request.headers.get("x-cron-secret") !== env("CRON_SECRET")
  )
    return new Response("Forbidden", { status: 403 });
  const db = createClient(
    env("SUPABASE_URL"),
    env("SUPABASE_SERVICE_ROLE_KEY"),
  );
  push.setVapidDetails(
    env("VAPID_SUBJECT"),
    env("VAPID_PUBLIC"),
    env("VAPID_PRIVATE"),
  );
  async function rpc(name: string, args: object) {
    const { data, error } = await db.rpc(name, args);
    if (error) throw new Error("Push RPC failed");
    return data;
  }
  return Response.json(
    await dispatch(push, rpc, (token: string) =>
      rpc("can_send", { p_token: token }),
    ),
  );
});
