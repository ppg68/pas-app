-- DRY RUN of pas_0073: applies the whole migration, checks that every person still sees the same rows as
-- before, then ALWAYS raises an error on purpose so that NOTHING is saved.
-- Expected result: an "error" starting with DRY RUN OK.

begin;

create temp table seen (phase text, user_id uuid, tbl text, n bigint) on commit drop;

do $snap$
declare
  p record;
  t text;
  n bigint;
begin
  for p in select id from pas.profiles loop
    foreach t in array array['requests', 'offers', 'signatures', 'request_documents', 'request_files',
                             'payment_authorizations', 'invoices'] loop
      perform set_config('request.jwt.claims', json_build_object('sub', p.id, 'role', 'authenticated')::text, true);
      perform set_config('request.jwt.claim.sub', p.id::text, true);
      set local role authenticated;
      execute format('select count(*) from pas.%I', t) into n;
      reset role;
      insert into pg_temp.seen values ('before', p.id, t, n);
    end loop;
  end loop;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
end
$snap$;

-- ================= migration

do $$
begin
  if exists (select 1 from pas.requests where country is distinct from 'IT') then
    raise exception 'There are already requests with a country other than IT: check them before running pas_0073.';
  end if;
end $$;

-- ============================================================ tables
create table if not exists pas.countries (
  code text primary key check (code ~ '^[A-Z]{2}$' and code <> 'IT'),
  name text not null,
  currency text not null,
  active boolean not null default true,
  created_at timestamptz not null default now()
);

create table if not exists pas.country_roles (
  user_id uuid not null references pas.profiles(id) on delete cascade,
  country text not null references pas.countries(code),
  role pas.app_role not null check (role in ('BH', 'PM', 'LOG', 'CAR')),
  primary key (user_id, country, role)
);

create table if not exists pas.pending_country_roles (
  email text not null,
  country text not null references pas.countries(code),
  role pas.app_role not null check (role in ('BH', 'PM', 'LOG', 'CAR')),
  created_by uuid references pas.profiles(id) on delete set null,
  created_at timestamptz not null default now(),
  primary key (email, country, role)
);

insert into pas.countries (code, name, currency) values
  ('LB', 'Lebanon', 'USD'),
  ('TN', 'Tunisia', 'TND'),
  ('MZ', 'Mozambique', 'MZN')
on conflict (code) do nothing;

-- the thresholds of PR04 are in EUR: country requests also store the EUR value of the estimate
alter table pas.requests add column if not exists estimated_price_eur numeric;

-- ============================================================ helper functions (all about the signed-in user)
create or replace function pas.sees_all_countries()
returns boolean as $$
  select exists (select 1 from pas.user_roles where user_id = auth.uid() and role::text in ('ADMIN', 'RAC'));
$$ language sql security definer set search_path = pas, pg_temp stable;

create or replace function pas.is_country_user()
returns boolean as $$
  select exists (select 1 from pas.country_roles where user_id = auth.uid());
$$ language sql security definer set search_path = pas, pg_temp stable;

create or replace function pas.can_see_country(c text)
returns boolean as $$
  select case
    when c = 'IT' then pas.is_member(auth.uid())
    else pas.sees_all_countries()
         or exists (select 1 from pas.country_roles where user_id = auth.uid() and country = c)
  end;
$$ language sql security definer set search_path = pas, pg_temp stable;

-- HQ: the HQ roles. Country: the roles of that country; RAC and ADMIN of HQ are valid in every country.
create or replace function pas.has_role_in(c text, r text)
returns boolean as $$
  select case
    when c = 'IT' then exists (
      select 1 from pas.user_roles where user_id = auth.uid() and role::text = r)
    else exists (
           select 1 from pas.country_roles where user_id = auth.uid() and country = c and role::text = r)
         or (r in ('RAC', 'ADMIN') and exists (
           select 1 from pas.user_roles where user_id = auth.uid() and role::text = r))
  end;
$$ language sql security definer set search_path = pas, pg_temp stable;

