create schema rally;
revoke all on schema rally from public, anon, authenticated;
set search_path=rally,public;
create table profiles(id uuid primary key references auth.users on delete cascade, name text not null check(length(trim(name)) between 1 and 40));
create table clubs(id uuid primary key default gen_random_uuid(), name text not null check(length(trim(name)) between 1 and 60), place text, about text, code text unique default left(replace(gen_random_uuid()::text,'-',''),16));
create table members(club uuid references clubs on delete cascade, uid uuid references profiles on delete cascade, role text default '회원' check(role in ('회장','총무','운영진','회원')), status text default '신청' check(status in ('신청','활동','휴식')), joined date default current_date, primary key(club,uid));
create unique index leader on members(club) where role='회장';
create table rules(id uuid primary key default gen_random_uuid(), club uuid references clubs on delete cascade, expanded date, spec jsonb);
create table events(id uuid primary key default gen_random_uuid(), club uuid references clubs on delete cascade, rule uuid references rules on delete set null, original date, title text not null check(length(trim(title)) between 1 and 80), place text, note text, start_at timestamp not null, deadline timestamp not null, remind timestamp not null, cap int check(cap>0), lat float, lng float, cancelled boolean default false, unique(rule,original), check(remind<deadline and deadline<=start_at));
create table votes(event uuid references events on delete cascade, uid uuid references profiles on delete cascade, answer text not null check(answer in ('참석','늦게 참석')), primary key(event,uid));
create table attendance(event uuid references events on delete cascade, uid uuid references profiles on delete cascade, primary key(event,uid));
create table notices(id uuid primary key default gen_random_uuid(),club uuid references clubs on delete cascade,title text,body text,pinned boolean,created timestamptz default now());
create table fees(id uuid primary key default gen_random_uuid(),club uuid references clubs on delete cascade,uid uuid references profiles on delete set null,title text,due date not null,amount int check(amount>0),discount int default 0,paid int default 0,account text,unique(club,uid,title,due),check(discount>=0 and paid>=0 and paid+discount<=amount));
create table ledger(id uuid primary key default gen_random_uuid(),club uuid references clubs on delete cascade,fee uuid unique references fees on delete cascade,title text,category text,amount bigint not null, shared boolean,day date default (now() at time zone 'Asia/Seoul')::date);
create table history(club uuid references clubs on delete cascade, actor uuid references profiles on delete set null, action text, detail jsonb, created timestamptz default now());
create table devices(id uuid primary key default gen_random_uuid(), uid uuid references profiles on delete cascade, sub jsonb, endpoint text unique);
create table deliveries(device uuid references devices on delete cascade,event uuid references events on delete cascade, token uuid unique default gen_random_uuid(), retry timestamptz, done boolean default false, primary key(device,event));
do $$ declare t text; begin
for t in select tablename from pg_tables where schemaname='rally' loop execute format('alter table rally.%I enable row level security',t); end loop; end $$;

create function expand_schedule(target uuid) returns void language plpgsql set search_path=rally,pg_temp as $$
declare r rules; s jsonb; d date; a date; b date; today date:=(now() at time zone 'Asia/Seoul')::date;
begin
for r in select * from rules where club=target and (expanded is null or (expanded<today+56 and spec->>'repeat'<>'once')) for update loop
 s:=r.spec; a:=(s->>'date')::date; b:=greatest(a,today+56);
 for d in select generate_series(greatest(a,today-1,r.expanded+1)::timestamp,b,'1 day')::date loop
 if (s->>'repeat'='weekly' and (s->'days') ? extract(dow from d)::int::text)
 or (s->>'repeat'='monthly' and extract(day from d)=extract(day from a))
 or (s->>'repeat'='once' and d=a) then
 insert into events(club,rule,original,title,place,note,start_at,deadline,remind,cap,lat,lng)
 values(target,r.id,d,replace(s->>'title','{요일}',substr('일월화수목금토',extract(dow from d)::int+1,1)||'요일'),s->>'place',s->>'note',d+(s->>'time')::time,d+(s->>'time')::time-make_interval(mins=>coalesce(nullif(s->>'before','')::int,0)),d-(s->>'offset')::int+(s->>'alarm')::time,nullif(s->>'cap','')::int,nullif(s->>'lat','')::float,nullif(s->>'lng','')::float)
 on conflict(rule,original) do nothing;
 end if;
 exit when s->>'repeat'='once';
 end loop;
 update rules set expanded=b where id=r.id;
end loop;
end $$;

create function cast_vote(who uuid, eid uuid, choice text) returns void language plpgsql set search_path=rally,pg_temp as $$
declare e events;
begin
select * into e from events where id=eid for update;
if not found or e.cancelled or e.deadline<=clock_timestamp() at time zone 'Asia/Seoul' or not exists(select from members where club=e.club and uid=who and status='활동') then raise exception '마감되었거나 참여 권한이 없습니다.'; end if;
if choice='cancel' then
 delete from votes where event=eid and uid=who;
 return;
