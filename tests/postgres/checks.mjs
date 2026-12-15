import assert from "node:assert/strict";
import { setTimeout as delay } from "node:timers/promises";

async function scalar(client, sql, args = []) {
  const { rows } = await client.query(sql, args);
  assert.equal(rows.length, 1, sql);
  return Object.values(rows[0])[0];
}
const denied = (client, sql, args = [], code = "42501") =>
  assert.rejects(client.query(sql, args), (e) => e.code === code);

// Hold the event row until every participant is waiting inside PostgreSQL.
async function race(db, event, requests) {
  await db.query("begin");
  const jobs = [];
  try {
    await db.query("select id from rally.events where id=$1 for update", [
      event,
    ]);
    for (const [client, sql, args] of requests)
      jobs.push(scalar(client, sql, args));
    const results = Promise.allSettled(jobs);
    const pids = requests.map(([c]) => c.processID);
    assert.equal(new Set(pids).size, requests.length);
    const until = Date.now() + 8000;
    while (true) {
      await db.query("select pg_stat_clear_snapshot()");
      const waiting = await scalar(
        db,
        "select count(*)::int from pg_stat_activity where pid=any($1::int[]) and wait_event_type='Lock'",
        [pids],
      );
      if (waiting === requests.length) break;
      assert.ok(
        Date.now() < until,
        `Only ${waiting}/${pids.length} sessions waiting`,
      );
      await delay(25);
    }
    await db.query("commit");
    return (await results).map((r) => {
      if (r.status === "rejected") throw r.reason;
      return r.value;
    });
  } finally {
    await db.query("rollback");
    await Promise.allSettled(jobs);
  }
}