-- PM / LOG / CAR / RAC / ADMIN of the country of the request
create or replace function pas.is_staff_in(c text)
returns boolean as $$
  select pas.has_role_in(c, 'PM') or pas.has_role_in(c, 'LOG') or pas.has_role_in(c, 'CAR')
      or pas.has_role_in(c, 'RAC') or pas.has_role_in(c, 'ADMIN');
$$ language sql security definer set search_path = pas, pg_temp stable;

create or replace function pas.request_country(rid uuid)
returns text as $$
  select country from pas.requests where id = rid;
$$ language sql security definer set search_path = pas, pg_temp stable;

-- true for HQ rows (and rows without a request): the restrictive policies leave HQ untouched
create or replace function pas.request_open(rid uuid)
returns boolean as $$
  select coalesce((
    select r.country = 'IT' or pas.can_see_country(r.country) from pas.requests r where r.id = rid), true);
$$ language sql security definer set search_path = pas, pg_temp stable;

-- a request of a country office that the user can see (used by the permissive policies)
create or replace function pas.country_request(rid uuid)
returns boolean as $$
  select coalesce(pas.request_country(rid) <> 'IT' and pas.can_see_country(pas.request_country(rid)), false);
$$ language sql security definer set search_path = pas, pg_temp stable;

-- people who can be chosen as approvers / listed for a country (profiles and roles are not readable directly)
create or replace function pas.country_role_holders(c text, r text)
returns table (id uuid, full_name text, email text) as $$
  select p.id, p.full_name, p.email
  from pas.profiles p
  where pas.can_see_country(c)
    and (
      exists (select 1 from pas.country_roles x where x.user_id = p.id and x.country = c and x.role::text = r)
      or (r = 'RAC' and exists (select 1 from pas.user_roles y where y.user_id = p.id and y.role::text = 'RAC'))
    )
  order by p.full_name;
$$ language sql security definer set search_path = pas, pg_temp stable;

create or replace function pas.shares_country(uid uuid)
returns boolean as $$
  select exists (
           select 1 from pas.country_roles me join pas.country_roles other on other.country = me.country
            where me.user_id = auth.uid() and other.user_id = uid)
      or (pas.is_country_user() and exists (
           select 1 from pas.user_roles where user_id = uid and role::text in ('RAC', 'ADMIN')));
$$ language sql security definer set search_path = pas, pg_temp stable;

-- ============================================================ new tables: RLS and grants
alter table pas.countries enable row level security;
alter table pas.country_roles enable row level security;
alter table pas.pending_country_roles enable row level security;

revoke all on pas.countries, pas.country_roles, pas.pending_country_roles from anon;
grant select, insert, update, delete on pas.countries, pas.country_roles, pas.pending_country_roles
  to authenticated, service_role;

drop policy if exists "pas users read countries" on pas.countries;
create policy "pas users read countries" on pas.countries for select
  using (pas.is_member(auth.uid()) or pas.is_country_user());
drop policy if exists "ADMIN manages countries" on pas.countries;
create policy "ADMIN manages countries" on pas.countries for all
  using (pas.is_admin(auth.uid())) with check (pas.is_admin(auth.uid()));

drop policy if exists "read country roles" on pas.country_roles;
create policy "read country roles" on pas.country_roles for select
  using (user_id = auth.uid() or pas.can_see_country(country));
drop policy if exists "ADMIN manages country roles" on pas.country_roles;
create policy "ADMIN manages country roles" on pas.country_roles for all
  using (pas.is_admin(auth.uid())) with check (pas.is_admin(auth.uid()));

drop policy if exists "ADMIN manages pending country roles" on pas.pending_country_roles;
create policy "ADMIN manages pending country roles" on pas.pending_country_roles for all
  using (pas.is_admin(auth.uid())) with check (pas.is_admin(auth.uid()));

drop policy if exists "country users read colleagues" on pas.profiles;
create policy "country users read colleagues" on pas.profiles for select
  using (pas.shares_country(id));
