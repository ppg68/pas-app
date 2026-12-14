-- The "document present" tick follows the uploaded files, whoever uploads them.
-- Until now the app wrote it with the user's rights: for Contracts, the RAC, or the requester after the
-- documents stage it was silently refused, so an uploaded invoice showed as "Missing".

create or replace function pas.trg_tick_document()
returns trigger as $$
begin
  if tg_op = 'INSERT' then
    if new.doc_key <> '00' then
      insert into pas.request_documents (request_id, doc_key, checked, checked_by, checked_at)
      values (new.request_id, new.doc_key, true,
              (select id from pas.profiles where id = new.uploaded_by), now())
      on conflict (request_id, doc_key) do update
        set checked = true, checked_by = excluded.checked_by, checked_at = excluded.checked_at;
    end if;
  elsif not exists (
      select 1 from pas.request_files f where f.request_id = old.request_id and f.doc_key = old.doc_key) then
    update pas.request_documents set checked = false
     where request_id = old.request_id and doc_key = old.doc_key;
  end if;
  return null;
end;
$$ language plpgsql security definer set search_path = pas, pg_temp;

drop trigger if exists tick_document on pas.request_files;
create trigger tick_document
  after insert or delete on pas.request_files
  for each row execute function pas.trg_tick_document();

-- files already uploaded without their tick
insert into pas.request_documents (request_id, doc_key, checked, checked_at)
select distinct request_id, doc_key, true, now() from pas.request_files where doc_key <> '00'
on conflict (request_id, doc_key) do update set checked = true where not pas.request_documents.checked;