end if;
if choice in ('참석','늦게 참석') and (select count(*) from votes v join members m on m.uid=v.uid and m.club=e.club and m.status='활동' where event=eid and v.uid<>who)>=e.cap then raise exception '참석 정원이 찼습니다.';end if;
insert into votes values(eid,who,choice) on conflict(event,uid) do update set answer=excluded.answer;
end $$;

create function public.rally_api(op text,p jsonb default '{}') returns jsonb language plpgsql security definer set search_path=rally,pg_temp as $$
declare u uuid:=auth.uid(); c uuid:=nullif(p->>'club','')::uuid; x uuid:=(p->>'id')::uuid; r text; staff boolean; admin boolean; finance boolean; e events; f fees; localnow timestamp:=now() at time zone 'Asia/Seoul'; ep text:=p->'sub'->>'endpoint'; previous jsonb;
begin
if u is null then raise exception '로그인이 필요합니다.';end if;
insert into profiles values(u,coalesce(nullif(trim(p->>'initial'),''),'새 회원')) on conflict do nothing;
if op='profile' then update profiles set name=trim(p->>'name') where id=u;
elsif op='deleteUser' then
 if exists(select from members where uid=u and role='회장') then raise exception '먼저 회장을 위임하거나 모임을 삭제하세요.';end if;
 delete from auth.users where id=u;return '{}';
elsif op='subscribe' then
 if ep is null or ep !~ '^https://(fcm[.]googleapis[.]com|([a-z0-9-]+[.])*push[.]apple[.]com|updates[.]push[.]services[.]mozilla[.]com|([a-z0-9-]+[.])*notify[.]windows[.]com)/' then raise exception '지원하지 않는 푸시 주소입니다.';end if;
 delete from devices where endpoint=ep and uid=u;
 insert into devices(uid,sub,endpoint) values(u,p->'sub',ep);
elsif op='unsubscribe' then delete from devices where uid=u and endpoint=ep;
elsif op='create' then
 insert into clubs(name,place,about) values(p->>'name',p->>'place',p->>'about') returning id into c;
 insert into members(club,uid,role,status) values(c,u,'회장','활동');
elsif op='join' then
 select id into c from clubs where code=lower(trim(p->>'code'));
 if not found then raise exception '초대 코드를 확인해 주세요.';end if;
 insert into members(club,uid) values(c,u) on conflict do nothing;
