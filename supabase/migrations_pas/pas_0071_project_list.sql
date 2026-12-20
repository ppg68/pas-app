-- PAS 0071: list of the projects for the "Project code" drop-down of the requests.
-- Read from Progetti approvati (public.adm_progetti), ONLY the projects with the flag "Conta progetto" (conta_progetto).
-- Security-definer, read-only, exposes only project code + title, to PAS members and the CONTRACTS role.
-- Apply with psql / SQL Editor (NOT `supabase db push`). Run after pas_0070.

create or replace function pas.project_list()
returns table (codice text, titolo text)
language sql stable security definer set search_path = pas, public, pg_temp as $$
  select upper(btrim(p.codice)), max(nullif(btrim(p.titolo), ''))
  from public.adm_progetti p
  where p.conta_progetto
    and nullif(btrim(p.codice), '') is not null
    and (pas.has_contracts_access(auth.uid()) or pas.is_member(auth.uid()))
  group by upper(btrim(p.codice))
  order by 1
$$;

revoke all on function pas.project_list() from public, anon;
grant execute on function pas.project_list() to authenticated;

notify pgrst, 'reload schema';
