-- Supabase SQL Editor. Enable pg_cron and pg_net and set both Vault secrets first.
do $$
begin
 if (select count(*) from vault.decrypted_secrets where name in ('rally_url','rally_cron'))<>2 then
 raise exception 'Set rally_url and rally_cron in Vault first';
 end if;
end $$;

select cron.schedule('rally-reminders','* * * * *',$job$
 select net.http_post(
  url:=(select decrypted_secret from vault.decrypted_secrets where name='rally_url')||'/functions/v1/remind',
  headers:=jsonb_build_object('Content-Type','application/json','x-cron-secret',(select decrypted_secret from vault.decrypted_secrets where name='rally_cron')),
  body:='{}'::jsonb, timeout_milliseconds:=50000
 );
$job$);
