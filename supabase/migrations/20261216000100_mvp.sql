-- Rally v1.2. Fresh Supabase database only. Run the whole file atomically.
create schema rally;
revoke all on schema rally from public, anon, authenticated, service_role;
create table rally.profiles (
  id uuid constraint pk_profiles primary key constraint fk_profiles_auth references auth.users(id) on delete cascade,
  name varchar(40) not null constraint ck_profiles_name check (btrim(name) <> ''),
  avatar_url text,
  created_at timestamptz not null default now()
);

create table rally.clubs (
  id uuid default gen_random_uuid() constraint pk_clubs primary key,
  name varchar(60) not null constraint ck_clubs_name check (btrim(name) <> ''),
  description text,
  invite_code varchar(32) not null default replace(gen_random_uuid()::text, '-', '') constraint uq_clubs_invite unique,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table rally.members (
  club_id uuid not null constraint fk_members_club references rally.clubs on delete restrict,
  user_id uuid not null constraint fk_members_profile references rally.profiles on delete cascade,
  role varchar(20) not null default 'member' constraint ck_members_role check (role in ('owner','manager','member')),
  status varchar(20) not null default 'pending' constraint ck_members_status check (status in ('pending','active','inactive','withdrawn')),
  joined_on date,
  constraint pk_members primary key (club_id,user_id),
  constraint ck_members_joined check (case status when 'pending' then joined_on is null when 'active' then joined_on is not null else true end),
  constraint ck_members_privileged check (role = 'member' or status = 'active')
);
create unique index uq_members_owner on rally.members(club_id) where role = 'owner';
create index idx_members_status on rally.members(club_id,status);
create index idx_members_user on rally.members(user_id);

create table rally.club_venues (
  id uuid default gen_random_uuid() constraint pk_club_venues primary key,
  club_id uuid not null constraint fk_club_venues_club references rally.clubs on delete restrict,
  name varchar(100) not null constraint ck_club_venues_name check (btrim(name) <> ''),
  address text,
  latitude double precision not null constraint ck_club_venues_latitude check (latitude between -90 and 90),
  longitude double precision not null constraint ck_club_venues_longitude check (longitude between -180 and 180),
  is_primary boolean not null default false,
  is_active boolean not null default true,
  constraint uq_club_venues_club_id unique(club_id,id),
  constraint ck_club_venues_primary check (not is_primary or is_active)
);
create unique index uq_club_venues_primary on rally.club_venues(club_id) where is_primary;

create table rally.rules (
  id uuid default gen_random_uuid() constraint pk_rules primary key,
  club_id uuid not null constraint fk_rules_club references rally.clubs on delete restrict,
  venue_id uuid,
  schedule_spec jsonb not null constraint ck_rules_spec check (jsonb_typeof(schedule_spec) = 'object'),
  expanded_through_on date,
  is_active boolean not null default true,
  constraint uq_rules_club_id unique(club_id,id),
  constraint fk_rules_club_venue foreign key (club_id,venue_id) references rally.club_venues(club_id,id) on delete restrict
);

create table rally.events (
  id uuid default gen_random_uuid() constraint pk_events primary key,
  club_id uuid not null constraint fk_events_club references rally.clubs on delete restrict,
  rule_id uuid,
  original_on date,
  venue_id uuid,
  title varchar(100) not null constraint ck_events_title check (btrim(title) <> ''),
  note text,
  start_at timestamptz not null,
  vote_deadline_at timestamptz not null,
  remind_at timestamptz not null,
  capacity integer constraint ck_events_capacity check (capacity > 0),
  is_cancelled boolean not null default false,
  created_by uuid constraint fk_events_creator references rally.profiles on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint fk_events_club_rule foreign key (club_id,rule_id) references rally.rules(club_id,id) on delete restrict,
  constraint fk_events_club_venue foreign key (club_id,venue_id) references rally.club_venues(club_id,id) on delete restrict,
  constraint uq_events_occurrence unique(rule_id,original_on),
  constraint ck_events_occurrence check ((rule_id is null) = (original_on is null)),
  constraint ck_events_times check (remind_at < vote_deadline_at and vote_deadline_at <= start_at)
);
create index idx_events_start on rally.events(club_id,start_at);
create index idx_events_remind on rally.events(remind_at) where not is_cancelled;

create table rally.votes (
  event_id uuid not null constraint fk_votes_event references rally.events on delete cascade,
  user_id uuid not null constraint fk_votes_profile references rally.profiles on delete cascade,
  answer varchar(20) not null constraint ck_votes_answer check (answer in ('attending','late')),
  first_source varchar(20) not null constraint ck_votes_first_source check (first_source in ('web','push')),
  source varchar(20) not null constraint ck_votes_source check (source in ('web','push')),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint pk_votes primary key(event_id,user_id)
);
create index idx_votes_user on rally.votes(user_id);

create table rally.devices (
  id uuid default gen_random_uuid() constraint pk_devices primary key,
  user_id uuid not null constraint fk_devices_profile references rally.profiles on delete cascade,
  subscription jsonb not null,
  endpoint text not null constraint uq_devices_endpoint unique,
  created_at timestamptz not null default now(),
  constraint ck_devices_subscription check ((
    endpoint like 'https://_%' and subscription->>'endpoint' = endpoint
    and length(subscription#>>'{keys,auth}') > 0 and length(subscription#>>'{keys,p256dh}') > 0
  ) is true)
);
create index idx_devices_user on rally.devices(user_id);

create table rally.deliveries (
  device_id uuid not null constraint fk_deliveries_device references rally.devices on delete cascade,
  event_id uuid not null constraint fk_deliveries_event references rally.events on delete cascade,
  response_token uuid default gen_random_uuid() constraint uq_deliveries_token unique,
  expires_at timestamptz not null,
  status varchar(20) not null default 'pending' constraint ck_deliveries_status check (status in ('pending','processing','sent','failed')),
  retry_at timestamptz,
  retry_count integer not null default 0 constraint ck_deliveries_retry check (retry_count >= 0),
  sent_at timestamptz,
  constraint pk_deliveries primary key(device_id,event_id)
);
create index idx_deliveries_retry on rally.deliveries(status,retry_at);
create index idx_deliveries_event on rally.deliveries(event_id);

create function rally.touch_updated_at() returns trigger language plpgsql set search_path = '' as $$
begin
  new.updated_at := clock_timestamp();
  return new;
end $$;
create trigger touch_clubs before update on rally.clubs for each row execute function rally.touch_updated_at();
create trigger touch_events before update on rally.events for each row execute function rally.touch_updated_at();
create trigger touch_votes before update on rally.votes for each row execute function rally.touch_updated_at();

create function rally.event_deadline() returns trigger language plpgsql set search_path = '' as $$
begin
  new.vote_deadline_at := coalesce(new.vote_deadline_at, new.start_at);
  return new;
end $$;
create trigger default_deadline before insert or update on rally.events for each row execute function rally.event_deadline();

-- Deny by default. No table access for API roles, even via direct SQL.
revoke all on all tables in schema rally from public, anon, authenticated, service_role;
do $$
declare t text;
begin
  for t in select tablename from pg_tables where schemaname = 'rally' loop
    execute format('alter table rally.%I enable row level security', t);
    execute format('alter table rally.%I force row level security', t);
  end loop;
end $$;

-- NOLOGIN owners only. Membership for the migration runner is temporary.
create role rally_identity nologin noinherit nobypassrls;
create role rally_member nologin noinherit nobypassrls;
create role rally_operator nologin noinherit nobypassrls;
create role rally_token nologin noinherit nobypassrls;
grant rally_identity, rally_member, rally_operator, rally_token to current_user;
grant usage, create on schema rally to rally_identity, rally_member, rally_operator, rally_token;
grant usage on schema auth to rally_identity, rally_member, rally_operator;
grant execute on function auth.uid(), auth.jwt() to rally_identity, rally_member, rally_operator;
grant usage on schema rally to authenticated, anon;

create function rally.actor() returns uuid language sql stable set search_path = '' as $$
  select case when coalesce((auth.jwt()->>'is_anonymous')::boolean,false) then null else auth.uid() end
$$;

grant select on rally.members to rally_identity;
create policy membership_lookup on rally.members for select to rally_identity using (true);
create function rally.active_role(p_club uuid) returns text language sql stable security definer set search_path = '' as $$
  select m.role from rally.members m
  where m.club_id = p_club and m.user_id = rally.actor() and m.status = 'active'
$$;
alter function rally.active_role(uuid) owner to rally_identity;

grant select on rally.profiles to rally_member;
grant insert(id,name,avatar_url), update(name,avatar_url) on rally.profiles to rally_member;
create policy own_profile on rally.profiles to rally_member
  using (id = rally.actor()) with check (id = rally.actor());

create function rally.registered() returns boolean language sql stable security definer set search_path = '' as $$
  select exists(select from rally.profiles where id = rally.actor())
$$;
alter function rally.registered() owner to rally_member;
create function rally.save_profile(p_name text, p_avatar_url text) returns void
language sql security definer set search_path = '' as $$
  insert into rally.profiles(id,name,avatar_url) values(rally.actor(),btrim(p_name),p_avatar_url)
  on conflict(id) do update set name = excluded.name, avatar_url = excluded.avatar_url
$$;
alter function rally.save_profile(text,text) owner to rally_member;

grant select on rally.members to rally_member, rally_operator;
create policy member_list on rally.members for select to rally_member using (
  user_id = rally.actor() or (status = 'active' and rally.active_role(club_id) is not null)
);
create policy staff_list on rally.members for select to rally_operator using (
  rally.active_role(club_id) in ('owner','manager')
);
grant select(id,name,description,created_at,updated_at) on rally.clubs to rally_member;
create policy active_clubs on rally.clubs for select to rally_member using (rally.active_role(id) is not null);
grant select on rally.events, rally.club_venues to rally_member;
create policy active_events on rally.events for select to rally_member using (rally.active_role(club_id) is not null);
create policy active_venues on rally.club_venues for select to rally_member using (
  rally.active_role(club_id) is not null and (is_active or exists (
    select from rally.events e where e.venue_id = club_venues.id and e.start_at < now()
  ))
);
grant select on rally.events, rally.club_venues, rally.rules to rally_operator;
create policy staff_rules on rally.rules for select to rally_operator using (rally.active_role(club_id) in ('owner','manager'));
create policy staff_events on rally.events for select to rally_operator using (rally.active_role(club_id) in ('owner','manager'));
create policy staff_venues on rally.club_venues for select to rally_operator using (rally.active_role(club_id) in ('owner','manager'));
grant insert(club_id,title,note,start_at,vote_deadline_at,remind_at,capacity,venue_id,created_by) on rally.events to rally_operator;
create policy staff_create on rally.events for insert to rally_operator with check (
  rally.active_role(club_id) in ('owner','manager') and created_by = rally.actor()
  and (venue_id is null or exists (select from rally.club_venues v where v.id = events.venue_id and v.is_active))
);

create function rally.create_event(p_club uuid,p_title text,p_start timestamptz,p_remind timestamptz,
  p_deadline timestamptz,p_capacity integer,p_venue uuid,p_note text) returns uuid
language sql security definer set search_path = '' as $$
  insert into rally.events(club_id,title,start_at,remind_at,vote_deadline_at,capacity,venue_id,note,created_by)
  values(p_club,p_title,p_start,p_remind,p_deadline,p_capacity,p_venue,p_note,rally.actor()) returning id
$$;
alter function rally.create_event(uuid,text,timestamptz,timestamptz,timestamptz,integer,uuid,text) owner to rally_operator;

grant select on rally.votes to rally_member, rally_operator;
create policy member_votes on rally.votes for select to rally_member, rally_operator using (
  exists(select from rally.events e where e.id = votes.event_id)
);
grant select on rally.devices to rally_member;
create policy own_devices on rally.devices for select to rally_member using (user_id = rally.actor());

-- Token role is internal. Its only externally callable function accepts a single token and answer.
grant select on rally.members, rally.events, rally.votes, rally.devices, rally.deliveries to rally_token;
grant update(status) on rally.members to rally_token;
grant update(is_cancelled) on rally.events to rally_token;
grant update(response_token) on rally.deliveries to rally_token;
grant insert, update(answer,source), delete on rally.votes to rally_token;
create policy lock_members on rally.members for select to rally_token using (status = 'active');
create policy lock_events on rally.events for select to rally_token using (not is_cancelled);
-- FOR UPDATE requires UPDATE privilege and a matching policy. Block actual row changes.
create policy member_lock_only on rally.members for update to rally_token using (status = 'active') with check(false);
create policy event_lock_only on rally.events for update to rally_token using (not is_cancelled) with check(false);
create policy token_devices on rally.devices for select to rally_token using (true);
create policy token_read on rally.deliveries for select to rally_token using (true);
create policy consume on rally.deliveries for update to rally_token using (response_token is not null) with check(response_token is null);
create policy token_votes on rally.votes to rally_token using (
  exists(select from rally.events e where e.id = votes.event_id)
) with check (
  exists(select from rally.events e join rally.members m on m.club_id = e.club_id
         where e.id = votes.event_id and m.user_id = votes.user_id and e.vote_deadline_at > clock_timestamp())
);

create function rally.write_vote(p_user uuid,p_event uuid,p_answer text,p_token uuid)
returns boolean language plpgsql security definer set search_path = '' as $$
declare
  target rally.events%rowtype;
  existing boolean;
begin
  if p_user is null or p_answer is null or p_answer not in ('attending','late','cancel') then return false; end if;
  perform 1 from rally.members m join rally.events e on e.club_id = m.club_id
    where e.id = p_event and m.user_id = p_user and m.status = 'active' for update of m;
  if not found then return false; end if;
  select * into target from rally.events where id = p_event and not is_cancelled for update;
  if not found or target.vote_deadline_at <= clock_timestamp() then return false; end if;
  select exists(select from rally.votes where event_id = p_event and user_id = p_user) into existing;
  if p_token is not null then
    if existing or p_answer = 'cancel' then return false; end if;
    perform 1 from rally.deliveries d join rally.devices v on v.id = d.device_id
      where d.event_id = p_event and v.user_id = p_user and d.response_token = p_token
      and d.status in ('processing','sent') and d.expires_at > clock_timestamp() for update of d;
    if not found then return false; end if;
  end if;
  if p_answer = 'cancel' then
    delete from rally.votes where event_id = p_event and user_id = p_user;
  elsif existing then
    update rally.votes set answer = p_answer, source = 'web' where event_id = p_event and user_id = p_user;
  else
    if target.capacity is not null and (select count(*) from rally.votes where event_id = p_event) >= target.capacity then
      return false;
    end if;
    insert into rally.votes(event_id,user_id,answer,first_source,source)
    select p_event,p_user,p_answer,s,s from (select case when p_token is null then 'web' else 'push' end s) source;
  end if;
  update rally.deliveries d set response_token = null where d.event_id = p_event
    and d.device_id in (select id from rally.devices where user_id = p_user);
  return true;
end $$;
alter function rally.write_vote(uuid,uuid,text,uuid) owner to rally_token;

create function rally.cast_vote(p_event uuid,p_answer text) returns boolean
language sql security definer set search_path = '' as $$
  select rally.write_vote(rally.actor(),p_event,p_answer,null)
$$;
alter function rally.cast_vote(uuid,text) owner to rally_member;

create function rally.click(p_token uuid,p_answer text) returns boolean
language sql security definer set search_path = '' as $$
  select coalesce((select rally.write_vote(v.user_id,d.event_id,p_answer,p_token)
    from rally.deliveries d join rally.devices v on v.id = d.device_id
    where d.response_token = p_token and d.expires_at > clock_timestamp()
      and d.status in ('processing','sent')),false)
$$;
alter function rally.click(uuid,text) owner to rally_token;

create function rally.poll(p_event uuid) returns jsonb language sql stable security definer set search_path = '' as $$
  select jsonb_build_object('title',e.title,'start_at',e.start_at,'vote_deadline_at',e.vote_deadline_at,
    'is_cancelled',e.is_cancelled,'capacity',e.capacity,'votes',coalesce((
      select jsonb_agg(jsonb_build_object('user_id',v.user_id,'answer',v.answer))
      from rally.votes v where v.event_id = e.id),'[]'::jsonb))
  from rally.events e where e.id = p_event
$$;
alter function rally.poll(uuid) owner to rally_member;

create function rally.unanswered(p_event uuid) returns setof uuid language sql stable security definer set search_path = '' as $$
  select m.user_id from rally.events e join rally.members m on m.club_id = e.club_id
  where e.id = p_event and m.status = 'active'
    and not exists(select from rally.votes v where v.event_id = e.id and v.user_id = m.user_id)
$$;
alter function rally.unanswered(uuid) owner to rally_operator;

-- Prevent a token from outliving the poll on issue or schedule change.
create function rally.check_expiry() returns trigger language plpgsql security definer set search_path = '' as $$
declare cutoff timestamptz;
begin
  select vote_deadline_at into cutoff from rally.events where id = new.event_id for update;
  if cutoff is null or new.expires_at > cutoff or new.retry_at >= cutoff then
    raise exception 'invalid delivery window' using errcode = '23514';
  end if;
  return new;
end $$;
alter function rally.check_expiry() owner to rally_token;
create trigger check_expiry before insert or update of expires_at,retry_at,event_id on rally.deliveries
  for each row execute function rally.check_expiry();

create function rally.guard_event() returns trigger language plpgsql security definer set search_path = '' as $$
begin
  if new.club_id <> old.club_id or new.created_by is distinct from old.created_by and new.created_by is not null
     or (old.is_cancelled and not new.is_cancelled)
     or (old.vote_deadline_at <= clock_timestamp() and new.vote_deadline_at > old.vote_deadline_at)
     or new.capacity < (select count(*) from rally.votes where event_id = old.id) then
    raise exception 'invalid event update' using errcode = '23514';
  end if;
  if new.is_cancelled or new.vote_deadline_at < old.vote_deadline_at then
    update rally.deliveries set response_token = null where event_id = old.id;
  end if;
  return new;
end $$;
alter function rally.guard_event() owner to rally_token;
create trigger guard_event before update on rally.events for each row execute function rally.guard_event();

-- Joining a club starts with a high-entropy invitation. Never list all invitation codes.
grant insert(id,name,description,invite_code), select(id,invite_code) on rally.clubs to rally_operator;
grant insert(club_id,user_id,role,status,joined_on), update(status,joined_on) on rally.members to rally_operator;
create policy create_club on rally.clubs for insert to rally_operator with check (rally.actor() is not null);
create policy match_invite on rally.clubs for select to rally_operator using (
  rally.active_role(id) = 'owner' or invite_code = nullif(current_setting('rally.invitation',true),'')
);
create policy own_request on rally.members for select to rally_operator using (user_id = rally.actor());
create policy join_or_create on rally.members for insert to rally_operator with check (
  user_id = rally.actor() and (
    (role = 'member' and status = 'pending' and exists(
      select from rally.clubs c where c.id = club_id and c.invite_code = current_setting('rally.invitation',true)
    )) or (role = 'owner' and status = 'active' and club_id::text = current_setting('rally.creating',true))
  )
);
create policy approve_member on rally.members for update to rally_operator
  using (role = 'member' and status = 'pending' and rally.active_role(club_id) in ('owner','manager'))
  with check (role = 'member' and status in ('active','withdrawn') and rally.active_role(club_id) in ('owner','manager'));

create function rally.create_club(p_name text,p_description text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare
  new_id uuid := gen_random_uuid();
  code text := replace(gen_random_uuid()::text,'-','');
begin
  insert into rally.clubs(id,name,description,invite_code) values(new_id,btrim(p_name),p_description,code);
  perform set_config('rally.creating',new_id::text,true);
  insert into rally.members(club_id,user_id,role,status,joined_on)
    values(new_id,rally.actor(),'owner','active',(now() at time zone 'Asia/Seoul')::date);
  perform set_config('rally.creating','',true);
  return jsonb_build_object('id',new_id,'invite_code',code);
end $$;
alter function rally.create_club(text,text) owner to rally_operator;

create function rally.request_join(p_code text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare target uuid;
begin
  perform set_config('rally.invitation',p_code,true);
  select id into target from rally.clubs where invite_code = p_code;
  if target is not null then
    insert into rally.members(club_id,user_id) values(target,rally.actor()) on conflict do nothing;
  end if;
  perform set_config('rally.invitation','',true);
  return target is not null and exists(select from rally.members
    where club_id = target and user_id = rally.actor() and status = 'pending');
end $$;
alter function rally.request_join(text) owner to rally_operator;

create function rally.review_member(p_club uuid,p_user uuid,p_approve boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update rally.members set status = case when p_approve then 'active' else 'withdrawn' end,
    joined_on = case when p_approve then (now() at time zone 'Asia/Seoul')::date end
    where club_id = p_club and user_id = p_user and status = 'pending' and p_approve is not null;
  return found;
end $$;
alter function rally.review_member(uuid,uuid,boolean) owner to rally_operator;

revoke all on all functions in schema rally from public, anon, authenticated, service_role;
grant execute on function rally.actor() to rally_identity, rally_member, rally_operator;
grant execute on function rally.active_role(uuid) to rally_member, rally_operator;
grant execute on function rally.write_vote(uuid,uuid,text,uuid) to rally_member;
revoke create on schema rally from rally_member, rally_operator, rally_identity, rally_token;

-- Public API. Deny execution before granting only the listed callers.
create function public.rally_registered() returns boolean
language sql security invoker set search_path = '' as $$
  select rally.registered()
$$;
revoke all on function public.rally_registered() from public, anon, authenticated, service_role;
grant execute on function public.rally_registered(), rally.registered() to authenticated;

create function public.save_profile(p_name text,p_avatar_url text default null) returns void
language sql security invoker set search_path = '' as $$
  select rally.save_profile(p_name,p_avatar_url)
$$;
revoke all on function public.save_profile(text,text) from public, anon, authenticated, service_role;
grant execute on function public.save_profile(text,text), rally.save_profile(text,text) to authenticated;

create function public.create_event(p_club uuid,p_title text,p_start timestamptz,p_remind timestamptz,p_deadline timestamptz default null,p_capacity integer default null,p_venue uuid default null,p_note text default null) returns uuid
language sql security invoker set search_path = '' as $$
  select rally.create_event(p_club,p_title,p_start,p_remind,p_deadline,p_capacity,p_venue,p_note)
$$;
revoke all on function public.create_event(uuid,text,timestamptz,timestamptz,timestamptz,integer,uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.create_event(uuid,text,timestamptz,timestamptz,timestamptz,integer,uuid,text), rally.create_event(uuid,text,timestamptz,timestamptz,timestamptz,integer,uuid,text) to authenticated;

create function public.cast_vote(p_event uuid,p_answer text) returns boolean
language sql security invoker set search_path = '' as $$
  select rally.cast_vote(p_event,p_answer)
$$;
revoke all on function public.cast_vote(uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.cast_vote(uuid,text), rally.cast_vote(uuid,text) to authenticated;

create function public.cancel_vote(p_event uuid) returns boolean
language sql security invoker set search_path = '' as $$
  select rally.cast_vote(p_event,'cancel')
$$;
revoke all on function public.cancel_vote(uuid) from public, anon, authenticated, service_role;
grant execute on function public.cancel_vote(uuid), rally.cast_vote(uuid,text) to authenticated;

create function public.get_poll(p_event uuid) returns jsonb
language sql security invoker set search_path = '' as $$
  select rally.poll(p_event)
$$;
revoke all on function public.get_poll(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_poll(uuid), rally.poll(uuid) to authenticated;

create function public.list_unanswered(p_event uuid) returns setof uuid
language sql security invoker set search_path = '' as $$
  select * from rally.unanswered(p_event)
$$;
revoke all on function public.list_unanswered(uuid) from public, anon, authenticated, service_role;
grant execute on function public.list_unanswered(uuid), rally.unanswered(uuid) to authenticated;

create function public.rally_click(p_token uuid,p_answer text) returns boolean
language sql security invoker set search_path = '' as $$
  select rally.click(p_token,p_answer)
$$;
revoke all on function public.rally_click(uuid,text) from public, anon, authenticated, service_role;
grant execute on function public.rally_click(uuid,text), rally.click(uuid,text) to anon, authenticated;

create function public.create_club(p_name text,p_description text default null) returns jsonb
language sql security invoker set search_path = '' as $$
  select rally.create_club(p_name,p_description)
$$;
revoke all on function public.create_club(text,text) from public, anon, authenticated, service_role;
grant execute on function public.create_club(text,text), rally.create_club(text,text) to authenticated;

create function public.request_join(p_code text) returns boolean
language sql security invoker set search_path = '' as $$
  select rally.request_join(p_code)
$$;
revoke all on function public.request_join(text) from public, anon, authenticated, service_role;
grant execute on function public.request_join(text), rally.request_join(text) to authenticated;

create function public.review_member(p_club uuid,p_user uuid,p_approve boolean) returns boolean
language sql security invoker set search_path = '' as $$
  select rally.review_member(p_club,p_user,p_approve)
$$;
revoke all on function public.review_member(uuid,uuid,boolean) from public, anon, authenticated, service_role;
grant execute on function public.review_member(uuid,uuid,boolean), rally.review_member(uuid,uuid,boolean) to authenticated;

revoke rally_member, rally_operator, rally_token, rally_identity from current_user;
