-- Run as the project database administrator. Only administrators manage approvals.
begin;
create schema if not exists anavaya_private;
revoke all on schema anavaya_private from public, anon, authenticated;
create table if not exists anavaya_private.approved_email (
    email text primary key check (email = lower(trim(email)) and email <> '')
);
alter table anavaya_private.approved_email enable row level security;

-- Preapprove the workspace owner and designated staff. Supabase still verifies mailbox ownership.
insert into anavaya_private.approved_email (email) values
    ('yeshwanth9750@gmail.com'),
    ('ssr16032006@gmail.com'),
    ('rohitphadnis679@gmail.com'),
    ('saugatk000@gmail.com')
on conflict (email) do nothing;

create or replace function anavaya_private.allowed(address text) returns boolean
language sql stable set search_path = '' as $$
    select lower(address) ~ '^[^@[:space:]]+@drait[.]edu[.]in$'
        or exists (select 1 from anavaya_private.approved_email where email = lower(address))
$$;

create or replace function public.anavaya_before_signup(event jsonb) returns jsonb
language plpgsql stable security definer set search_path = '' as $$
begin
    if anavaya_private.allowed(event->'user'->>'email') then
        return '{}'::jsonb;
    end if;
    return '{"error":{"http_code":403,"message":"Request workspace access before registering with this email."}}'::jsonb;
end;
$$;
revoke all on function public.anavaya_before_signup(jsonb) from public, anon, authenticated;
grant usage on schema public to supabase_auth_admin;
grant execute on function public.anavaya_before_signup(jsonb) to supabase_auth_admin;

-- PostgREST verifies the JWT before entering this function. Resolve eligibility
-- against the current Auth record so email changes and withdrawn approvals apply.
create or replace function public.anavaya_workspace_expiry() returns bigint
language sql stable security definer set search_path = '' as $$
    select (auth.jwt()->>'exp')::bigint
    from auth.users u join auth.sessions s on s.user_id = u.id
    where u.id = auth.uid() and s.id::text = auth.jwt()->>'session_id'
      and auth.jwt()->>'role' = 'authenticated' and auth.jwt()->>'aud' = 'authenticated'
      and u.email_confirmed_at is not null and u.deleted_at is null
      and not coalesce(u.is_anonymous, false)
      and (u.banned_until is null or u.banned_until <= now())
      and anavaya_private.allowed(u.email)
$$;
revoke all on function public.anavaya_workspace_expiry() from public, anon;
grant execute on function public.anavaya_workspace_expiry() to authenticated;
notify pgrst, 'reload schema';
commit;
