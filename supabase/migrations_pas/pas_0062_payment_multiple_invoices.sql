-- A payment authorization can refer to more than one invoice.
-- payment_authorizations.invoice_id stays the first invoice; the further ones are listed here.
create table if not exists pas.payment_authorization_invoices (
  payment_authorization_id uuid not null references pas.payment_authorizations(id) on delete cascade,
  invoice_id uuid not null references pas.invoices(id) on delete cascade,
  added_at timestamptz not null default clock_timestamp(),
  primary key (payment_authorization_id, invoice_id)
);
create index if not exists idx_pa_invoices_invoice on pas.payment_authorization_invoices(invoice_id);

alter table pas.payment_authorization_invoices enable row level security;
drop policy if exists pa_invoices_select on pas.payment_authorization_invoices;
create policy pa_invoices_select on pas.payment_authorization_invoices
  for select to authenticated using (pas.is_member(auth.uid()));
-- written only through pas.add_pa_invoice
grant select on pas.payment_authorization_invoices to authenticated;
grant all on pas.payment_authorization_invoices to service_role;

-- one payment row per (authorization, invoice) instead of one per authorization
alter table pas.invoice_payments drop constraint if exists invoice_payments_payment_authorization_id_key;
create unique index if not exists invoice_payments_pa_invoice_key
  on pas.invoice_payments(payment_authorization_id, invoice_id);

-- Ticks "PA signed" on every invoice of the authorization and shares its amount among them.
create or replace function pas.sync_pa_invoices(p_pa uuid)
returns void as $$
declare
  pa pas.payment_authorizations%rowtype;
  r record;
  left_amount numeric;
  share numeric;
  paid_on date;
begin
  select * into pa from pas.payment_authorizations where id = p_pa;
  if not found or pa.invoice_id is null or pa.status not in ('authorized', 'recorded') then
    return;
  end if;

  update pas.invoices set pa_signed = true
   where id = pa.invoice_id
      or id in (select invoice_id from pas.payment_authorization_invoices where payment_authorization_id = p_pa);

  -- payment rows exist only for approved authorizations
  if pa.status <> 'authorized' then
    return;
  end if;

  select min(payment_date) into paid_on from pas.invoice_payments where payment_authorization_id = p_pa;
  left_amount := pa.amount;

  for r in
    select x.id, x.amount, row_number() over (order by x.ord, x.added_at) as rn, count(*) over () as cnt
      from (
        select i.id, i.amount, 0 as ord, null::timestamptz as added_at
          from pas.invoices i where i.id = pa.invoice_id
        union all
        select i.id, i.amount, 1, l.added_at
          from pas.payment_authorization_invoices l join pas.invoices i on i.id = l.invoice_id
         where l.payment_authorization_id = p_pa and l.invoice_id <> pa.invoice_id
      ) x
     order by rn
  loop
    -- the last invoice takes what is left of the authorized amount
    share := case when r.rn = r.cnt then left_amount else least(coalesce(r.amount, 0), left_amount) end;
    if share > 0 then
      insert into pas.invoice_payments (invoice_id, payment_authorization_id, payment_date, amount, note)
      values (r.id, p_pa, paid_on, share, 'Payment authorization approved')
      on conflict (payment_authorization_id, invoice_id) do update set amount = excluded.amount;
      left_amount := left_amount - share;
    end if;
  end loop;
end;
$$ language plpgsql security definer set search_path = pas, pg_temp;
revoke execute on function pas.sync_pa_invoices(uuid) from public, anon, authenticated;

create or replace function pas.trg_pa_sync_invoices()
returns trigger as $$
begin
  perform pas.sync_pa_invoices(new.id);
  return null;
end;
$$ language plpgsql security definer set search_path = pas, pg_temp;

drop trigger if exists pa_sync_invoices on pas.payment_authorizations;
create trigger pa_sync_invoices
  after insert or update of status, invoice_id on pas.payment_authorizations
  for each row execute function pas.trg_pa_sync_invoices();

-- never pick as first invoice one that is already a further invoice of another authorization
create or replace function pas.trg_pa_invoice_free()
returns trigger as $$
begin
  if new.invoice_id is not null and exists (
    select 1 from pas.payment_authorization_invoices l
     where l.invoice_id = new.invoice_id and l.payment_authorization_id <> new.id) then
    new.invoice_id := null;
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = pas, pg_temp;

drop trigger if exists pa_invoice_free on pas.payment_authorizations;
create trigger pa_invoice_free
  before insert or update of invoice_id on pas.payment_authorizations
  for each row execute function pas.trg_pa_invoice_free();

create or replace function pas.add_pa_invoice(pa_id uuid, inv_id uuid)
returns void as $$
declare
  pa pas.payment_authorizations%rowtype;
  req pas.requests%rowtype;
  inv pas.invoices%rowtype;
begin
  select * into pa from pas.payment_authorizations where id = pa_id for update;
  if not found then
    raise exception 'Payment authorization not found.';
  end if;

  select * into req from pas.requests where id = pa.request_id;
  if auth.uid() is null or not (
    auth.uid() = pa.prepared_by
    or auth.uid() = req.initiated_by
    or exists (select 1 from pas.user_roles where user_id = auth.uid() and role in ('CONTRACTS', 'ADMIN'))
  ) then
    raise exception 'Only the Budget Holder who prepared the payment, Contracts or the administration can link the invoice.';
  end if;

  select * into inv from pas.invoices where id = inv_id;
  if not found or inv.request_id is distinct from pa.request_id then
    raise exception 'The invoice does not belong to this request.';
  end if;
  if exists (select 1 from pas.payment_authorizations o where o.invoice_id = inv_id)
     or exists (select 1 from pas.payment_authorization_invoices l where l.invoice_id = inv_id) then
    raise exception 'This invoice is already linked to a payment authorization.';
  end if;

  if pa.invoice_id is null then
    update pas.payment_authorizations
       set invoice_id = inv_id,
           advance_invoice_linked_at = case when pa.is_advance then now() else advance_invoice_linked_at end
     where id = pa_id;
  else
    insert into pas.payment_authorization_invoices (payment_authorization_id, invoice_id) values (pa_id, inv_id);
    perform pas.sync_pa_invoices(pa_id);
  end if;

  insert into pas.audit_log (request_id, user_id, action)
  values (pa.request_id, auth.uid(), 'payment_invoice_added');
end;
$$ language plpgsql security definer set search_path = pas, pg_temp;
revoke execute on function pas.add_pa_invoice(uuid, uuid) from public, anon;
grant execute on function pas.add_pa_invoice(uuid, uuid) to authenticated, service_role;

notify pgrst, 'reload schema';