drop policy if exists "country users update own profile" on pas.profiles;
create policy "country users update own profile" on pas.profiles for update
  using (id = auth.uid() and pas.is_country_user());

-- ============================================================ requests
drop policy if exists "country limit read" on pas.requests;
create policy "country limit read" on pas.requests as restrictive for select
  using (country = 'IT' or pas.can_see_country(country));
drop policy if exists "country limit insert" on pas.requests;
create policy "country limit insert" on pas.requests as restrictive for insert
  with check (country = 'IT' or pas.has_role_in(country, 'BH'));
drop policy if exists "country limit update" on pas.requests;
create policy "country limit update" on pas.requests as restrictive for update
  using (country = 'IT' or pas.is_staff_in(country) or (initiated_by = auth.uid() and pas.can_see_country(country)));
drop policy if exists "country limit delete" on pas.requests;
create policy "country limit delete" on pas.requests as restrictive for delete
  using (country = 'IT' or pas.has_role_in(country, 'ADMIN'));

drop policy if exists "country reads requests" on pas.requests;
create policy "country reads requests" on pas.requests for select
  using (country <> 'IT' and pas.can_see_country(country));
drop policy if exists "country BH creates requests" on pas.requests;
create policy "country BH creates requests" on pas.requests for insert
  with check (country <> 'IT' and initiated_by = auth.uid() and pas.has_role_in(country, 'BH'));
drop policy if exists "country staff update requests" on pas.requests;
create policy "country staff update requests" on pas.requests for update
  using (country <> 'IT' and pas.is_staff_in(country));

-- ============================================================ child tables: nobody outside the country
do $$
declare
  t text;
begin
  foreach t in array array[
    'offers', 'signatures', 'request_documents', 'audit_log', 'request_approvers',
    'request_files', 'payment_authorizations', 'invoices'
  ] loop
    execute format('drop policy if exists "country limit" on pas.%I', t);
    execute format(
      'create policy "country limit" on pas.%I as restrictive for all using (pas.request_open(request_id)) with check (pas.request_open(request_id))', t);
    execute format('drop policy if exists "country reads" on pas.%I', t);
    execute format('create policy "country reads" on pas.%I for select using (pas.country_request(request_id))', t);
  end loop;
end $$;

-- offers and documents: written by the staff of the country (the requester already has own policies)
drop policy if exists "country staff manage offers" on pas.offers;
create policy "country staff manage offers" on pas.offers for all
  using (pas.country_request(request_id) and pas.is_staff_in(pas.request_country(request_id)))
  with check (pas.country_request(request_id) and pas.is_staff_in(pas.request_country(request_id)));
drop policy if exists "country staff manage documents" on pas.request_documents;
create policy "country staff manage documents" on pas.request_documents for all
  using (pas.country_request(request_id) and pas.is_staff_in(pas.request_country(request_id)))
  with check (pas.country_request(request_id) and pas.is_staff_in(pas.request_country(request_id)));

-- an HQ role must not allow writing on a country request: only its staff or whoever compiled it
create or replace function pas.can_work_on(rid uuid)
returns boolean as $$
  select coalesce((
    select r.country = 'IT' or pas.is_staff_in(r.country)
           or (r.initiated_by = auth.uid() and pas.can_see_country(r.country))
      from pas.requests r where r.id = rid), true);
$$ language sql security definer set search_path = pas, pg_temp stable;

do $$
declare
  t text;
begin
  foreach t in array array['offers', 'request_documents'] loop
    execute format('drop policy if exists "country limit add" on pas.%I', t);
    execute format('create policy "country limit add" on pas.%I as restrictive for insert with check (pas.can_work_on(request_id))', t);
    execute format('drop policy if exists "country limit change" on pas.%I', t);
    execute format('create policy "country limit change" on pas.%I as restrictive for update using (pas.can_work_on(request_id))', t);
    execute format('drop policy if exists "country limit remove" on pas.%I', t);
    execute format('create policy "country limit remove" on pas.%I as restrictive for delete using (pas.can_work_on(request_id))', t);
  end loop;
