import assert from "node:assert/strict";
import { open, call, owner } from "../../tools/demo/db.mjs";
import { PGlite } from "@electric-sql/pglite";
import { dispatch } from "../../backend/supabase/functions/_shared/dispatch.mjs";
const db = await open();
const query = async (sql, args = []) => (await db.query(sql, args)).rows;
const load = await call(db, "load");
const club = load.club;
const run = (op, p = {}, u) => call(db, op, { club, ...p }, u);
const member = load.members.find((m) => m.uid !== owner).uid;
assert.equal(load.members.length, 50);
assert.deepEqual(
  new Set(load.events.map((e) => new Date(e.start_at).getDay())),
  new Set([2, 5, 0]),
);
const other = await call(db, "create", { name: "B" }, member);
assert.equal((await call(db, "load", { club: other.club })).club, club);
await assert.rejects(call(db, "notice", { club: other.club, title: "x" }));
await assert.rejects(run("notice", {}, member));
await assert.rejects(run("member", { id: owner, status: "삭제" }, member));
assert.equal(
  (await run("load", {}, member)).clubs.find((c) => c.id === club).code,
  null,
);
await db.exec("set role authenticated");
await assert.rejects(query("select * from rally.members"));
await db.exec("reset role");
console.log("PASS role and tenant isolation");
const uid = (
  await query("insert into auth.users default values returning id")
)[0].id;
await query("select set_config('rally.user_id',$1,false)", [uid]);
await db.exec("set role authenticated");
assert.equal(
  (await query("select rally_registered() as known"))[0].known,
  false,
);
await db.exec("reset role");
await call(db, "profile", { name: "첫 가입" }, uid);
assert.equal(
  (await query("select rally_registered() as known"))[0].known,
  true,
);
assert.equal(
  (await call(db, "join", { code: load.clubs[0].code }, uid)).club,
  null,
);
await run("member", { id: uid, status: "활동" });
assert.equal((await call(db, "load", {}, uid)).club, club);
await run("member", { id: uid, status: "삭제" });
await call(db, "deleteUser", {}, uid);
const date = new Date(Date.now() + 2 * 86400000).toISOString().slice(0, 10);
const spec = {
  title: "연습",
  date,
  repeat: "once",
  time: "17:00",
  before: "30",
  alarm: "12:00",
  offset: "1",
  cap: 1,
  place: "체육관",
};
const created = await run("schedule", spec);
const { id } = created.events.find((e) => e.title === "연습");
assert.ok(
  (
    await query(
      "select deadline=start_at-interval '30 minutes' as ok from rally.events where id=$1",
      [id],
    )
  )[0].ok,
);
await run("vote", { id, answer: "참석" });
await assert.rejects(run("vote", { id, answer: "참석" }, member));
await assert.rejects(run("vote", { id, answer: "불참" }));
await run("vote", { id, answer: "늦게 참석" });
await assert.rejects(run("vote", { id, answer: "늦게 참석" }, member));
await run("vote", { id, answer: "cancel" });
assert.deepEqual(
  (await run("load")).events.find((e) => e.id === id).counts,
  [0, 0],
);
await run("vote", { id, answer: "참석" }, member);
assert.deepEqual(
  (await run("load")).events.find((e) => e.id === id).counts,
  [1, 0],
);
await run("attendance", { id, uid: member, present: true });
await run("attendance", { id, uid: member, present: true });
assert.equal((await query("select * from rally.attendance")).length, 1);
await run("cancel", { id });
await assert.rejects(run("vote", { id, answer: "참석" }));
const monthly = await run("schedule", {
  ...spec,
  before: undefined,
  repeat: "monthly",
  title: "정모",
});
assert.ok(
  monthly.events.every((e) => e.title !== "정모" || e.deadline === e.start_at),
);
assert.ok(monthly.events.filter((e) => e.title === "정모").length >= 2);
console.log(
  "PASS approval, removal, recurrence, capacity, changes, cancellation, attendance",
);
const fees = await run("charge", { title: "12월", amount: 20000, due: date });
const pay = { id: fees.fees[0].id, paid: 12000, discount: 8000 };
await run("pay", pay);
const paid = await run("pay", pay);
assert.equal(paid.ledger.length, 1);
assert.equal(paid.ledger[0].amount, 12000);
assert.equal((await run("load", {}, member)).ledger.length, 0);
await assert.rejects(run("pay", pay, member));
console.log("PASS fee idempotency and privacy");
const target = load.events.at(-1).id;
await query(
  "update rally.events set remind=localtimestamp-interval '2 days' where id=$1",
  [target],
);
await run("subscribe", {
  sub: { endpoint: "https://fcm.googleapis.com/demo" },
});
let ticket;
const rpc = async (name, p) =>
  name === "rally_claim"
    ? (await query("select rally_claim() result"))[0].result
    : query("select rally_ack($1,$2)", [p.sent, p.expired]);
const push = {
  sendNotification: async (_, payload) => {
    const data = JSON.parse(payload);
    if (data.event === target) ticket = data.token;
  },
};
const initial = await rpc("rally_claim");
const skipped = await dispatch(
  push,
  async (name) => (name === "rally_claim" ? initial : null),
  async () => false,
);
assert.equal(skipped.sent, 0);
assert.equal(ticket, undefined);
assert.ok(initial.some((job) => job.event === target));
assert.equal((await rpc("rally_claim")).length, 0);
await query("update rally.deliveries set retry=now()-interval '1 minute'");
const batch = await dispatch(push, rpc);
assert.ok(ticket);
assert.equal((await dispatch(push, rpc)).claimed, 0);
assert.equal(
  (await query("select rally_click($1,'늦게 참석') ok", [ticket]))[0].ok,
  true,
);
assert.equal(
  (await query("select rally_click($1,'늦게 참석') ok", [ticket]))[0].ok,
  false,
);
await query(
  "update rally.events set deadline=remind+interval '1 minute' where id=$1",
  [target],
);
await assert.rejects(run("vote", { id: target, answer: "늦게 참석" }));
await assert.rejects(run("vote", { id: target, answer: "cancel" }));
console.log("PASS dispatch, one-time action, deadline", batch);
const gps = load.events.at(-3).id;
await query(
  "update rally.events set start_at=now() at time zone 'Asia/Seoul',remind=(now() at time zone 'Asia/Seoul')-interval '2 hours',deadline=(now() at time zone 'Asia/Seoul')-interval '1 hour',lat=37,lng=127 where id=$1",
  [gps],
);
await assert.rejects(run("checkin", { id: gps, lat: 38, lng: 127 }));
await run("checkin", { id: gps, lat: 37.0001, lng: 127 });
assert.equal(
  (await query("select * from rally.attendance where event=$1", [gps])).length,
  1,
);
console.log("PASS GPS radius");
const mass = load.events.at(-2).id;
const start = Date.now();
await Promise.all(
  load.members.map((m) => run("vote", { id: mass, answer: "참석" }, m.uid)),
);
assert.equal(
  (await run("load")).events.find((e) => e.id === mass).counts[0],
  50,
);
console.log("PASS 50 queued votes in", Date.now() - start, "ms");
const dump = await db.dumpDataDir();
await db.close();
const restored = new PGlite({ loadDataDir: dump });
const data = await call(restored, "load", { club });
assert.equal(data.events.find((e) => e.id === mass).counts[0], 50);
assert.equal(data.ledger[0].amount, 12000);
await restored.close();
console.log("PASS local backup and restore");
