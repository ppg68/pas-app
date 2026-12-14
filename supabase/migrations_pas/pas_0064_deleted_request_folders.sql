-- Remembers deleted IRs, so that the archiver script can remove their folders from the server.
create table if not exists pas.deleted_request_folders (
  id uuid primary key default gen_random_uuid(),
  code text not null,
  folder_path text,
  deleted_at timestamptz not null default now(),
  done_at timestamptz,
  outcome text
);

-- only the archiver (service role) reads and updates it
alter table pas.deleted_request_folders enable row level security;
grant all on pas.deleted_request_folders to service_role;

create or replace function pas.trg_remember_deleted_request()
returns trigger as $$
begin
  -- requests imported from the old register never had folders
  if old.is_legacy is not true then
    insert into pas.deleted_request_folders (code, folder_path) values (old.code, old.folder_path);
  end if;
  return old;
end;
$$ language plpgsql security definer set search_path = pas, pg_temp;

drop trigger if exists remember_deleted_request on pas.requests;
create trigger remember_deleted_request
  after delete on pas.requests
  for each row execute function pas.trg_remember_deleted_request();

notify pgrst, 'reload schema';