end $$;

-- signatures: always with a role held in the country of the request
drop policy if exists "country role holder signs" on pas.signatures;
create policy "country role holder signs" on pas.signatures for insert
  with check (pas.country_request(request_id)
              and pas.has_role_in(pas.request_country(request_id), signer_role::text));
drop policy if exists "country role holder updates own signature" on pas.signatures;
create policy "country role holder updates own signature" on pas.signatures for update
  using (pas.country_request(request_id)
         and pas.has_role_in(pas.request_country(request_id), signer_role::text));
drop policy if exists "country limit sign insert" on pas.signatures;
create policy "country limit sign insert" on pas.signatures as restrictive for insert
  with check (pas.request_country(request_id) = 'IT'
              or pas.has_role_in(pas.request_country(request_id), signer_role::text));
drop policy if exists "country limit sign update" on pas.signatures;
create policy "country limit sign update" on pas.signatures as restrictive for update
  using (pas.request_country(request_id) = 'IT'
         or pas.has_role_in(pas.request_country(request_id), signer_role::text));

drop policy if exists "country writes own audit" on pas.audit_log;
create policy "country writes own audit" on pas.audit_log for insert
  with check (pas.country_request(request_id) and user_id = auth.uid());

drop policy if exists "country adds request files" on pas.request_files;
create policy "country adds request files" on pas.request_files for insert
  with check (pas.country_request(request_id) and uploaded_by = auth.uid());

-- invoices of the country: registered by the CAR of the country
drop policy if exists "country CAR manages invoices" on pas.invoices;
create policy "country CAR manages invoices" on pas.invoices for all
  using (pas.country_request(request_id) and pas.has_role_in(pas.request_country(request_id), 'CAR'))
  with check (pas.country_request(request_id) and pas.has_role_in(pas.request_country(request_id), 'CAR'));

-- tables that reach the request through the payment authorization or the invoice
create or replace function pas.pa_request(pa_id uuid)
returns uuid as $$
  select request_id from pas.payment_authorizations where id = pa_id;
$$ language sql security definer set search_path = pas, pg_temp stable;

create or replace function pas.invoice_request(inv_id uuid)
returns uuid as $$
  select request_id from pas.invoices where id = inv_id;
$$ language sql security definer set search_path = pas, pg_temp stable;

drop policy if exists "country limit" on pas.payment_authorization_signatures;
create policy "country limit" on pas.payment_authorization_signatures as restrictive for all
  using (pas.request_open(pas.pa_request(payment_authorization_id)));
drop policy if exists "country reads" on pas.payment_authorization_signatures;
create policy "country reads" on pas.payment_authorization_signatures for select
  using (pas.country_request(pas.pa_request(payment_authorization_id)));

drop policy if exists "country limit" on pas.payment_authorization_invoices;
create policy "country limit" on pas.payment_authorization_invoices as restrictive for all
  using (pas.request_open(pas.pa_request(payment_authorization_id)));
drop policy if exists "country reads" on pas.payment_authorization_invoices;
create policy "country reads" on pas.payment_authorization_invoices for select
  using (pas.country_request(pas.pa_request(payment_authorization_id)));

drop policy if exists "country limit" on pas.invoice_payments;
create policy "country limit" on pas.invoice_payments as restrictive for all
  using (pas.request_open(pas.invoice_request(invoice_id)))
  with check (pas.request_open(pas.invoice_request(invoice_id)));
drop policy if exists "country CAR manages invoice payments" on pas.invoice_payments;
create policy "country CAR manages invoice payments" on pas.invoice_payments for all
  using (pas.country_request(pas.invoice_request(invoice_id))
         and pas.has_role_in(pas.request_country(pas.invoice_request(invoice_id)), 'CAR'))
  with check (pas.country_request(pas.invoice_request(invoice_id))
              and pas.has_role_in(pas.request_country(pas.invoice_request(invoice_id)), 'CAR'));
