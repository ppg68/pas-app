-- PAS 0074: in a country office the "Project code" drop-down lists only the projects of that country, i.e. whose
-- "Country" in Progetti approvati (public.adm_progetti.paese, free text) contains the Italian name of the country.
-- Read-only on Progetti approvati. Run after pas_0073.

begin;

alter table pas.countries add column if not exists ap_name text;
update pas.countries set ap_name = 'Libano' where code = 'LB' and ap_name is null;
update pas.countries set ap_name = 'Tunisia' where code = 'TN' and ap_name is null;
update pas.countries set ap_name = 'Mozambico' where code = 'MZ' and ap_name is null;

create or replace function pas.country_project_list(c text)
returns table (codice text, titolo text)
language sql stable security definer set search_path = pas, public, pg_temp as $$
  select upper(btrim(p.codice)), max(nullif(btrim(p.titolo), ''))
  from public.adm_progetti p
  join pas.countries k on k.code = c and nullif(btrim(k.ap_name), '') is not null
  where p.conta_progetto
    and nullif(btrim(p.codice), '') is not null
    and p.paese ilike '%' || btrim(k.ap_name) || '%'
    and pas.can_see_country(c)
  group by upper(btrim(p.codice))
  order by 1
$$;

revoke all on function pas.country_project_list(text) from public, anon;
grant execute on function pas.country_project_list(text) to authenticated;

commit;

notify pgrst, 'reload schema';
