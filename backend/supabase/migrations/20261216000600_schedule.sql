grant rally_member to current_user;
grant usage, create on schema rally to rally_member;


create function rally.list_venues(p_club uuid, p_venue uuid default null) returns jsonb
language sql stable security definer set search_path = '' as $$
select coalesce(jsonb_agg(to_jsonb(v) order by is_primary desc,name,id),'[]'::jsonb)
  from rally.club_venues v where club_id=p_club and (p_venue is null or id=p_venue)
$$;
revoke all on function rally.list_venues(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function rally.list_venues(uuid, uuid) to authenticated;
alter function rally.list_venues(uuid, uuid) owner to rally_member;

create function public.list_venues(p_club uuid, p_venue uuid default null) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select rally.list_venues(p_club, p_venue)
$$;
revoke all on function public.list_venues(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.list_venues(uuid, uuid) to authenticated;

create function rally.list_events(p_club uuid, p_event uuid default null, p_from timestamptz default null, p_until timestamptz default null) returns jsonb
language sql stable security definer set search_path = '' as $$
select coalesce(jsonb_agg(to_jsonb(e) order by start_at,id),'[]'::jsonb)
  from rally.events e where club_id=p_club and (p_event is null or id=p_event)
    and (p_from is null or start_at>=p_from) and (p_until is null or start_at<p_until)
$$;
revoke all on function rally.list_events(uuid, uuid, timestamptz, timestamptz) from public, anon, authenticated, service_role;
grant execute on function rally.list_events(uuid, uuid, timestamptz, timestamptz) to authenticated;
alter function rally.list_events(uuid, uuid, timestamptz, timestamptz) owner to rally_member;

create function public.list_events(p_club uuid, p_event uuid default null, p_from timestamptz default null, p_until timestamptz default null) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select rally.list_events(p_club, p_event, p_from, p_until)
$$;
revoke all on function public.list_events(uuid, uuid, timestamptz, timestamptz) from public, anon, authenticated, service_role;
grant execute on function public.list_events(uuid, uuid, timestamptz, timestamptz) to authenticated;

revoke create on schema rally from rally_member;
revoke rally_member from current_user;

grant rally_operator to current_user;
grant usage, create on schema rally to rally_operator;
grant insert, update(name,address,latitude,longitude,is_active,is_primary) on rally.club_venues to rally_operator;
grant update(title,start_at,remind_at,vote_deadline_at,capacity,venue_id,note,is_cancelled) on rally.events to rally_operator;
create policy staff_venue_write on rally.club_venues for all to rally_operator
  using (rally.active_role(club_id) in ('owner','manager'));
create policy staff_event_write on rally.events for update to rally_operator
  using (rally.active_role(club_id) in ('owner','manager'));

-- Serialize venue retirement with new references, including existing create_event.
create function rally.check_venue() returns trigger language plpgsql set search_path = '' as $$
begin
  if new.venue_id is not null then
    perform 1 from rally.club_venues where club_id=new.club_id and id=new.venue_id and is_active for share;
    if not found then raise exception 'unavailable venue' using errcode='23503'; end if;
  end if;
  return new;
end $$;
revoke all on function rally.check_venue() from public, anon, authenticated, service_role;
create trigger event_venue before insert or update of venue_id on rally.events
  for each row execute function rally.check_venue();
create trigger rule_venue before insert or update of venue_id on rally.rules
  for each row execute function rally.check_venue();

create function rally.save_venue(p_club uuid, p_name text, p_latitude float8, p_longitude float8, p_address text default null, p_primary boolean default false, p_venue uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare target uuid;
begin
  if p_primary then
    perform pg_advisory_xact_lock(hashtextextended(p_club::text,38));
    update rally.club_venues set is_primary=false where club_id=p_club and is_primary;
  end if;
  if p_venue is null then
    insert into rally.club_venues(club_id,name,address,latitude,longitude,is_primary)
      values(p_club,btrim(p_name),p_address,p_latitude,p_longitude,p_primary) returning id into target;
  else
    update rally.club_venues set name=btrim(p_name),address=p_address,latitude=p_latitude,
      longitude=p_longitude,is_primary=p_primary
      where id=p_venue and club_id=p_club and is_active returning id into target;
    if not found then raise exception 'unavailable venue' using errcode='23503'; end if;
  end if;
  return target;
end
$$;
revoke all on function rally.save_venue(uuid, text, float8, float8, text, boolean, uuid) from public, anon, authenticated, service_role;
grant execute on function rally.save_venue(uuid, text, float8, float8, text, boolean, uuid) to authenticated;
alter function rally.save_venue(uuid, text, float8, float8, text, boolean, uuid) owner to rally_operator;

create function public.save_venue(p_club uuid, p_name text, p_latitude float8, p_longitude float8, p_address text default null, p_primary boolean default false, p_venue uuid default null) returns uuid
language sql security invoker set search_path = '' as $$
  select rally.save_venue(p_club, p_name, p_latitude, p_longitude, p_address, p_primary, p_venue)
$$;
revoke all on function public.save_venue(uuid, text, float8, float8, text, boolean, uuid) from public, anon, authenticated, service_role;
grant execute on function public.save_venue(uuid, text, float8, float8, text, boolean, uuid) to authenticated;

create function rally.deactivate_venue(p_venue uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from rally.club_venues where id=p_venue and is_active for update;
  if not found or exists(select from rally.rules where venue_id=p_venue and is_active)
    or exists(select from rally.events where venue_id=p_venue and start_at>now() and not is_cancelled)
    then return false; end if;
  update rally.club_venues set is_active=false,is_primary=false where id=p_venue;
  return found;
end
$$;
revoke all on function rally.deactivate_venue(uuid) from public, anon, authenticated, service_role;
grant execute on function rally.deactivate_venue(uuid) to authenticated;
alter function rally.deactivate_venue(uuid) owner to rally_operator;

create function public.deactivate_venue(p_venue uuid) returns boolean
language sql security invoker set search_path = '' as $$
  select rally.deactivate_venue(p_venue)
$$;
revoke all on function public.deactivate_venue(uuid) from public, anon, authenticated, service_role;
grant execute on function public.deactivate_venue(uuid) to authenticated;

create function rally.save_event(p_event uuid, p_title text, p_start timestamptz, p_remind timestamptz, p_deadline timestamptz default null, p_capacity integer default null, p_venue uuid default null, p_note text default null) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update rally.events set title=btrim(p_title),start_at=p_start,remind_at=p_remind,
    vote_deadline_at=p_deadline,capacity=p_capacity,venue_id=p_venue,note=p_note
    where id=p_event and not is_cancelled and vote_deadline_at>clock_timestamp();
  return found;
end
$$;
revoke all on function rally.save_event(uuid, text, timestamptz, timestamptz, timestamptz, integer, uuid, text) from public, anon, authenticated, service_role;
grant execute on function rally.save_event(uuid, text, timestamptz, timestamptz, timestamptz, integer, uuid, text) to authenticated;
alter function rally.save_event(uuid, text, timestamptz, timestamptz, timestamptz, integer, uuid, text) owner to rally_operator;

create function public.save_event(p_event uuid, p_title text, p_start timestamptz, p_remind timestamptz, p_deadline timestamptz default null, p_capacity integer default null, p_venue uuid default null, p_note text default null) returns boolean
language sql security invoker set search_path = '' as $$
  select rally.save_event(p_event, p_title, p_start, p_remind, p_deadline, p_capacity, p_venue, p_note)
$$;
revoke all on function public.save_event(uuid, text, timestamptz, timestamptz, timestamptz, integer, uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.save_event(uuid, text, timestamptz, timestamptz, timestamptz, integer, uuid, text) to authenticated;

create function rally.cancel_event(p_event uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update rally.events set is_cancelled=true where id=p_event and not is_cancelled and start_at>clock_timestamp();
  return found;
end
$$;
revoke all on function rally.cancel_event(uuid) from public, anon, authenticated, service_role;
grant execute on function rally.cancel_event(uuid) to authenticated;
alter function rally.cancel_event(uuid) owner to rally_operator;

create function public.cancel_event(p_event uuid) returns boolean
language sql security invoker set search_path = '' as $$
  select rally.cancel_event(p_event)
$$;
revoke all on function public.cancel_event(uuid) from public, anon, authenticated, service_role;
grant execute on function public.cancel_event(uuid) to authenticated;

revoke create on schema rally from rally_operator;
revoke rally_operator from current_user;
