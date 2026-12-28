-- `search_commercial_guidelines` is SECURITY DEFINER and returns the full body
-- of every match, so granting it to anon and authenticated let anyone holding
-- the public anon key read the whole commercial guideline corpus around the
-- table's RLS. Every caller in this repo uses the service role
-- (`supabaseAdmin`), so only that role needs it.
--
-- A later migration that drops and recreates this function must repeat this
-- block: a new function is executable by PUBLIC by default.

revoke all on function public.search_commercial_guidelines(
  text, extensions.vector, text[], text[], text, int
) from public, anon, authenticated;

grant execute on function public.search_commercial_guidelines(
  text, extensions.vector, text[], text[], text, int
) to service_role;
