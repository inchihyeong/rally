// Disposable in-memory PostgreSQL only. No environment variables or external DB.
import assert from "node:assert/strict";
import fs from "node:fs";
import { PGlite } from "@electric-sql/pglite";

const db = new PGlite();
const dir = new URL("../../backend/supabase/migrations/", import.meta.url);
const files = fs
  .readdirSync(dir)
  .filter((f) => f.endsWith(".sql"))
  .sort();
const sql = files
  .map((f) => fs.readFileSync(new URL(f, dir), "utf8"))
  .join("\n");
const one = async (query, args = []) =>
  Object.values((await db.query(query, args)).rows[0])[0];
const run = (s) => db.exec(s);
const check = async (s, expected) =>
  assert.deepEqual(await one(s), expected, s);
const denied = async (s, code = "42501") =>
  assert.rejects(run(s), (e) => e.code === code);
try {
  await run(`create role anon; create role authenticated; create role service_role bypassrls;
    create schema auth; create table auth.users(id uuid primary key default gen_random_uuid());
    create function auth.uid() returns uuid language sql as $$select current_setting('test.uid',true)::uuid$$;
    create function auth.jwt() returns jsonb language sql as $$select coalesce(current_setting('test.jwt',true),'{}')::jsonb$$;`);
  const backup = await db.dumpDataDir();
  await run("begin");
  await denied(sql + "\nselect 1/0;", "22012");
  await run("rollback");
  await check(
    "select to_regnamespace('rally') is null and to_regprocedure('public.rally_registered()') is null and to_regrole('rally_member') is null",
    true,
  );
  console.log("PASS rollback after injected failure");
  await run("begin;\n" + sql + "\ncommit;");
  await denied(sql, "42P06");
  await check(
    "select count(*)::int from pg_class where relnamespace='rally'::regnamespace and relkind='r' and relrowsecurity and relforcerowsecurity",
    9,
  );
  await check(
    "select count(*)::int from pg_constraint where connamespace='rally'::regnamespace and contype='f'",
    15,
  );
  const spec = fs.readFileSync(
    new URL("../../docs/database/mvp.dbml", import.meta.url),
    "utf8",
  );
  let count = 0;
  for (const [, table, body] of spec.matchAll(
    /Table rally\.(\w+) \{([\s\S]*?)\n\}/g,
  )) {
    const names = [...body.matchAll(/^  (\w+) (?!\{)/gm)].map((m) => m[1]);
    count += names.length;
    await check(
      `select json_agg(column_name order by ordinal_position) from information_schema.columns where table_schema='rally' and table_name='${table}'`,
      names,
    );
    for (const role of ["anon", "authenticated", "service_role"]) {
      await check(
        `select has_table_privilege('${role}','rally.${table}','select,insert,update,delete')`,
        false,
      );
    }
  }
  assert.equal(count, 64);
  console.log(
    "PASS clean install, duplicate rejection, DBML, RLS and direct grants",
    files,
  );
  const users = (
    await db.query(
      "insert into auth.users select gen_random_uuid() from generate_series(1,3) returning id",
    )
  ).rows.map((r) => r.id);
  const login = async (id) =>
    run(`reset role; set test.uid='${id}'; set role authenticated`);
  const [owner, member, guest] = users;
  const myClubs = "select public.my_clubs()";
  // Hosted Supabase does not grant our internal roles access to auth.
  await run(
    "revoke usage on schema auth from rally_identity, rally_member, rally_operator",
  );
  for (const role of ["anon", "authenticated", "service_role", "rally_token"]) {
    await check(
      `select has_function_privilege('${role}', 'rally.actor()', 'execute')`,
      false,
    );
  }
  for (const id of users) {
    await login(id);
    await check("select public.rally_registered()", false);
    await run("select public.save_profile('test')");
    await check("select public.rally_registered()", true);
  }
  await run(`set test.jwt='{"is_anonymous":true}'`);
  await check("select public.rally_registered()", false);
  await run(`set test.jwt='{}'`);
  await run("reset role");
  await login(owner);
  await check(myClubs, []);
  const { id: club, invite_code: code } = await one(
    "select public.create_club('A')",
  );
  await check(myClubs, [
    { id: club, name: "A", description: null, role: "owner" },
  ]);
  await login(guest);
  await one("select public.create_club('B')");
  await login(member);
  await check("select public.request_join('unknown')", false);
  await check(`select public.request_join('${code}')`, true);
  await check(myClubs, []);
  const approve = `select public.review_member('${club}','${member}',true)`;
  await check(approve, false);
  await login(guest);
  await check(approve, false);
  await login(owner);
  await check(approve, true);
  await login(member);
  await check(myClubs, [
    { id: club, name: "A", description: null, role: "member" },
  ]);
  await login(owner);
  await check(approve, false);
  const create = `select public.create_event('${club}','practice',now()+interval '2 hours',now()-interval '1 hour'`;
  await login(owner);
  const event = await one(create + ",null,1)");
  const early = await one(create + ",now()+interval '1 hour')");
  await denied(create + ",now()+interval '3 hours')", "23514");
  await check(
    `select count(*)::int from public.list_unanswered('${event}')`,
    2,
  );
  await login(guest);
  await denied(create + ")");
  await check(`select public.get_poll('${event}')`, null);
  await check(`select public.cast_vote('${event}','late')`, false);
  await login(member);
  await denied(create + ")");
  await denied("select * from rally.profiles");
  await denied("select rally.write_vote(null,null,null,null)");
  await denied("select rally.active_role(null)");
  await check(
    `select count(*)::int from public.list_unanswered('${event}')`,
    0,
  );
  const vote = (answer) =>
    check(`select public.cast_vote('${event}','${answer}')`, true);
  await vote("attending");
  await vote("late");
  await login(owner);
  await check(`select public.cast_vote('${event}','attending')`, false);
  await login(member);
  await check(`select public.cancel_vote('${event}')`, true);
  await run("reset role");
  await check(
    `select vote_deadline_at=start_at from rally.events where id='${event}'`,
    true,
  );
  await check(
    `select vote_deadline_at=start_at-interval '1 hour' from rally.events where id='${early}'`,
    true,
  );
  const device = await one(
    `insert into rally.devices(user_id,endpoint,subscription) values('${member}','https://example.test/a','{"endpoint":"https://example.test/a","keys":{"auth":"a","p256dh":"b"}}') returning id`,
  );
  const delivery = `insert into rally.deliveries(device_id,event_id,status,expires_at) values('${device}','${event}','sent',now()+interval`;
  await denied(delivery + " '3 hours')", "23514");
  const token = await one(delivery + " '1 hour') returning response_token");
  await run("set role anon");
  await denied("select public.rally_registered()");
  await denied(myClubs);
  const click = `select public.rally_click('${token}','late')`;
  await check(click, true);
  await check(click, false);
  await run("reset role");
  await check(
    `select first_source from rally.votes where event_id='${event}'`,
    "push",
  );
  await run(
    `update rally.events set vote_deadline_at=now() where id='${event}'`,
  );
  await login(member);
  await check(`select public.cancel_vote('${event}')`, false);
  const restored = new PGlite({ loadDataDir: backup });
  try {
    const state = await restored.query(
      "select to_regnamespace('rally') is null and to_regclass('auth.users') is not null as ok",
    );
    assert.equal(state.rows[0].ok, true);
    await restored.exec("begin;\n" + sql + "\ncommit;");
    assert.equal(
      (await restored.query("select count(*)::int as n from rally.members"))
        .rows[0].n,
      0,
    );
    console.log(
      "PASS restore pre-migration snapshot into separate DB and reapply",
    );
  } finally {
    await restored.close();
  }
  console.log(
    "PASS profiles, isolation, scheduling, voting, capacity, deadline, push token",
  );
} catch (e) {
  console.error(
    e.message,
    e.code,
    e.where,
    e.position && sql.slice(e.position - 80, Number(e.position) + 80),
    e.stack.split("\n").filter((s) => s.includes("migration.test.mjs")),
  );
  process.exitCode = 1;
} finally {
  await db.close();
}
