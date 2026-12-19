grant rally_operator to current_user;
grant usage, create on schema rally to rally_operator;
grant insert(club_id,venue_id,schedule_spec),update(venue_id,schedule_spec,is_active) on rally.rules to rally_operator;
create policy staff_rule_write on rally.rules for all to rally_operator
  using (rally.active_role(club_id) in ('owner','manager'));

create function rally.save_rule(p_club uuid, p_title text, p_days jsonb, p_venue uuid default null, p_capacity integer default null, p_rule uuid default null) returns uuid
language plpgsql security definer set search_path = '' as $$
declare
  target uuid;
  day_spec record;
  spec jsonb;
begin
  if nullif(btrim(p_title),'') is null or length(p_title)>100 or p_capacity<=0
    or jsonb_typeof(p_days) is distinct from 'object' or p_days='{}'::jsonb then
    raise exception 'invalid rule' using errcode='22023';
  end if;
  for day_spec in select * from jsonb_each(p_days) loop
    if (day_spec.key ~ '^[1-7]$'
      and day_spec.value->>'start' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      and day_spec.value->>'remind' ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'
      and coalesce(day_spec.value->>'days_before','0') in ('0','1')
      and coalesce(day_spec.value->>'early','0') ~ '^[0-9]{1,4}$') is not true then
      raise exception 'invalid weekday or time' using errcode='22023';
    end if;
    if (date '2000-01-02' - coalesce((day_spec.value->>'days_before')::int,0))
        + (day_spec.value->>'remind')::time >= date '2000-01-02' + (day_spec.value->>'start')::time
        - make_interval(mins=>coalesce((day_spec.value->>'early')::int,0)) then
      raise exception 'reminder must precede cutoff' using errcode='22023';
    end if;
  end loop;
  spec:=jsonb_build_object('title',btrim(p_title),'days',p_days,'capacity',p_capacity);
  if p_rule is null then
    insert into rally.rules(club_id,venue_id,schedule_spec) values(p_club,p_venue,spec) returning id into target;
  else
    update rally.rules set venue_id=p_venue,schedule_spec=spec,is_active=true
      where id=p_rule and club_id=p_club returning id into target;
  end if;
  return target;
end
$$;
revoke all on function rally.save_rule(uuid, text, jsonb, uuid, integer, uuid) from public, anon, authenticated, service_role;
grant execute on function rally.save_rule(uuid, text, jsonb, uuid, integer, uuid) to authenticated;
alter function rally.save_rule(uuid, text, jsonb, uuid, integer, uuid) owner to rally_operator;

create function public.save_rule(p_club uuid, p_title text, p_days jsonb, p_venue uuid default null, p_capacity integer default null, p_rule uuid default null) returns uuid
language sql security invoker set search_path = '' as $$
  select rally.save_rule(p_club, p_title, p_days, p_venue, p_capacity, p_rule)
$$;
revoke all on function public.save_rule(uuid, text, jsonb, uuid, integer, uuid) from public, anon, authenticated, service_role;
grant execute on function public.save_rule(uuid, text, jsonb, uuid, integer, uuid) to authenticated;

