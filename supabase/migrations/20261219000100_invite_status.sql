grant rally_operator to current_user;
grant usage, create on schema rally to rally_operator;

create function rally.invite_status(p_code text) returns jsonb
language plpgsql security definer set search_path = '' as $$
declare result jsonb;
begin
  if rally.actor() is null then return null; end if;
  perform set_config('rally.invitation',p_code,true);
  select jsonb_build_object(
    'name',c.name,
    'status',case when m.status in ('active','pending','inactive') then m.status else 'eligible' end,
    'club_id',case when m.status='active' then c.id end
  ) into result
  from rally.clubs c left join rally.members m
    on m.club_id=c.id and m.user_id=rally.actor()
  where c.invite_code=p_code;
  perform set_config('rally.invitation','',true);
  return result;
end
$$;
revoke all on function rally.invite_status(text) from public, anon, authenticated, service_role;
grant execute on function rally.invite_status(text) to authenticated;
alter function rally.invite_status(text) owner to rally_operator;
revoke create on schema rally from rally_operator;
revoke rally_operator from current_user;

create function public.invite_status(p_code text) returns jsonb
language sql security invoker set search_path = '' as $$
  select rally.invite_status(p_code)
$$;
revoke all on function public.invite_status(text) from public, anon, authenticated, service_role;
grant execute on function public.invite_status(text) to authenticated;
