-- Private storage for internal documents, readable only by an active master admin.
--
-- The architecture page is served by client/app/masteradmin/architecture/route.ts,
-- which reads "architecture.html" from this bucket using the signed-in user's session.
-- Upload or replace the file from the Supabase dashboard (Storage > internal-docs).
-- Nobody can upload through the API: there is deliberately no insert/update policy.

-- 1. Private bucket (never public). Re-running keeps it private.
insert into storage.buckets (id, name, public)
values ('internal-docs', 'internal-docs', false)
on conflict (id) do update set public = false;

-- 2. "Is the signed-in user an active master admin?" as a function that bypasses
--    row-level security on public.users, so the answer does not depend on how
--    that table's own policies are written. Matches by auth uuid, or by the
--    verified email claim in the JWT (the app falls back to email in places).
create or replace function public.is_active_master_admin()
returns boolean
language sql
stable
security definer
set search_path = public
as $$
  select exists (
    select 1
    from public.users u
    where (
            u.auth_uuid = auth.uid()
         or lower(u.email) = lower(coalesce(auth.jwt() ->> 'email', ''))
          )
      and u.is_masteradmin is true
      and (u.masteradmin_expires_at is null or u.masteradmin_expires_at > now())
  );
$$;

revoke all on function public.is_active_master_admin() from public;
revoke all on function public.is_active_master_admin() from anon;
grant execute on function public.is_active_master_admin() to authenticated;

-- 3. Read-only access to this bucket for active master admins, nobody else.
drop policy if exists "internal_docs_master_admin_read" on storage.objects;
create policy "internal_docs_master_admin_read"
  on storage.objects
  for select
  to authenticated
  using (
    bucket_id = 'internal-docs'
    and public.is_active_master_admin()
  );
