grant rally_member to current_user;
grant usage, create on schema rally to rally_member;
grant insert(user_id,endpoint,subscription), update(subscription), delete on rally.devices to rally_member;
create policy own_device_write on rally.devices for all to rally_member
  using (user_id=rally.actor()) with check (user_id=rally.actor());

create function rally.register_device(p_subscription jsonb) returns uuid
language plpgsql security definer set search_path = '' as $$
declare target uuid;
begin
  insert into rally.devices(user_id,endpoint,subscription)
    values(rally.actor(),p_subscription->>'endpoint',p_subscription)
    on conflict(endpoint) do update set subscription=excluded.subscription
      where rally.devices.user_id=rally.actor()
    returning id into target;
  return target;
end
$$;
revoke all on function rally.register_device(jsonb) from public, anon, authenticated, service_role;
grant execute on function rally.register_device(jsonb) to authenticated;
alter function rally.register_device(jsonb) owner to rally_member;

create function public.register_device(p_subscription jsonb) returns uuid
language sql security invoker set search_path = '' as $$
  select rally.register_device(p_subscription)
$$;
revoke all on function public.register_device(jsonb) from public, anon, authenticated, service_role;
grant execute on function public.register_device(jsonb) to authenticated;

create function rally.remove_device(p_endpoint text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  delete from rally.devices where endpoint=p_endpoint and user_id=rally.actor();
  return found;
end
$$;
revoke all on function rally.remove_device(text) from public, anon, authenticated, service_role;
grant execute on function rally.remove_device(text) to authenticated;
alter function rally.remove_device(text) owner to rally_member;

create function public.remove_device(p_endpoint text) returns boolean
language sql security invoker set search_path = '' as $$
  select rally.remove_device(p_endpoint)
$$;
revoke all on function public.remove_device(text) from public, anon, authenticated, service_role;
grant execute on function public.remove_device(text) to authenticated;

create function rally.device_registered(p_endpoint text) returns boolean
language sql stable security definer set search_path = '' as $$
select exists(select from rally.devices where endpoint=p_endpoint and user_id=rally.actor())
$$;
revoke all on function rally.device_registered(text) from public, anon, authenticated, service_role;
grant execute on function rally.device_registered(text) to authenticated;
alter function rally.device_registered(text) owner to rally_member;

create function public.device_registered(p_endpoint text) returns boolean
language sql stable security invoker set search_path = '' as $$
  select rally.device_registered(p_endpoint)
$$;
revoke all on function public.device_registered(text) from public, anon, authenticated, service_role;
grant execute on function public.device_registered(text) to authenticated;

revoke create on schema rally from rally_member;
revoke rally_member from current_user;

create role rally_dispatch nologin noinherit nobypassrls;
grant rally_dispatch to current_user;
grant usage, create on schema rally to rally_dispatch;
grant usage on schema rally to service_role;
grant select on rally.events,rally.devices,rally.members,rally.votes,rally.deliveries to rally_dispatch;
grant delete on rally.devices to rally_dispatch;
grant insert,update on rally.deliveries to rally_dispatch;
create policy dispatch_events on rally.events for select to rally_dispatch using (not is_cancelled);
create policy dispatch_devices on rally.devices for select to rally_dispatch using (true);
create policy dispatch_remove on rally.devices for delete to rally_dispatch using (true);
create policy dispatch_members on rally.members for select to rally_dispatch using (status='active');
create policy dispatch_votes on rally.votes for select to rally_dispatch using (true);
create policy dispatch_jobs on rally.deliveries for all to rally_dispatch using (true);

create function rally.rally_claim() returns jsonb
language plpgsql security definer set search_path = '' as $$
declare jobs jsonb;
begin
  -- Serialize short claim transactions, never network I/O.
  if not pg_try_advisory_xact_lock(41,1) then return '[]'::jsonb; end if;
  update rally.deliveries set status='failed', response_token=null
    where status='processing' and (expires_at<=now() or response_token is null
      or (retry_at<=now() and retry_count>=3));
  with candidates as (
    select e.id as event_id,v.id as device_id,e.vote_deadline_at as cutoff,
      e.title,e.club_id,v.subscription
    from rally.events e join rally.members m on m.club_id=e.club_id
    join rally.devices v on v.user_id=m.user_id
    left join rally.deliveries d on d.event_id=e.id and d.device_id=v.id
    where e.remind_at<=now() and e.vote_deadline_at>now() and not e.is_cancelled
      and m.status='active'
      and not exists(select from rally.votes x where x.event_id=e.id and x.user_id=m.user_id)
      and (d.event_id is null or (d.status='pending' and d.response_token is not null) or
        (d.status='processing' and d.retry_at<=now() and d.response_token is not null and d.retry_count<3))
    order by e.vote_deadline_at,e.id,v.id limit 100
  ), claimed as (
    insert into rally.deliveries as d(event_id,device_id,expires_at,status,retry_at)
      select event_id,device_id,cutoff,'processing',
        case when now()+interval '2 minutes'<cutoff then now()+interval '2 minutes' end
      from candidates
    on conflict(device_id,event_id) do update set
      status='processing',retry_count=d.retry_count+1,retry_at=excluded.retry_at,
      expires_at=excluded.expires_at,response_token=excluded.response_token
      where (d.status='pending' and d.response_token is not null) or (d.status='processing' and d.retry_at<=now()
        and d.response_token is not null and d.retry_count<3)
    returning event_id,device_id,response_token
  )
  select coalesce(jsonb_agg(jsonb_build_object('token',response_token,'sub',subscription,
    'event',event_id,'club',club_id,'title',title,'body','참석 여부를 알려주세요.',
    'ttl',floor(extract(epoch from cutoff-now()))::int)),'[]'::jsonb)
    into jobs from claimed join candidates using(event_id,device_id);
  return jobs;
end
$$;
revoke all on function rally.rally_claim() from public, anon, authenticated, service_role;
grant execute on function rally.rally_claim() to service_role;
alter function rally.rally_claim() owner to rally_dispatch;

create function public.rally_claim() returns jsonb
language sql security invoker set search_path = '' as $$
  select rally.rally_claim()
$$;
revoke all on function public.rally_claim() from public, anon, authenticated, service_role;
grant execute on function public.rally_claim() to service_role;

create function rally.can_send(p_token uuid) returns boolean
language sql stable security definer set search_path = '' as $$
select exists(
    select from rally.deliveries d join rally.devices v on v.id=d.device_id
    join rally.events e on e.id=d.event_id
    join rally.members m on m.club_id=e.club_id and m.user_id=v.user_id
    where d.response_token=p_token and d.status='processing' and d.expires_at>now()
      and e.remind_at<=now() and e.vote_deadline_at>now() and m.status='active' and not e.is_cancelled
      and not exists(select from rally.votes x where x.event_id=e.id and x.user_id=m.user_id)
  )
$$;
revoke all on function rally.can_send(uuid) from public, anon, authenticated, service_role;
grant execute on function rally.can_send(uuid) to service_role;
alter function rally.can_send(uuid) owner to rally_dispatch;

create function public.can_send(p_token uuid) returns boolean
language sql stable security invoker set search_path = '' as $$
  select rally.can_send(p_token)
$$;
revoke all on function public.can_send(uuid) from public, anon, authenticated, service_role;
grant execute on function public.can_send(uuid) to service_role;

create function rally.rally_ack(sent uuid[], expired uuid[]) returns void
language plpgsql security definer set search_path = '' as $$
begin
  delete from rally.devices v using rally.deliveries d
    where d.device_id=v.id and d.status='processing' and d.response_token=any(expired);
  update rally.deliveries set status='sent',sent_at=now()
    where status='processing' and response_token=any(sent);
end
$$;
revoke all on function rally.rally_ack(uuid[], uuid[]) from public, anon, authenticated, service_role;
grant execute on function rally.rally_ack(uuid[], uuid[]) to service_role;
alter function rally.rally_ack(uuid[], uuid[]) owner to rally_dispatch;

create function public.rally_ack(sent uuid[], expired uuid[]) returns void
language sql security invoker set search_path = '' as $$
  select rally.rally_ack(sent, expired)
$$;
revoke all on function public.rally_ack(uuid[], uuid[]) from public, anon, authenticated, service_role;
grant execute on function public.rally_ack(uuid[], uuid[]) to service_role;

revoke create on schema rally from rally_dispatch;
revoke rally_dispatch from current_user;
