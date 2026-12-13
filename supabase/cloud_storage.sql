-- Apply after workspace_access.sql. No browser/anon/authenticated access.
create table if not exists anavaya_private.workspace_snapshot (
  id boolean primary key default true check (id),
  version bigint not null default 0,
  files jsonb not null default '{}'::jsonb,
  updated_at timestamptz not null default now()
);
alter table anavaya_private.workspace_snapshot enable row level security;
revoke all on anavaya_private.workspace_snapshot from public, anon, authenticated;
insert into anavaya_private.workspace_snapshot(id) values(true) on conflict do nothing;

insert into storage.buckets(id, name, public)
values ('anavaya-workspace', 'anavaya-workspace', false)
on conflict (id) do update set public = false;

create or replace function public.anavaya_snapshot_read()
returns jsonb language sql security definer set search_path = '' as $$
 select jsonb_build_object('version', version, 'files', files)
 from anavaya_private.workspace_snapshot where id = true;
$$;
create or replace function public.anavaya_snapshot_commit(expected_version bigint, new_files jsonb)
returns bigint language plpgsql security definer set search_path = '' as $$
declare next_version bigint;
begin
 if jsonb_typeof(new_files) <> 'object' then raise exception 'Expected file manifest'; end if;
 update anavaya_private.workspace_snapshot
 set files = new_files, version = version + 1, updated_at = now()
 where id = true and version = expected_version
 returning version into next_version;
 return next_version;
end;
$$;
revoke all on function public.anavaya_snapshot_read() from public, anon, authenticated;
revoke all on function public.anavaya_snapshot_commit(bigint, jsonb) from public, anon, authenticated;
grant execute on function public.anavaya_snapshot_read() to service_role;
grant execute on function public.anavaya_snapshot_commit(bigint, jsonb) to service_role;
notify pgrst, 'reload schema';
