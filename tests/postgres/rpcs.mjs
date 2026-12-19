import assert from "node:assert/strict";

export async function checkRpcs(db, connect) {
  async function client(role) {
    const conn = await connect();
    await conn.query("set role " + role);
    return async (sql, ...args) => {
      const { rows } = await conn.query(
        "select public." + sql + " as result",
        args,
      );
      return rows[0].result;
    };
  }
  async function user() {
    const {
      rows: [{ id }],
    } = await db.query("insert into auth.users default values returning id");
    const call = await client("authenticated");
    await call("save_profile(set_config('test.uid',$1,false))", id);
    return { id, call };
  }
  const { id: owner, call: a } = await user();
  const { id: member, call: b } = await user();
  const { call: outsider } = await user();
  const server = await client("service_role");
  const second = await client("service_role");
  const anon = await client("anon");
  const { id, invite_code } = await a("create_club('RPC')");
  assert.equal(await outsider("get_club($1)", id), null);
  assert.equal(await outsider("update_club($1,'wrong',null)", id), false);
  assert.equal(await a("update_club($1,'updated',null)", id), true);
  const code = await a("rotate_invite($1)", id);
  assert.notEqual(code, invite_code);
  assert.equal(await b("preview_invite($1)", code), "updated");
  await assert.rejects(anon("invite_status($1)", code), { code: "42501" });
  assert.equal(await b("invite_status($1)", invite_code), null);
  async function status(expected) {
    assert.deepEqual(await b("invite_status($1)", code), {
      name: "updated",
      status: expected,
      club_id: expected === "active" ? id : null,
    });
  }
  await status("eligible");
  assert.equal((await a("invite_status($1)", code)).club_id, id);
  assert.equal(await b("request_join($1)", invite_code), false);
  assert.equal(await b("request_join($1)", code), true);
  await status("pending");
  assert.deepEqual(await b("my_memberships()"), [
    { id, status: "pending", name: "updated" },
  ]);
  assert.equal((await a("list_members($1)", id)).length, 2);
  assert.equal(await b("request_join($1)", code), true);
  assert.equal(await outsider("review_member($1,$2,true)", id, member), false);
  assert.equal(await a("review_member($1,$2,false)", id, member), true);
  await status("eligible");
  assert.deepEqual(await b("my_memberships()"), []);
  assert.equal(await a("review_member($1,$2,true)", id, member), false);
  assert.equal(await b("request_join($1)", code), true);
  assert.equal(await a("review_member($1,$2,true)", id, member), true);
  assert.equal(await b("get_invite($1)", id), null);
  await status("active");
  assert.equal(await a("leave_club($1)", id), false);
  assert.equal(await a("set_member_active($1,$2,false)", id, member), true);
  await status("inactive");
  assert.equal(await b("request_join($1)", code), false);
  assert.equal(await a("set_member_active($1,$2,true)", id, member), true);
  assert.equal(await b("leave_club($1)", id), true);
  assert.equal(await b("request_join($1)", code), true);
  await a("review_member($1,$2,true)", id, member);
  assert.equal(await a("set_manager($1,$2,true)", id, member), true);
  assert.equal(await b("get_invite($1)", id), null);
  assert.equal(await b("rotate_invite($1)", id), null);
  assert.equal(await b("set_manager($1,$2,false)", id, owner), false);
  assert.equal(await b("transfer_owner($1,$2)", id, member), false);
  assert.equal(await a("transfer_owner($1,$2)", id, member), true);
  assert.equal(await b("transfer_owner($1,$2)", id, owner), true);
  console.log("PASS roster, invite rotation, rejoin, roles and transfer");
  const venue = await a("save_venue($1,'Gym',37,127,null,true)", id);
  assert.equal((await b("list_venues($1)", id))[0].id, venue);
  assert.deepEqual(await outsider("list_venues($1)", id), []);
  const create =
    "create_event($1,'game',now()+interval '3 hours',now()-interval '1 hour',null,3,$2)";
  const event = await a(create, id, venue);
  assert.equal(await a("deactivate_venue($1)", venue), false);
  assert.equal(
    await a(
      "save_event($1,'changed',now()+interval '4 hours',now()-interval '1 hour',now()+interval '2 hours',2,$2)",
      event,
      venue,
    ),
    true,
  );
  const [game] = await b("list_events($1,$2)", id, event);
  assert.equal(game.title, "changed");
  assert.ok(game.vote_deadline_at < game.start_at);
  assert.equal(await b("cancel_event($1)", event), false);
  assert.equal(await b("cast_vote($1,'late')", event), true);
  assert.equal(await a("cast_vote($1,'attending')", event), true);
  await assert.rejects(
    a("save_event($1,'x',now()+interval '2 hours',now(),null,1)", event),
    { code: "23514" },
  );
  assert.equal(await a("cancel_event($1)", event), true);
  assert.equal(await b("cast_vote($1,'late')", event), false);
  assert.equal(await a("deactivate_venue($1)", venue), true);
  await assert.rejects(a(create, id, venue), { code: "23503" });
  console.log("PASS venues, event edits, capacity and cancellation");
  const days = {
    2: { start: "19:00", remind: "12:00" },
    5: { start: "20:00", remind: "19:00", days_before: 1, early: 30 },
    7: { start: "09:00", remind: "07:00" },
  };
  const gym = await a("save_venue($1,'Gym 2',37,127,null,true)", id);
  const rule = await a("save_rule($1,'weekly',$2,$3)", id, days, gym);
  assert.equal(await a("deactivate_venue($1)", gym), false);
  assert.deepEqual(await b("list_rules($1)", id), []);
  const expand = "expand_rules('2099-02-07','2099-01-25')";
  await assert.rejects(a(expand), { code: "42501" });
  await assert.rejects(server("expand_rules('2099-01-01','2099-02-01')"), {
    code: "22023",
  });
  await db.query(`
    create function public.fail_expansion() returns trigger language plpgsql as $$
    begin raise exception 'injected expansion failure'; end $$;
    create trigger fail_expansion before update of expanded_through_on on rally.rules
      for each row execute function public.fail_expansion();
  `);
  await assert.rejects(server(expand), { code: "P0001" });
  await db.query(
    "drop trigger fail_expansion on rally.rules; drop function public.fail_expansion()",
  );
  assert.equal((await a("list_rules($1)", id))[0].expanded_through_on, null);
  const amounts = await Promise.all([server(expand), second(expand)]);
  assert.equal(amounts[0] + amounts[1], 6);
  const games = (await a("list_events($1)", id)).filter(
    (e) => e.rule_id === rule,
  );
  assert.equal(games.length, 6);
  const friday = games.find((e) => new Date(e.original_on).getUTCDay() === 5);
  assert.equal(new Date(friday.start_at).getUTCHours(), 11);
  assert.equal(
    Date.parse(friday.start_at) - Date.parse(friday.vote_deadline_at),
    1800000,
  );
  assert.equal(
    Date.parse(friday.start_at) - Date.parse(friday.remind_at),
    90000000,
  );
  await a("cancel_event($1)", friday.id);
  await a("save_rule($1,'new',$2,null,null,$3)", id, days, rule);
  assert.equal(await server(expand), 0);
  assert.equal(
    (await a("list_events($1,$2)", id, friday.id))[0].is_cancelled,
    true,
  );
  assert.equal(await a("stop_rule($1)", rule), true);
  assert.equal(await server("expand_rules('2099-02-28','2099-02-08')"), 0);
  console.log(
    "PASS KST recurrence, concurrent replay, month boundary and stop",
  );
  const sub = {
    endpoint: "https://example.test/rpc",
    keys: { auth: "test", p256dh: "test" },
  };
  await b("register_device($1)", sub);
  await assert.rejects(outsider("register_device($1)", sub), { code: "42501" });
  assert.equal(await outsider("remove_device($1)", sub.endpoint), false);
  await assert.rejects(a("rally_claim()"), { code: "42501" });
  assert.deepEqual(await server("rally_claim()"), []);
  const upcoming = await a(create, id, null);
  const batches = await Promise.all([
    server("rally_claim()"),
    second("rally_claim()"),
  ]);
  assert.equal(batches.flat().length, 1);
  const [job] = batches.flat();
  assert.equal(job.event, upcoming);
  assert.equal(await server("can_send($1)", job.token), true);
  assert.deepEqual(await second("rally_claim()"), []);
  await db.query(
    "update rally.deliveries set retry_at=now() where event_id=$1",
    [upcoming],
  );
  const [retry] = await second("rally_claim()");
  assert.notEqual(job.token, retry.token);
  await server("rally_ack($1,'{}')", [retry.token]);
  assert.equal(await anon("rally_click($1,'late')", retry.token), true);
  assert.equal(await anon("rally_click($1,'late')", retry.token), false);
  await a(create, id, null);
  const [expired] = await server("rally_claim()");
  await server("rally_ack('{}',$1)", [expired.token]);
  assert.equal(await b("device_registered($1)", sub.endpoint), false);
  await b("register_device($1)", sub);
  const [last] = await server("rally_claim()");
  assert.equal(await b("remove_device($1)", sub.endpoint), true);
  assert.equal(await server("can_send($1)", last.token), false);
  await b("register_device($1)", sub);
  const [pending] = await server("rally_claim()");
  await b("cast_vote($1,'attending')", pending.event);
  assert.equal(await server("can_send($1)", pending.token), false);
  assert.deepEqual(await server("rally_claim()"), []);
  const cancelled = await a(create, id, null);
  const [beforeCancel] = await server("rally_claim()");
  assert.equal(await a("cancel_event($1)", cancelled), true);
  assert.equal(await server("can_send($1)", beforeCancel.token), false);
  const suspended = await a(create, id, null);
  const [beforeSuspension] = await server("rally_claim()");
  assert.equal(beforeSuspension.event, suspended);
  await a("set_member_active($1,$2,false)", id, member);
  assert.equal(await server("can_send($1)", beforeSuspension.token), false);
  assert.deepEqual(await server("rally_claim()"), []);
  await a("set_member_active($1,$2,true)", id, member);
  assert.equal(
    await anon("rally_click($1,'late')", beforeSuspension.token),
    false,
  );
  await b("remove_device($1)", sub.endpoint);
  assert.equal(await b("delete_club($1,'updated')", id), false);
  assert.equal(await a("delete_club($1,'wrong')", id), false);
  assert.equal(await a("delete_club($1,'updated')", id), true);
  assert.deepEqual(await a("my_clubs()"), []);
  console.log("PASS claim, retry, acknowledgement, expiry and removal");
}