drop policy if exists "country approver adds invoice payment" on pas.invoice_payments;
create policy "country approver adds invoice payment" on pas.invoice_payments for insert
  with check (payment_authorization_id is not null
              and pas.country_request(pas.invoice_request(invoice_id)));

-- files in Storage: upload by the people of the country (reading already follows pas.request_files)
drop policy if exists "pas_files_upload_country" on storage.objects;
create policy "pas_files_upload_country" on storage.objects for insert to authenticated
  with check (
    bucket_id = 'pas-request-files'
    and exists (select 1 from pas.requests r
                 where r.id::text = split_part(name, '/', 1)
                   and r.country <> 'IT' and pas.can_see_country(r.country))
  );

-- ============================================================ the country of a request never changes
create or replace function pas.guard_request_country()
returns trigger as $$
begin
  if auth.uid() is not null and new.country is distinct from old.country then
    raise exception 'The country of a request cannot be changed.';
  end if;
  return new;
end;
$$ language plpgsql set search_path = pas, pg_temp;

drop trigger if exists trg_guard_request_country on pas.requests;
create trigger trg_guard_request_country
  before update on pas.requests
  for each row execute function pas.guard_request_country();

-- ============================================================ numbering, pending roles, project lists
create or replace function pas.next_ir_number(office text)
returns text as $$
#variable_conflict use_column
declare
  o text := upper(trim(office));
  n int;
begin
  if o is null or o = '' then
    raise exception 'Office code required';
  end if;
  -- Shared project: only PAS people draw numbers, each for the offices they work for.
  if auth.uid() is not null then
    if exists (select 1 from pas.countries c where c.code = o) then
      if not pas.can_see_country(o) then
        raise exception 'You have no role in this country.';
      end if;
    elsif not pas.is_member(auth.uid()) then
      raise exception 'Not a PAS member';
    end if;
  end if;

  insert into pas.ir_counters (office, next_number) values (o, 1)
    on conflict on constraint ir_counters_pkey do nothing;
  select c.next_number into n from pas.ir_counters c where c.office = o for update;
  update pas.ir_counters c set next_number = n + 1 where c.office = o;
  return n || '/' || o;
end;
$$ language plpgsql security definer set search_path = pas, pg_temp;

create or replace function pas.ensure_profile()
returns void as $$
begin
  insert into pas.profiles (id, full_name, email)
  select u.id,
         coalesce(u.raw_user_meta_data->>'full_name', split_part(u.email, '@', 1)),
         u.email
  from auth.users u
  where u.id = auth.uid()
  on conflict (id) do nothing;

  -- apply roles waiting for this email, then clear them
  insert into pas.user_roles (user_id, role)
  select auth.uid(), p.role
  from pas.pending_roles p
  join auth.users u on lower(u.email) = lower(p.email)
  where u.id = auth.uid()
  on conflict do nothing;

  delete from pas.pending_roles p
  using auth.users u
  where u.id = auth.uid() and lower(u.email) = lower(p.email);

  insert into pas.country_roles (user_id, country, role)
  select auth.uid(), p.country, p.role
  from pas.pending_country_roles p
  join auth.users u on lower(u.email) = lower(p.email)
  where u.id = auth.uid()
  on conflict do nothing;

  delete from pas.pending_country_roles p
  using auth.users u
  where u.id = auth.uid() and lower(u.email) = lower(p.email);
end;
$$ language plpgsql security definer set search_path = pas, pg_temp;

create or replace function pas.project_list()
returns table (codice text, titolo text)
language sql stable security definer set search_path = pas, public, pg_temp as $$
  select upper(btrim(p.codice)), max(nullif(btrim(p.titolo), ''))
  from public.adm_progetti p
  where p.conta_progetto
    and nullif(btrim(p.codice), '') is not null
    and (pas.has_contracts_access(auth.uid()) or pas.is_member(auth.uid()) or pas.is_country_user())
  group by upper(btrim(p.codice))
  order by 1
$$;