elsif op<>'load' then
 perform 1 from clubs where id=c for update;
 select role into r from members where club=c and uid=u and status='활동';
 if r is null then raise exception '접근 권한이 없습니다.';end if;
 staff:=r<>'회원';admin:=r in ('회장','운영진'); finance:=r in ('회장','총무');
 if op='vote' then
 perform cast_vote(u,(select id from events where id=x and club=c),p->>'answer');
 elsif op='club' and r='회장' then update clubs set name=p->>'name',place=p->>'place',about=p->>'about' where id=c;
 elsif op='deleteClub' and r='회장' then delete from clubs where id=c;c:=null;
 elsif op='rotate' and r='회장' then update clubs set code=left(replace(gen_random_uuid()::text,'-',''),16) where id=c;
 elsif op='member' and admin and x<>u and exists(select from members where club=c and uid=x and role<>'회장' and (role='회원' or r='회장')) then
 if p->>'status'='삭제' then delete from members where club=c and uid=x;
 elsif p ? 'role' and r='회장' then
 if p->>'role'='회장' then update members set role='회원' where club=c and uid=u;end if;
 update members set role=p->>'role',status='활동' where club=c and uid=x;
 elsif p->>'status' in ('휴식','활동') then update members set status=p->>'status' where club=c and uid=x;
 else raise exception '권한을 확인하세요.';end if;
 elsif op='schedule' and staff then
 if p->>'date' is null or p->>'time' is null or p->>'repeat' is null or (p->>'date')::date<localnow::date or p->>'repeat' not in ('once','weekly','monthly') or (p->>'repeat'='weekly' and jsonb_array_length(p->'days')=0) then raise exception '날짜와 반복 요일을 확인하세요.';end if;
 if (p->>'date')::date=localnow::date and (p->>'time')::time<=localnow::time and p->>'repeat'='once' then raise exception '시작 시간을 현재 이후로 설정하세요.';end if;
 insert into rules(club,spec) values(c,p-'sub');perform expand_schedule(c);
 elsif op='edit' and staff then
 update events set title=p->>'title',place=p->>'place',note=p->>'note',start_at=(p->>'start')::timestamp,remind=(p->>'remind')::timestamp,deadline=coalesce(nullif(p->>'deadline','')::timestamp,(p->>'start')::timestamp),cap=nullif(p->>'cap','')::int,lat=nullif(p->>'lat','')::float,lng=nullif(p->>'lng','')::float where id=x and club=c;
 elsif op in ('cancel','stop') and staff then
 select * into e from events where id=x and club=c;
 update events set cancelled=true where club=c and (id=x or (op='stop' and rule=e.rule and start_at>=localnow));
 if op='stop' then delete from rules where id=e.rule and club=c;end if;
 elsif op='notice' and staff then insert into notices(club,title,body,pinned) values(c,p->>'title',p->>'body',coalesce((p->>'pinned')::boolean,false));
 elsif op='removeNotice' and staff then delete from notices where club=c and id=x;
 elsif op='checkin' or (op='attendance' and staff) then
 select * into e from events where id=x and club=c and not cancelled;
 if not found then raise exception '일정을 확인하세요.';end if;
 if op='checkin' then
 if e.lat is null or e.lng is null or p->>'lat' is null or p->>'lng' is null or abs(extract(epoch from (localnow-e.start_at)))>7200 or
 6371000*2*asin(sqrt(power(sin(radians((p->>'lat')::float-e.lat)/2),2)+cos(radians(e.lat))*cos(radians((p->>'lat')::float))*power(sin(radians((p->>'lng')::float-e.lng)/2),2)))>200 then raise exception '시작 전후 2시간, 200m 이내에서 가능해요. 운영진에게 출석을 요청하세요.';end if;
 insert into attendance values(x,u) on conflict do nothing;
 elsif (p->>'present')::bool then insert into attendance select x,uid from members where club=c and uid=(p->>'uid')::uuid and status='활동' on conflict do nothing;
 else delete from attendance where event=x and uid=(p->>'uid')::uuid;end if;
 elsif op='charge' and finance then
 insert into fees(club,uid,title,amount,due,account) select c,uid,p->>'title',(p->>'amount')::int,(p->>'due')::date,p->>'account' from members where club=c and status='활동' and (x is null or uid=x) on conflict do nothing;
 elsif op='pay' and finance then
 select to_jsonb(t) into previous from fees t where id=x and club=c;
 update fees set paid=(p->>'paid')::int,discount=(p->>'discount')::int where id=x and club=c returning * into strict f;
 insert into ledger(club,fee,title,category,amount,shared) values(c,x,f.title,'회비',f.paid,false) on conflict(fee) do update set amount=excluded.amount;
 elsif op='entry' and finance then
 if x is null then insert into ledger(club,title,amount,category,shared,day) values(c,p->>'title',(p->>'amount')::bigint,p->>'category',coalesce((p->>'shared')::bool,false),(p->>'day')::date);
 else
 select to_jsonb(t) into previous from ledger t where club=c and id=x;
 update ledger set title=p->>'title',amount=(p->>'amount')::bigint,category=p->>'category',shared=coalesce((p->>'shared')::bool,false),day=(p->>'day')::date where club=c and id=x and fee is null;
 end if;
 else raise exception '권한 또는 요청을 확인하세요.';end if;
 if op in ('member','attendance','pay','entry','charge') then insert into history(club,actor,action,detail) values(c,u,op,jsonb_build_object('before',previous,'after',p-'sub'));end if;
end if;
if not exists(select from members where club=c and uid=u and status='활동') then select club into c from members where uid=u and status='활동' order by joined,club limit 1;end if;
select role into r from members where club=c and uid=u and status='활동';
staff:=r<>'회원';admin:=r in ('회장','운영진');finance:=r in ('회장','총무');
return jsonb_build_object('me',u,'name',(select name from profiles where id=u),'club',c,'role',r,'subscribed',exists(select from devices where uid=u and endpoint=ep),
'clubs',array(select jsonb_build_object('id',id,'name',name,'status',status,'about',case when status='활동' then about end,'place',case when status='활동' then place end,'code',case when role in ('회장','운영진') and status='활동' then code end) from clubs join members on id=club where uid=u order by name),
'members',array(select to_jsonb(m)||jsonb_build_object('name',name) from members m join profiles on id=uid where club=c and (admin or status='활동') order by joined,name),
'events',array(select (to_jsonb(t)-'lat'-'lng')||jsonb_build_object('gps',lat is not null and lng is not null,'votes',coalesce((select jsonb_object_agg(v.uid,answer) from votes v join members m on m.uid=v.uid and m.club=c and status='활동' where event=t.id),'{}'),'counts',(select jsonb_build_array(count(*) filter(where answer='참석'),count(*) filter(where answer='늦게 참석')) from votes v join members m on m.uid=v.uid and m.club=c and status='활동' where event=t.id),'present',array(select uid from attendance where event=t.id and (staff or uid=u)))||case when staff then jsonb_build_object('lat',lat,'lng',lng) else '{}' end from events t where club=c order by start_at),
'notices',array(select to_jsonb(n) from notices n where club=c order by pinned desc,created desc),
'fees',array(select to_jsonb(z) from fees z where club=c and (finance or uid=u) order by due desc),
'ledger',array(select to_jsonb(l) from ledger l where club=c and (finance or shared) order by day desc));
end $$;
revoke all on function public.rally_api from public,anon;
grant execute on function public.rally_api to authenticated;
reset search_path;


