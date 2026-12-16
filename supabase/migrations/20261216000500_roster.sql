create role rally_roster nologin noinherit nobypassrls;
create role rally_club_removal nologin noinherit nobypassrls;
-- The initial migration returned active_role ownership privileges.
grant rally_identity to current_user;
grant execute on function rally.active_role(uuid) to rally_roster, rally_club_removal;
revoke rally_identity from current_user;

grant rally_roster to current_user;
grant usage, create on schema rally to rally_roster;
grant execute on function rally.actor() to rally_roster;
grant select, update(name,description,invite_code) on rally.clubs to rally_roster;
grant select, update(role,status,joined_on) on rally.members to rally_roster;
grant select(id,name,avatar_url) on rally.profiles to rally_roster;
create policy roster_clubs on rally.clubs for select to rally_roster using (rally.active_role(id) is not null);
create policy roster_edit on rally.clubs for update to rally_roster using (rally.active_role(id) = 'owner');
create policy roster_read on rally.members for select to rally_roster using (
  user_id = rally.actor() or rally.active_role(club_id) in ('manager','owner')
  or (status = 'active' and rally.active_role(club_id) = 'member')
);
create policy roster_profiles on rally.profiles for select to rally_roster using (
  exists(select from rally.members m where m.user_id = profiles.id and m.status <> 'withdrawn')
);
create policy roster_change on rally.members for update to rally_roster
  using (user_id = rally.actor() or rally.active_role(club_id) in ('owner','manager'))
  with check (true);
-- Keep the invite check in the existing operator function.
grant rally_operator to current_user;
create policy reapply on rally.members for update to rally_operator
  using (user_id = rally.actor() and status = 'withdrawn')
  with check (user_id = rally.actor() and role = 'member' and status = 'pending'
    and exists(select from rally.clubs c where c.id = club_id and c.invite_code = current_setting('rally.invitation',true)));
create or replace function rally.request_join(p_code text) returns boolean
language plpgsql security definer set search_path = '' as $$
declare target uuid;
begin
  perform set_config('rally.invitation',p_code,true);
  select id into target from rally.clubs where invite_code = p_code;
  if target is not null then
    update rally.members set status='pending', joined_on=null
      where club_id=target and user_id=rally.actor() and status='withdrawn';
    insert into rally.members(club_id,user_id) values(target,rally.actor()) on conflict do nothing;
  end if;
  perform set_config('rally.invitation','',true);
  return target is not null and exists(select from rally.members
    where club_id=target and user_id=rally.actor() and status='pending');
end $$;
revoke rally_operator from current_user;

create function rally.get_club(p_club uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
select jsonb_build_object('id',id,'name',name,'description',description,'role',rally.active_role(id))
  from rally.clubs where id=p_club
$$;
revoke all on function rally.get_club(uuid) from public, anon, authenticated, service_role;
grant execute on function rally.get_club(uuid) to authenticated;
alter function rally.get_club(uuid) owner to rally_roster;

create function public.get_club(p_club uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select rally.get_club(p_club)
$$;
revoke all on function public.get_club(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_club(uuid) to authenticated;

create function rally.get_invite(p_club uuid) returns text
language sql stable security definer set search_path = '' as $$
select invite_code from rally.clubs where id=p_club and rally.active_role(id)='owner'
$$;
revoke all on function rally.get_invite(uuid) from public, anon, authenticated, service_role;
grant execute on function rally.get_invite(uuid) to authenticated;
alter function rally.get_invite(uuid) owner to rally_roster;

create function public.get_invite(p_club uuid) returns text
language sql stable security invoker set search_path = '' as $$
  select rally.get_invite(p_club)
$$;
revoke all on function public.get_invite(uuid) from public, anon, authenticated, service_role;
grant execute on function public.get_invite(uuid) to authenticated;

create function rally.list_members(p_club uuid) returns jsonb
language sql stable security definer set search_path = '' as $$
select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,'role',m.role,
    'status',m.status,'avatar_url',p.avatar_url) order by p.name,p.id),'[]'::jsonb)
  from rally.members m join rally.profiles p on p.id=m.user_id
  where m.club_id=p_club and m.status<>'withdrawn' and rally.active_role(p_club) is not null
$$;
revoke all on function rally.list_members(uuid) from public, anon, authenticated, service_role;
grant execute on function rally.list_members(uuid) to authenticated;
alter function rally.list_members(uuid) owner to rally_roster;

create function public.list_members(p_club uuid) returns jsonb
language sql stable security invoker set search_path = '' as $$
  select rally.list_members(p_club)
$$;
revoke all on function public.list_members(uuid) from public, anon, authenticated, service_role;
grant execute on function public.list_members(uuid) to authenticated;