create or replace function pas.project_cups()
returns table (codice text, cup text)
language sql stable security definer set search_path = pas, public, pg_temp as $$
  select upper(btrim(p.codice)), max(btrim(p.cup))
  from public.adm_progetti p
  where (pas.has_contracts_access(auth.uid()) or pas.is_member(auth.uid()) or pas.is_country_user())
    and p.cup is not null
    and btrim(p.cup) <> ''
  group by upper(btrim(p.codice))
$$;

-- ============================================================ functions that check the roles
create or replace function pas.authorize_payment(pa_id uuid, as_role pas.app_role)
returns jsonb as $$
declare
  pa pas.payment_authorizations%rowtype;
  req pas.requests%rowtype;
  v_slots jsonb;
  slot_roles text[];
  n int;
  in_slot boolean := false;
  all_ok boolean := true;
  v_pending jsonb := '[]'::jsonb;
  target numeric;
  total numeric;
  free_count int;
  free_invoice uuid;
  done boolean := false;
begin
  select * into pa from pas.payment_authorizations where id = pa_id for update;
  if not found then
    raise exception 'Payment authorization not found.';
  end if;
  if pa.status <> 'pending' then
    raise exception 'This payment authorization has already been authorized.';
  end if;
  if as_role not in ('CAR', 'RAC', 'PM') then
    raise exception 'Only the PM, CAR or RAC can authorize a payment.';
  end if;
  select * into req from pas.requests where id = pa.request_id;
  if not pas.has_role_in(req.country, as_role::text) then
    raise exception 'You do not hold the role %.', as_role;
  end if;
  if req.stage <> 'payment' then
    raise exception 'The request is not in the payment stage.';
  end if;
  if auth.uid() = pa.prepared_by or auth.uid() = req.initiated_by then
    raise exception 'Segregation of duties: whoever prepared the request or the payment cannot authorize it.';
  end if;
  if exists (
    select 1 from pas.payment_authorization_signatures s
     where s.payment_authorization_id = pa_id and s.signed_by = auth.uid()) then
    raise exception 'Dual authorization: you have already signed; the other signature must come from a different person.';
  end if;

  v_slots := pas.payment_slots(req);

  -- the role must fill a slot that is still open
  for n in 0 .. jsonb_array_length(v_slots) - 1 loop
    slot_roles := array(select jsonb_array_elements_text(v_slots -> n));
    if as_role::text = any(slot_roles) then
      in_slot := true;
      if exists (
        select 1 from pas.payment_authorization_signatures s
         where s.payment_authorization_id = pa_id and s.signer_role::text = any(slot_roles)) then
        raise exception 'This approval has already been given.';
      end if;
    end if;
  end loop;
  if not in_slot then
    raise exception 'The role % is not required to authorize this payment.', as_role;
  end if;

  insert into pas.payment_authorization_signatures (payment_authorization_id, signer_role, signed_by)
  values (pa_id, as_role, auth.uid());

  insert into pas.audit_log (request_id, user_id, role, action)
  values (req.id, auth.uid(), as_role, 'payment_signed');

  -- which slots are still open?
  for n in 0 .. jsonb_array_length(v_slots) - 1 loop
    slot_roles := array(select jsonb_array_elements_text(v_slots -> n));
    if not exists (
      select 1 from pas.payment_authorization_signatures s
       where s.payment_authorization_id = pa_id and s.signer_role::text = any(slot_roles)) then
      all_ok := false;
      v_pending := v_pending || jsonb_build_array(to_jsonb(slot_roles));
    end if;
  end loop;

  if not all_ok then
    return jsonb_build_object('authorized', false, 'completed', false, 'pending', v_pending);
  end if;

  -- no invoice chosen on the form: the request's only uncovered invoice is the one
  if pa.invoice_id is null then
    select count(*), min(inv.id::text)::uuid into free_count, free_invoice
      from pas.invoices inv
     where inv.request_id = req.id
       and not exists (
         select 1 from pas.payment_authorizations o
          where o.invoice_id = inv.id and o.id <> pa_id);
    if free_count = 1 then
      pa.invoice_id := free_invoice;
    end if;
  end if;

  update pas.payment_authorizations
     set status = 'authorized', authorized_by = auth.uid(), authorized_role = as_role,
         authorized_at = now(), invoice_id = pa.invoice_id
   where id = pa_id;

  if pa.invoice_id is not null then
    update pas.invoices set pa_signed = true where id = pa.invoice_id;
  end if;

  insert into pas.audit_log (request_id, user_id, role, action)
  values (req.id, auth.uid(), as_role, 'payment_authorized');

  -- close the request when the authorized total reaches the value of the winning offer
  select price + coalesce(req.increment_amount, 0) into target from pas.offers where id = req.winner_offer_id;
  select coalesce(sum(
           case
             when currency = req.currency then amount
             when req.currency = 'EUR' then coalesce(euro_equivalent, 0)
             else 0
           end), 0)
    into total
    from pas.payment_authorizations
   where request_id = req.id and status = 'authorized';

  -- a direct purchase or a payment-only request has no offers: it is a single payment, the request closes with it
  if (req.proc_code::text = 'DIR' and req.winner_offer_id is null) or req.payment_only then
    update pas.requests set stage = 'completed' where id = req.id;
    done := true;
  elsif target is not null and total >= target - 0.005 then
    update pas.requests set stage = 'completed' where id = req.id;
    done := true;
  end if;

  return jsonb_build_object('authorized', true, 'completed', done, 'total', total, 'target', target);