create function rally.list_rules(p_club uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
select coalesce(jsonb_agg(to_jsonb(r) order by id),'[]'::jsonb) from rally.rules r where club_id=p_club
$$;
revoke all on function rally.list_rules(uuid) from public, anon, authenticated, service_role;
grant execute on function rally.list_rules(uuid) to authenticated;
alter function rally.list_rules(uuid) owner to rally_operator;

create function public.list_rules(p_club uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select rally.list_rules(p_club)
$$;
revoke all on function public.list_rules(uuid) from public, anon, authenticated, service_role;
grant execute on function public.list_rules(uuid) to authenticated;

create function rally.stop_rule(p_rule uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update rally.rules set is_active=false where id=p_rule and is_active;
  return found;
end
$$;
revoke all on function rally.stop_rule(uuid) from public, anon, authenticated, service_role;
grant execute on function rally.stop_rule(uuid) to authenticated;
alter function rally.stop_rule(uuid) owner to rally_operator;

create function public.stop_rule(p_rule uuid) returns boolean
language sql security invoker set search_path = '' as $$
  select rally.stop_rule(p_rule)
$$;
revoke all on function public.stop_rule(uuid) from public, anon, authenticated, service_role;
grant execute on function public.stop_rule(uuid) to authenticated;

revoke create on schema rally from rally_operator;
revoke rally_operator from current_user;

create role rally_scheduler nologin noinherit nobypassrls;
grant rally_scheduler to current_user;
grant usage, create on schema rally to rally_scheduler;
grant usage on schema rally to service_role;
grant select,update(expanded_through_on) on rally.rules to rally_scheduler;
grant select,update(is_active) on rally.club_venues to rally_scheduler;
grant insert,select(id,rule_id,original_on) on rally.events to rally_scheduler;
create policy scheduler_rules on rally.rules for all to rally_scheduler using (is_active);
create policy scheduler_venues on rally.club_venues for select to rally_scheduler using (is_active);
create policy scheduler_venue_lock on rally.club_venues for update to rally_scheduler using (is_active) with check(false);
create policy scheduler_events on rally.events for insert to rally_scheduler with check (rule_id is not null and created_by is null);
create policy scheduler_check on rally.events for select to rally_scheduler using (rule_id is not null);

create function rally.expand_rules(p_through date, p_from date default null) returns integer
language plpgsql security definer set search_path = '' as $$
declare
  rule rally.rules%rowtype;
  first_day date:=coalesce(p_from,(now() at time zone 'Asia/Seoul')::date);
  added integer;
  total integer:=0;
begin
  if p_through is null or p_through-first_day not between 0 and 366 then
    raise exception 'invalid expansion window' using errcode='22023';
  end if;
  for rule in select * from rally.rules where is_active
    and (expanded_through_on is null or expanded_through_on<p_through)
    order by id for update loop
    with days as (
      select first_day+i as day from generate_series(0,p_through-first_day) i
      where rule.expanded_through_on is null or first_day+i>rule.expanded_through_on
    ), slots as (
      select day,rule.schedule_spec->'days'->(extract(isodow from day)::int::text) as slot from days
    ), times as (
      select day,slot,(day+(slot->>'start')::time) at time zone 'Asia/Seoul' as starts
      from slots where slot is not null
    )
    insert into rally.events(club_id,rule_id,original_on,venue_id,title,capacity,start_at,vote_deadline_at,remind_at)
      select rule.club_id,rule.id,day,rule.venue_id,rule.schedule_spec->>'title',
        (rule.schedule_spec->>'capacity')::integer,starts,
        starts-make_interval(mins=>coalesce((slot->>'early')::int,0)),
        ((day-coalesce((slot->>'days_before')::int,0))+(slot->>'remind')::time) at time zone 'Asia/Seoul'
      from times on conflict(rule_id,original_on) do nothing;
    get diagnostics added = row_count;
    total:=total+added;
    update rally.rules set expanded_through_on=p_through where id=rule.id;
  end loop;
  return total;
end
$$;
revoke all on function rally.expand_rules(date, date) from public, anon, authenticated, service_role;
grant execute on function rally.expand_rules(date, date) to service_role;
alter function rally.expand_rules(date, date) owner to rally_scheduler;

create function public.expand_rules(p_through date, p_from date default null) returns integer
language sql security invoker set search_path = '' as $$
  select rally.expand_rules(p_through, p_from)
$$;
revoke all on function public.expand_rules(date, date) from public, anon, authenticated, service_role;
grant execute on function public.expand_rules(date, date) to service_role;

revoke create on schema rally from rally_scheduler;
revoke rally_scheduler from current_user;
