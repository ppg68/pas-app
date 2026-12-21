-- Signing order enforced by the database: when CAR and RAC both sign the IR as separate signatures (derogation,
-- not a coordination cost, not a direct purchase), the RAC can approve only after the CAR has signed.
-- Signatures already recorded are not touched.

create or replace function pas.trg_rac_signs_after_car_ir()
returns trigger as $$
begin
  if new.phase::text = 'ir_auth' and new.signer_role::text = 'RAC'
     and exists (
       select 1 from pas.requests r
        where r.id = new.request_id
          and r.derogation and not r.coordination_cost and r.proc_code::text <> 'DIR')
     and not exists (
       select 1 from pas.signatures s
        where s.request_id = new.request_id and s.phase::text = 'ir_auth' and s.signer_role::text = 'CAR') then
    raise exception 'The CAR signs first: you can approve after the CAR has signed.';
  end if;
  return new;
end;
$$ language plpgsql security definer set search_path = pas, pg_temp;

drop trigger if exists rac_signs_after_car on pas.signatures;
create trigger rac_signs_after_car
  before insert or update of signer_role, phase, request_id on pas.signatures
  for each row execute function pas.trg_rac_signs_after_car_ir();
