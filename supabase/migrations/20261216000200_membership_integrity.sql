-- Dedicated trigger role: include cancelled events, never expose a callable cleanup RPC.
create role rally_membership_guard nologin noinherit nobypassrls;
grant rally_membership_guard to current_user;
grant usage, create on schema rally to rally_membership_guard;
grant select(id) on rally.clubs to rally_membership_guard;
grant select(club_id,role,status) on rally.members to rally_membership_guard;
grant select(id,club_id,start_at) on rally.events to rally_membership_guard;
grant select(id,user_id) on rally.devices to rally_membership_guard;
grant select(event_id,user_id), delete on rally.votes to rally_membership_guard;
grant select(event_id,device_id,response_token), update(response_token) on rally.deliveries to rally_membership_guard;

create policy guard_clubs on rally.clubs for select to rally_membership_guard using (true);
create policy guard_members on rally.members for select to rally_membership_guard using (role = 'owner');
create policy guard_events on rally.events for select to rally_membership_guard using (true);
create policy guard_devices on rally.devices for select to rally_membership_guard using (true);
create policy guard_votes on rally.votes for select to rally_membership_guard using (true);
create policy guard_future_votes on rally.votes for delete to rally_membership_guard using (
  exists (select from rally.events e where e.id = votes.event_id and e.start_at > statement_timestamp())
);
create policy guard_deliveries on rally.deliveries for select to rally_membership_guard using (true);
create policy guard_tokens on rally.deliveries for update to rally_membership_guard
  using (response_token is not null) with check (response_token is null);

-- The membership row is already locked. write_vote locks that same row first.
create function rally.revoke_participation() returns trigger
language plpgsql security definer set search_path = '' as $$
begin
  if tg_op = 'UPDATE' then
    if new.club_id <> old.club_id or new.user_id <> old.user_id then
      raise exception 'membership key is immutable' using errcode = '23514';
    end if;
    if new.status = 'active' then return null; end if;
  end if;
  if old.status <> 'active' then return null; end if;

  update rally.deliveries d set response_token = null
    from rally.devices v, rally.events e
    where d.device_id = v.id and v.user_id = old.user_id
      and d.event_id = e.id and e.club_id = old.club_id
      and d.response_token is not null;
  delete from rally.votes v using rally.events e
    where v.event_id = e.id and v.user_id = old.user_id
      and e.club_id = old.club_id and e.start_at > statement_timestamp();
  return null;
end $$;
alter function rally.revoke_participation() owner to rally_membership_guard;
revoke all on function rally.revoke_participation() from public, anon, authenticated, service_role;
create trigger revoke_participation after update or delete on rally.members
  for each row execute function rally.revoke_participation();

-- A transfer may demote the old owner before promoting the new one in the same transaction.
create function rally.require_owner() returns trigger
language plpgsql security definer set search_path = '' as $$
declare target uuid;
begin
  if tg_table_name = 'clubs' then
    target := new.id;
  else
    if old.role <> 'owner' then return null; end if;
    target := old.club_id;
  end if;
  if exists (select from rally.clubs where id = target)
     and not exists (select from rally.members where club_id = target and role = 'owner' and status = 'active') then
    raise exception 'club requires an active owner' using errcode = '23514';
  end if;
  return null;
end $$;
alter function rally.require_owner() owner to rally_membership_guard;
revoke all on function rally.require_owner() from public, anon, authenticated, service_role;
create constraint trigger require_initial_owner after insert on rally.clubs
  deferrable initially deferred for each row execute function rally.require_owner();
create constraint trigger require_successor after update or delete on rally.members
  deferrable initially deferred for each row execute function rally.require_owner();

revoke create on schema rally from rally_membership_guard;
revoke rally_membership_guard from current_user;
