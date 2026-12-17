-- PAS 0069: the mission letter reads two facts about the traveler from Geko Sede: gender and Oikos band
-- (professional profile). Only these two, only for the CAP or an administrator. Read only.
-- The person is matched by name, ignoring case, spacing and word order ("Spada Martina" = "Martina Spada");
-- if more than one person matches, nothing is returned.
-- Apply with the SQL Editor (NOT `supabase db push`). Run after pas_0068.

create or replace function pas.trip_person_geko(p_name text)
returns table (gender text, oikos_band text) as $$
declare
  k text;
  pid bigint;
  n int;
begin
  if not exists (select 1 from pas.user_roles where user_id = auth.uid() and role in ('CAP', 'ADMIN')) then
    raise exception 'Only the CAP or an administrator can read these data.';
  end if;
  select string_agg(w, ' ' order by w) into k
    from regexp_split_to_table(lower(trim(p_name)), '\s+') w;
  select count(*), min(p.id) into n, pid
    from geko_sede.people p
   where (select string_agg(w, ' ' order by w) from regexp_split_to_table(lower(trim(p.full_name)), '\s+') w) = k;
  if n <> 1 then
    return;
  end if;
  return query
    select case upper(left(trim(p.gender), 1))
             when 'F' then 'F' when 'D' then 'F' when 'M' then 'M' when 'U' then 'M'
           end,
           (select c.oikos_band
              from geko_sede.contracts c
             where c.person_id = p.id
               and nullif(trim(c.oikos_band), '') is not null
               and lower(trim(c.oikos_band)) <> 'n/a'
             order by c.start_date desc nulls last
             limit 1)
      from geko_sede.people p
     where p.id = pid;
end;
$$ language plpgsql security definer stable set search_path = pas, pg_temp;

revoke execute on function pas.trip_person_geko(text) from public, anon;
grant execute on function pas.trip_person_geko(text) to authenticated, service_role;

notify pgrst, 'reload schema';
