import { open, call } from "./db.mjs";
import { gzipSync } from "node:zlib";
const db = await open();
const { club, members } = await call(db, "load");
const member = members.find((m) => m.role === "회원").uid;
const query = async (sql) => (await db.query(sql)).rows;
const storage = async () =>
  Number(
    (
      await query(
        "select sum(pg_total_relation_size(oid)) bytes from pg_class where relnamespace='rally'::regnamespace and relkind='r'",
      )
    )[0].bytes,
  );
const baseline = await storage();
for (let month = 1; month <= 12; month++) {
  await db.exec(`
 insert into rally.events(club,title,place,start_at,deadline,remind)
 select id,'화요일 정기 운동', place,current_date-i,current_date-i-interval '1 hour',current_date-i-interval '7 hour' from rally.clubs cross join generate_series(${month * 13 - 12},${month * 13}) i;
 insert into rally.votes select e.id,t.id,case when n<=30 then '참석' when n<=40 then '불참' else '미정' end from (select id from rally.events where rule is null order by start_at limit 13) e,(select id,row_number() over() n from rally.profiles) t where n<=45 on conflict do nothing;
 insert into rally.attendance select event,uid from rally.votes where answer='참석' on conflict do nothing;
 insert into rally.fees(club,uid,title,due,amount,paid) select club,uid,'${month}월 회비',current_date,20000,20000 from rally.members;
 insert into rally.ledger(club,fee,title,category,amount,shared) select club,id,title,'회비',paid,false from rally.fees on conflict do nothing;
 insert into rally.devices(uid,endpoint,sub) select id,id::text,'{}' from rally.profiles on conflict do nothing;
 insert into rally.deliveries(device,event,done) select d.id,e.id,true from rally.devices d cross join rally.events e where e.rule is null on conflict do nothing;
 `);
  if (![1, 6, 12].includes(month)) continue;
  const size = (x) => [
    Buffer.byteLength(JSON.stringify(x)),
    gzipSync(JSON.stringify(x)).length,
  ];
  const a = size(await call(db, "load", { club }, member)),
    b = size(await call(db, "load", { club }));
  const average = a[0] * 0.94 + b[0] * 0.06;
  console.log({
    month,
    member: a,
    owner: b,
    growth: (await storage()) - baseline,
    average,
    users: [39, 104, 390].map((n) => Math.floor(4e9 / n / average)),
  });
}
await db.close();
