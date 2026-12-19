import { PGlite } from "@electric-sql/pglite";
import fs from "node:fs";
export const owner = "00000000-0000-4000-8000-000000000001";
export async function open(path) {
  const db = new PGlite(path);
  if (!(await db.query("select to_regclass('rally.clubs') t")).rows[0].t) {
    await db.exec(
      `create role authenticated;create role anon;create role service_role;create schema auth;create table auth.users(id uuid primary key default gen_random_uuid());create function auth.uid() returns uuid language sql as $$select current_setting('rally.user_id',true)::uuid$$;`,
    );
    const migrations = new URL("./migrations/", import.meta.url);
    for (const file of fs.readdirSync(migrations).sort()) {
      if (file.endsWith(".sql"))
        await db.exec(fs.readFileSync(new URL(file, migrations), "utf8"));
    }
    await db.exec(`insert into auth.users values('${owner}');insert into auth.users select gen_random_uuid() from generate_series(1,49);
 insert into rally.profiles select id,case when id='${owner}' then '김민준' else substr('이박김최정강윤한장오',1+(n%10)::int,1)|| (array['지훈','서연','도윤','민지','현우','예린','준서','나영','지수','수현','하늘'])[1+(n%11)::int] end from (select id,row_number() over() n from auth.users) t;
 insert into rally.clubs(name,place,about) values('한강 배구 동호회','한강 실내체육관','매주 화·금·일 함께 운동해요.');
 insert into rally.members select c.id,p.id,case when p.id='${owner}' then '회장' else '회원' end,'활동',current_date-30 from rally.clubs c,rally.profiles p;
 insert into rally.notices(club,title,body,pinned,created) select id,'정기 운동 코트 이용 안내','운동 시작 10분 전까지 2번 코트 앞에 모여 주세요.',true,now()-interval '1 day' from rally.clubs;
 insert into rally.notices(club,title,body,pinned,created) select id,'이번 달 회비 납부 안내','회비 탭에서 납부 내역을 확인해 주세요.',false,now()-interval '3 days' from rally.clubs;
 insert into rally.notices(club,title,body,pinned,created) select id,'신규 회원을 환영합니다!','무릎 보호대와 실내 운동화를 준비해 주세요.',false,now()-interval '5 days' from rally.clubs;
 insert into rally.rules(club,spec) select id,'{"repeat":"weekly","days":["2","5","0"],"title":"{요일} 정기 운동","time":"19:00","alarm":"12:00","before":0,"offset":0}'::jsonb||jsonb_build_object('date',(now() at time zone 'Asia/Seoul')::date,'place',place) from rally.clubs;
 select rally.expand_schedule(id) from rally.clubs;
 insert into rally.votes select e.id,t.id,case when n<=24 then '참석' else '늦게 참석' end from (select id from rally.events order by start_at limit 3) e,(select id,row_number() over() n from rally.profiles where id<>'${owner}') t where n<=29;
 `);
  }
  return db;
}
export async function call(db, op, p = {}, uid = owner) {
  return db.transaction(async (t) => {
    await t.query("select set_config('rally.user_id',$1,true)", [uid]);
    return (
      await t.query("select public.rally_api($1,$2) result", [
        op,
        JSON.stringify(p),
      ])
    ).rows[0].result;
  });
}