create function rally.update_club(p_club uuid, p_name text, p_description text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update rally.clubs set name=btrim(p_name), description=p_description where id=p_club;
  return found;
end
$$;
revoke all on function rally.update_club(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function rally.update_club(uuid, text, text) to authenticated;
alter function rally.update_club(uuid, text, text) owner to rally_roster;

create function public.update_club(p_club uuid, p_name text, p_description text) returns boolean
language sql security invoker set search_path = '' as $$
  select rally.update_club(p_club, p_name, p_description)
$$;
revoke all on function public.update_club(uuid, text, text) from public, anon, authenticated, service_role;
grant execute on function public.update_club(uuid, text, text) to authenticated;

create function rally.rotate_invite(p_club uuid) returns text
language plpgsql security definer set search_path = '' as $$
declare code text;
begin
  update rally.clubs set invite_code=replace(gen_random_uuid()::text,'-','')
    where id=p_club returning invite_code into code;
  return code;
end
$$;
revoke all on function rally.rotate_invite(uuid) from public, anon, authenticated, service_role;
grant execute on function rally.rotate_invite(uuid) to authenticated;
alter function rally.rotate_invite(uuid) owner to rally_roster;

create function public.rotate_invite(p_club uuid) returns text
language sql security invoker set search_path = '' as $$
  select rally.rotate_invite(p_club)
$$;
revoke all on function public.rotate_invite(uuid) from public, anon, authenticated, service_role;
grant execute on function public.rotate_invite(uuid) to authenticated;

create function rally.leave_club(p_club uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update rally.members set status='withdrawn', role='member'
    where club_id=p_club and user_id=rally.actor() and role<>'owner' and status<>'withdrawn';
  return found;
end
$$;
revoke all on function rally.leave_club(uuid) from public, anon, authenticated, service_role;
grant execute on function rally.leave_club(uuid) to authenticated;
alter function rally.leave_club(uuid) owner to rally_roster;

create function public.leave_club(p_club uuid) returns boolean
language sql security invoker set search_path = '' as $$
  select rally.leave_club(p_club)
$$;
revoke all on function public.leave_club(uuid) from public, anon, authenticated, service_role;
grant execute on function public.leave_club(uuid) to authenticated;

create function rally.set_manager(p_club uuid, p_user uuid, p_manager boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from rally.clubs where id=p_club for update;
  if not found or rally.active_role(p_club) is distinct from 'owner' then return false; end if;
  update rally.members set role=case when p_manager then 'manager' else 'member' end
    where club_id=p_club and user_id=p_user and status='active' and role<>'owner' and p_manager is not null;
  return found;
end
$$;
revoke all on function rally.set_manager(uuid, uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function rally.set_manager(uuid, uuid, boolean) to authenticated;
alter function rally.set_manager(uuid, uuid, boolean) owner to rally_roster;

create function public.set_manager(p_club uuid, p_user uuid, p_manager boolean) returns boolean
language sql security invoker set search_path = '' as $$
  select rally.set_manager(p_club, p_user, p_manager)
$$;
revoke all on function public.set_manager(uuid, uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function public.set_manager(uuid, uuid, boolean) to authenticated;

create function rally.set_member_active(p_club uuid, p_user uuid, p_active boolean) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  update rally.members set status=case when p_active then 'active' else 'inactive' end
    where club_id=p_club and user_id=p_user and role='member' and p_active is not null
      and status=case when p_active then 'inactive' else 'active' end
      and rally.active_role(p_club) in ('owner','manager');
  return found;
end
$$;
revoke all on function rally.set_member_active(uuid, uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function rally.set_member_active(uuid, uuid, boolean) to authenticated;
alter function rally.set_member_active(uuid, uuid, boolean) owner to rally_roster;

create function public.set_member_active(p_club uuid, p_user uuid, p_active boolean) returns boolean
language sql security invoker set search_path = '' as $$
  select rally.set_member_active(p_club, p_user, p_active)
$$;
revoke all on function public.set_member_active(uuid, uuid, boolean) from public, anon, authenticated, service_role;
grant execute on function public.set_member_active(uuid, uuid, boolean) to authenticated;

create function rally.transfer_owner(p_club uuid, p_user uuid) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from rally.clubs where id=p_club for update;
  if not found or rally.active_role(p_club) is distinct from 'owner' then return false; end if;
  perform 1 from rally.members where club_id=p_club and user_id=p_user
    and role<>'owner' and status='active' for update;
  if not found then return false; end if;
  -- Both policies see the same owner snapshot. Free the unique slot first.
  with outgoing as (
    update rally.members set role='member'
      where club_id=p_club and user_id=rally.actor() and role='owner' returning club_id
  )
  update rally.members set role='owner'
    where club_id in (select club_id from outgoing) and user_id=p_user;
  if not found then raise exception 'transfer failed'; end if;
  return true;
end
$$;
revoke all on function rally.transfer_owner(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function rally.transfer_owner(uuid, uuid) to authenticated;
alter function rally.transfer_owner(uuid, uuid) owner to rally_roster;

create function public.transfer_owner(p_club uuid, p_user uuid) returns boolean
language sql security invoker set search_path = '' as $$
  select rally.transfer_owner(p_club, p_user)
$$;
revoke all on function public.transfer_owner(uuid, uuid) from public, anon, authenticated, service_role;
grant execute on function public.transfer_owner(uuid, uuid) to authenticated;

revoke create on schema rally from rally_roster;
revoke rally_roster from current_user;

grant rally_club_removal to current_user;
grant usage, create on schema rally to rally_club_removal;
grant select(id,name),update(name),delete on rally.clubs to rally_club_removal;
create policy remove_club on rally.clubs for all to rally_club_removal using (rally.active_role(id)='owner');
grant select(club_id),delete on rally.events to rally_club_removal;
create policy remove_events on rally.events for all to rally_club_removal using (rally.active_role(club_id)='owner');
grant select(club_id),delete on rally.rules to rally_club_removal;
create policy remove_rules on rally.rules for all to rally_club_removal using (rally.active_role(club_id)='owner');
grant select(club_id),delete on rally.club_venues to rally_club_removal;
create policy remove_club_venues on rally.club_venues for all to rally_club_removal using (rally.active_role(club_id)='owner');
grant select(club_id),delete on rally.members to rally_club_removal;
create policy remove_members on rally.members for all to rally_club_removal using (rally.active_role(club_id)='owner');

create function rally.delete_club(p_club uuid, p_confirm_name text) returns boolean
language plpgsql security definer set search_path = '' as $$
begin
  perform 1 from rally.clubs where id=p_club and name=p_confirm_name for update;
  if not found then return false; end if;
  delete from rally.events where club_id=p_club;
  delete from rally.rules where club_id=p_club;
  delete from rally.club_venues where club_id=p_club;
  with removed as (
    delete from rally.members where club_id=p_club returning club_id
  )
  delete from rally.clubs where id in (select club_id from removed);
  if not found then raise exception 'club removal failed'; end if;
  return true;
end
$$;
revoke all on function rally.delete_club(uuid, text) from public, anon, authenticated, service_role;
grant execute on function rally.delete_club(uuid, text) to authenticated;
alter function rally.delete_club(uuid, text) owner to rally_club_removal;

create function public.delete_club(p_club uuid, p_confirm_name text) returns boolean
language sql security invoker set search_path = '' as $$
  select rally.delete_club(p_club, p_confirm_name)
$$;
revoke all on function public.delete_club(uuid, text) from public, anon, authenticated, service_role;
grant execute on function public.delete_club(uuid, text) to authenticated;

revoke create on schema rally from rally_club_removal;
revoke rally_club_removal from current_user;

grant rally_operator to current_user;
grant usage, create on schema rally to rally_operator;
grant select(name) on rally.clubs to rally_operator;
create policy pending_club on rally.clubs for select to rally_operator using (
  exists(select from rally.members m where m.club_id=id and m.user_id=rally.actor() and m.status='pending')
);

create function rally.preview_invite(p_code text) returns text
language plpgsql security definer set search_path = '' as $$
declare club_name text;
begin
  if rally.actor() is null then return null; end if;
  perform set_config('rally.invitation',p_code,true);
  select name into club_name from rally.clubs where invite_code=p_code;
  perform set_config('rally.invitation','',true);
  return club_name;
end
$$;
revoke all on function rally.preview_invite(text) from public, anon, authenticated, service_role;
grant execute on function rally.preview_invite(text) to authenticated;
alter function rally.preview_invite(text) owner to rally_operator;

create function public.preview_invite(p_code text) returns text
language sql security invoker set search_path = '' as $$
  select rally.preview_invite(p_code)
$$;
revoke all on function public.preview_invite(text) from public, anon, authenticated, service_role;
grant execute on function public.preview_invite(text) to authenticated;

create function rally.my_memberships() returns jsonb
language sql stable security definer set search_path = '' as $$
select coalesce(jsonb_agg(jsonb_build_object('id',m.club_id,'status',m.status,
    'name',case when m.status='pending' then c.name end) order by m.club_id),'[]'::jsonb)
  from rally.members m left join rally.clubs c on c.id=m.club_id
  where m.user_id=rally.actor() and m.status in ('pending','inactive')
$$;
revoke all on function rally.my_memberships() from public, anon, authenticated, service_role;
grant execute on function rally.my_memberships() to authenticated;
alter function rally.my_memberships() owner to rally_operator;

create function public.my_memberships() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select rally.my_memberships()
$$;
revoke all on function public.my_memberships() from public, anon, authenticated, service_role;
grant execute on function public.my_memberships() to authenticated;

revoke create on schema rally from rally_operator;
revoke rally_operator from current_user;