export async function runChecks(db, connect) {
  const count = 50;
  const ids = (
    await db.query(
      "insert into auth.users select gen_random_uuid() from generate_series(1,$1::int) returning id",
      [count],
    )
  ).rows.map((r) => r.id);
  const clients = await Promise.all(
    ids.map(async (id) => {
      const c = await connect();
      await c.query("select set_config('test.uid',$1,false)", [id]);
      await c.query("set role authenticated");
      await c.query("select public.save_profile('test')");
      return c;
    }),
  );
  const [owner, member, other] = clients;
  const club = await scalar(owner, "select public.create_club('A')");
  const second = await scalar(other, "select public.create_club('B')");
  const create = (c, id, cap) =>
    scalar(
      c,
      "select public.create_event($1,'practice',now()+interval '1 hour',now()-interval '1 hour',null,$2)",
      [id, cap],
    );
  const poll = await create(owner, club.id, 1);
  const foreign = await create(other, second.id, 1);
  const vote = "select public.cast_vote($1,$2)";
  const list = "select public.get_poll($1)";
  const anon = await connect();
  await anon.query("set role anon");
  await denied(anon, list, [poll]);
  const service = await connect();
  await service.query("set role service_role");
  for (const client of [anon, member, service]) {
    await denied(client, "select * from rally.votes");
    await denied(client, "select * from rally.devices");
    await denied(client, "select rally.write_vote(null,null,null,null)");
    assert.equal(
      await scalar(
        client,
        "select has_function_privilege(current_user,p.oid,'execute') from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='rally' and p.proname='revoke_participation'",
      ),
      false,
    );
    assert.equal(
      await scalar(
        client,
        "select has_function_privilege(current_user,p.oid,'execute') from pg_proc p join pg_namespace n on n.oid=p.pronamespace where n.nspname='rally' and p.proname='require_owner'",
      ),
      false,
    );
  }
  await denied(service, list, [poll]);
  await denied(member, "select * from rally.deliveries");
  await denied(
    member,
    "select public.create_event($1,'other',now(),now()-interval '1 hour')",
    [club.id],
  );
  assert.equal(await scalar(owner, list, [foreign]), null);
  assert.equal(await scalar(owner, vote, [foreign, "late"]), false);
  assert.equal(await scalar(other, list, [poll]), null);
  await member.query("select public.request_join($1)", [club.invite_code]);
  assert.equal(await scalar(member, list, [poll]), null);
  assert.equal(await scalar(member, vote, [poll, "late"]), false);
  await owner.query("select public.review_member($1,$2,false)", [
    club.id,
    ids[1],
  ]);
  assert.equal(
    await scalar(
      db,
      "select status from rally.members where club_id=$1 and user_id=$2",
      [club.id, ids[1]],
    ),
    "withdrawn",
  );
  assert.equal(await scalar(member, list, [poll]), null);
  await db.query(
    "insert into rally.members(club_id,user_id,status,joined_on) select $1,id,'active',current_date from auth.users where id<>$2 on conflict(club_id,user_id) do update set status='active', joined_on=current_date",
    [club.id, ids[0]],
  );
  await denied(
    other,
    "select public.create_event($1,'other',now(),now()-interval '1 hour')",
    [club.id],
  );
  await member.query(`set test.jwt='{"is_anonymous":true}'`);
  assert.equal(await scalar(member, list, [poll]), null);
  assert.equal(await scalar(member, vote, [poll, "attending"]), false);
  await member.query("set test.jwt='{}'");
  console.log(
    "PASS tenant isolation, mixed roles, pending/withdrawn and anonymous users",
  );

  const last = await race(
    db,
    poll,
    clients.map((c, i) => [c, vote, [poll, i % 2 ? "attending" : "late"]]),
  );
  assert.equal(last.filter(Boolean).length, 1);
  const winner = clients[last.indexOf(true)];
  const total = (event) =>
    scalar(db, "select count(*)::int from rally.votes where event_id=$1", [
      event,
    ]);
  assert.equal(await total(poll), 1);
  for (const answer of ["late", "attending", "attending"])
    assert.equal(await scalar(winner, vote, [poll, answer]), true);
  assert.equal(await total(poll), 1);
  console.log(
    "PASS 50 independent sessions contended for 1 seat, 1 accepted; repeat and change at capacity",
  );
  const same = await connect();
  await same.query("select set_config('test.uid',$1,false)", [ids[1]]);
  await same.query("set role authenticated");
  const repeat = await create(owner, club.id, 5);
  const duplicate = await race(db, repeat, [
    [member, vote, [repeat, "attending"]],
    [same, vote, [repeat, "late"]],
  ]);
  assert.deepEqual(duplicate, [true, true]);
  assert.equal(await total(repeat), 1);
  await denied(
    db,
    "update rally.events set capacity=0 where id=$1",
    [repeat],
    "23514",
  );
  const devices = [];
  for (const suffix of ["one", "two"]) {
    devices.push(
      await scalar(
        db,
        `insert into rally.devices(user_id,endpoint,subscription)
    values($1,$2,jsonb_build_object('endpoint',$2::text,'keys',jsonb_build_object('auth','test','p256dh','test'))) returning id`,
        [ids[1], "https://example.invalid/" + suffix],
      ),
    );
  }
  const ticket = (event, i = 0, status = "sent", seconds = 60) =>
    scalar(
      db,
      `insert into rally.deliveries(device_id,event_id,status,expires_at)
 values($1,$2,$3,now()+make_interval(secs=>$4)) returning response_token`,
      [devices[i], event, status, seconds],
    );
  const click = "select public.rally_click($1,'late')";
  const push = await create(owner, club.id, 5);
  const first = await ticket(push),
    next = await ticket(push, 1);
  const results = await race(db, push, [
    [anon, click, [first]],
    [same, click, [next]],
  ]);
  assert.equal(results.filter(Boolean).length, 1);
  assert.equal(await total(push), 1);
  assert.equal(await scalar(anon, click, [first]), false);
  assert.equal(await scalar(anon, click, [next]), false);
  assert.equal(await scalar(member, vote, [push, "attending"]), true);
  assert.deepEqual(
    await scalar(
      db,
      "select array[first_source,source] from rally.votes where event_id=$1",
      [push],
    ),
    ["push", "web"],
  );
  const stale = await create(owner, club.id, 5);
  const old = await ticket(stale);
  await member.query(vote, [stale, "attending"]);
  await member.query("select public.cancel_vote($1)", [stale]);
  assert.equal(await scalar(anon, click, [old]), false);
  assert.equal(await total(stale), 0);
  for (const [status, seconds] of [
    ["pending", 60],
    ["failed", 60],
    ["sent", -1],
  ]) {
    const e = await create(owner, club.id, 1);
    assert.equal(
      await scalar(anon, click, [await ticket(e, 0, status, seconds)]),
      false,
    );
    assert.equal(await total(e), 0);
  }
  console.log(
    "PASS duplicate submission, multi-device race, stale/expired/unsent tokens, source history",
  );
  const venue = await scalar(
    db,
    "insert into rally.club_venues(club_id,name,latitude,longitude) values($1,'gym',37,127) returning id",
    [second.id],
  );
  await denied(
    db,
    "update rally.events set venue_id=$1 where id=$2",
    [venue, poll],
    "23503",
  );
  for (const change of ["is_cancelled=true", "vote_deadline_at=now()"]) {
    const e = await create(owner, club.id, 2);
    const token = await ticket(e);
    await db.query("update rally.events set " + change + " where id=$1", [e]);
    assert.equal(await scalar(member, vote, [e, "late"]), false);
    assert.equal(
      await scalar(member, "select public.cancel_vote($1)", [e]),
      false,
    );
    assert.equal(await scalar(anon, click, [token]), false);
  }
  const suspended = await create(owner, club.id, 2);
  const token = await ticket(suspended);
  const status = (s) =>
    db.query(
      "update rally.members set status=$1 where club_id=$2 and user_id=$3",
      [s, club.id, ids[1]],
    );
  await db.query(
    "insert into rally.members(club_id,user_id,status,joined_on) values ($1,$2,'active',current_date)",
    [second.id, ids[1]],
  );
  assert.equal(await scalar(member, vote, [foreign, "late"]), true);
  const otherEvent = await create(other, second.id, 2);
  const otherToken = await ticket(otherEvent);
  const past = await scalar(
    db,
    "insert into rally.events(club_id,title,remind_at,start_at) values ($1,'historical',now()-interval '2 days',now()-interval '1 day') returning id",
    [club.id],
  );
  await db.query(
    "insert into rally.votes(event_id,user_id,answer,source,first_source) values($1,$2,'late','web','web')",
    [past, ids[1]],
  );
  await status("inactive");
  assert.equal(await total(repeat), 0);
  assert.equal(
    await scalar(
      db,
      "select count(*)::int from rally.deliveries where response_token=$1",
      [token],
    ),
    0,
  );
  assert.equal(await scalar(member, list, [suspended]), null);
  assert.equal(await scalar(anon, click, [token]), false);
  await status("active");
  assert.equal(
    await scalar(anon, click, [token]),
    false,
    "old token after membership restoration",
  );
  assert.equal(
    await total(repeat),
    0,
    "future vote after membership suspension",
  );
  assert.equal(await total(past), 1);
  assert.equal(await total(foreign), 1);
  assert.equal(await scalar(anon, click, [otherToken]), true);
  assert.equal(await scalar(member, vote, [suspended, "late"]), true);
  await status("withdrawn");
  assert.equal(await total(suspended), 0);
  await denied(db, "delete from auth.users where id=$1", [ids[0]], "23514");
  await denied(
    db,
    "insert into rally.clubs(name) values('orphan')",
    [],
    "23514",
  );
  await db.query("begin");
  await db.query(
    "update rally.members set role='member' where club_id=$1 and user_id=$2",
    [club.id, ids[0]],
  );
  await db.query(
    "update rally.members set role='owner' where club_id=$1 and user_id=$2",
    [club.id, ids[2]],
  );
  await db.query("commit");
  await denied(
    owner,
    "select public.create_event($1,'old owner',now(),now()-interval '1 hour')",
    [club.id],
  );
  await create(other, club.id, 2);
  console.log(
    "PASS owner deletion rollback, transfer, other club and historical vote retention",
  );
  console.log("PASS cross-club venue, cutoff, cancellation and suspension");
}
