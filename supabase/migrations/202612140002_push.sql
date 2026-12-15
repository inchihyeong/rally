create function public.rally_claim() returns jsonb language plpgsql security definer set search_path=rally,pg_temp as $$
declare cid uuid; localnow timestamp:=now() at time zone 'Asia/Seoul'; result jsonb;
begin
for cid in select id from clubs loop perform expand_schedule(cid);end loop;
insert into deliveries(device,event)
 select d.id,e.id from devices d join members m on m.uid=d.uid and m.status='활동' join events e on e.club=m.club
 where not e.cancelled and localnow>=e.remind and localnow<e.deadline and not exists(select from votes where event=e.id and uid=d.uid)
 on conflict do nothing;
with batch as (
select a.device,a.event from deliveries a join devices d on d.id=a.device join events e on e.id=a.event join members m on m.uid=d.uid and m.club=e.club and m.status='활동'
where not a.done and (retry is null or retry<now()) and not e.cancelled and localnow>=e.remind and localnow<e.deadline and not exists(select from votes where event=e.id and uid=d.uid)
limit 100 for update of a skip locked),
claimed as (update deliveries a set retry=now()+interval '5 minutes' from batch b where a.device=b.device and a.event=b.event returning a.*)
select coalesce(jsonb_agg(jsonb_build_object('sub',d.sub,'token',a.token,'event',e.id,'club',c.id,'title',c.name||' · '||e.title,'body',to_char(e.start_at,'MM/DD HH24:MI')||' · '||coalesce(e.place,'')||' · 참석하시나요?','ttl',greatest(1,extract(epoch from e.deadline-localnow)::int))),'[]') into result from claimed a join devices d on d.id=a.device join events e on e.id=a.event join clubs c on c.id=e.club;
return result;
end $$;
create function public.rally_ack(sent uuid[],expired uuid[]) returns void language plpgsql security definer set search_path=rally,pg_temp as $$
begin
update deliveries set done=true where token=any(sent);
delete from devices where id in (select device from deliveries where token=any(expired));
end $$;
create function public.rally_click(ticket uuid,choice text) returns boolean language plpgsql security definer set search_path=rally,pg_temp as $$
declare who uuid; eid uuid;
begin
select d.uid,a.event into who,eid from deliveries a join devices d on a.device=d.id where a.token=ticket for update of a;
if who is null or choice not in ('참석','늦게 참석') then return false;end if;
perform 1 from events where id=eid for update;
if exists(select from votes where uid=who and event=eid) then return false;end if;
perform cast_vote(who,eid,choice);
update deliveries set done=true,token=gen_random_uuid() where token=ticket;
return true;
end $$;
revoke all on function public.rally_claim(),public.rally_ack(uuid[],uuid[]),public.rally_click(uuid,text) from public,anon,authenticated;
grant execute on function public.rally_claim(),public.rally_ack(uuid[],uuid[]) to service_role;
grant execute on function public.rally_click(uuid,text) to anon,authenticated;
