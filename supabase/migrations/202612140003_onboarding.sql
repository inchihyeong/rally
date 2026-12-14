-- Read only the caller's own onboarding state, without auto-creating a profile.
create function public.rally_registered() returns boolean language sql stable security definer set search_path=rally,pg_temp as $$
  select exists(select from profiles where id=auth.uid());
$$;
revoke all on function public.rally_registered() from public,anon;
grant execute on function public.rally_registered() to authenticated;
