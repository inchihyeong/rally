-- Reuse the member role's RLS policies without exposing the rally schema.
grant rally_member to current_user;
grant create on schema rally to rally_member;

create function rally.my_clubs() returns jsonb
language sql stable security definer set search_path = '' as $$
  select coalesce(jsonb_agg(jsonb_build_object(
    'id', c.id, 'name', c.name, 'description', c.description, 'role', m.role
  ) order by c.created_at desc, c.id), '[]'::jsonb)
  from rally.members m
  join rally.clubs c on c.id = m.club_id
  where m.user_id = rally.actor() and m.status = 'active'
$$;
revoke all on function rally.my_clubs() from public, anon, authenticated, service_role;
grant execute on function rally.my_clubs() to authenticated;
alter function rally.my_clubs() owner to rally_member;
revoke create on schema rally from rally_member;
revoke rally_member from current_user;

create function public.my_clubs() returns jsonb
language sql stable security invoker set search_path = '' as $$
  select rally.my_clubs()
$$;
revoke all on function public.my_clubs() from public, anon, authenticated, service_role;
grant execute on function public.my_clubs() to authenticated;
