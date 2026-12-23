-- PAS 0075: in a country office only the ACTIVE projects (status "In corso" in Progetti approvati) can be chosen.
-- Run after pas_0074. The headquarters list (pas.project_list) is not changed.

create or replace function pas.country_project_list(c text)
returns table (codice text, titolo text)
language sql stable security definer set search_path = pas, public, pg_temp as $$
  select upper(btrim(p.codice)), max(nullif(btrim(p.titolo), ''))
  from public.adm_progetti p
  join pas.countries k on k.code = c and nullif(btrim(k.ap_name), '') is not null
  where p.conta_progetto
    and btrim(p.status) = 'In corso'
    and nullif(btrim(p.codice), '') is not null
    and p.paese ilike '%' || btrim(k.ap_name) || '%'
    and pas.can_see_country(c)
  group by upper(btrim(p.codice))
  order by 1
$$;

notify pgrst, 'reload schema';
