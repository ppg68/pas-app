-- Signing order enforced by the database: when the PM signature is required, CAR / RAC can sign only after it
-- (IR approval and payment authorizations). Until now only the application checked it.
-- Signatures already recorded are not touched.

create or replace function pas.trg_pm_signs_first_ir()
returns trigger as $$
begin
  if new.phase::text = 'ir_auth' and new.signer_role::text <> 'PM'
     and exists (select 1 from pas.requests r where r.id = new.request_id and r.pm_required)
     and not exists (
       select 1 from pas.signatures s
        where s.request_id = new.request_id and s.phase::text = 'ir_auth' and s.signer_role::text = 'PM') then
    raise exception 'The PM signs first: you can approve after the PM has signed.';
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = pas, pg_temp;

drop trigger if exists pm_signs_first on pas.signatures;
create trigger pm_signs_first
  before insert or update of signer_role, phase, request_id on pas.signatures
  for each row execute function pas.trg_pm_signs_first_ir();

create or replace function pas.trg_pm_signs_first_payment()
returns trigger as $$
begin
  if new.signer_role::text <> 'PM'
     and exists (
       select 1 from pas.payment_authorizations a
         join pas.requests r on r.id = a.request_id
        where a.id = new.payment_authorization_id and r.pm_required)
     and not exists (
       select 1 from pas.payment_authorization_signatures s
        where s.payment_authorization_id = new.payment_authorization_id and s.signer_role::text = 'PM') then
    raise exception 'The PM signs first: you can authorize this payment after the PM has signed.';
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = pas, pg_temp;

drop trigger if exists pm_signs_first on pas.payment_authorization_signatures;
create trigger pm_signs_first
  before insert or update of signer_role, payment_authorization_id on pas.payment_authorization_signatures
  for each row execute function pas.trg_pm_signs_first_payment();
