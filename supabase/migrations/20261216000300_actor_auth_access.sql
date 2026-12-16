-- Hosted Supabase restricts USAGE on auth. Only the fixed JWT lookup
-- needs its owner's access. Keep the existing internal-only EXECUTE grants.
alter function rally.actor() security definer set search_path = '';