end;
$$ language plpgsql security definer set search_path = pas, pg_temp;

create or replace function pas.guard_requester_update()
returns trigger as $$
begin
  -- no signed-in user (service role, register sync): not restricted here
  if auth.uid() is null then
    return new;
  end if;
  if pas.is_staff_in(old.country) then
    return new;
  end if;

  if (new.code, new.ir_number, new.country, new.project_code, new.budget_line, new.description,
      new.estimated_price, new.currency, new.proc_code, new.derogation, new.derogation_reason,
      new.coordination_cost, new.cup_code, new.institutional_activity, new.occasional_collaborator,
      new.initiated_by, new.is_legacy, new.pm_required,
      new.estimated_price_eur)
     is distinct from
     (old.code, old.ir_number, old.country, old.project_code, old.budget_line, old.description,
      old.estimated_price, old.currency, old.proc_code, old.derogation, old.derogation_reason,
      old.coordination_cost, old.cup_code, old.institutional_activity, old.occasional_collaborator,
      old.initiated_by, old.is_legacy, old.pm_required,
      old.estimated_price_eur) then
    raise exception 'The requester can only move the request through its stages, not change its data.';
  end if;
  return new;
end;
$$ language plpgsql set search_path = pas, pg_temp;


-- ================= check
do $snap$
declare
  p record;
  t text;
  n bigint;
begin
  for p in select id from pas.profiles loop
    foreach t in array array['requests', 'offers', 'signatures', 'request_documents', 'request_files',
                             'payment_authorizations', 'invoices'] loop
      perform set_config('request.jwt.claims', json_build_object('sub', p.id, 'role', 'authenticated')::text, true);
      perform set_config('request.jwt.claim.sub', p.id::text, true);
      set local role authenticated;
      execute format('select count(*) from pas.%I', t) into n;
      reset role;
      insert into pg_temp.seen values ('after', p.id, t, n);
    end loop;
  end loop;
  perform set_config('request.jwt.claims', '', true);
  perform set_config('request.jwt.claim.sub', '', true);
end
$snap$;

do $check$
declare
  diff int;
  people int;
begin
  select count(*) into diff
    from pg_temp.seen b join pg_temp.seen a using (user_id, tbl)
   where b.phase = 'before' and a.phase = 'after' and a.n <> b.n;
  select count(distinct user_id) into people from pg_temp.seen;
  if diff > 0 then
    raise exception 'DRY RUN FAILED: % differences in what people see. Nothing was saved.', diff;
  end if;
  raise exception 'DRY RUN OK: % people see the same rows as before. Nothing was saved.', people;
end
$check$;
