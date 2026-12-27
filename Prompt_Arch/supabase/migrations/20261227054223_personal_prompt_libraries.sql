-- The library is a single versioned snapshot. Public publishing is a separate write.
begin;
create table if not exists public.personal_libraries (
  user_id uuid primary key references auth.users(id) on delete cascade,
  revision uuid not null default gen_random_uuid(),
  library jsonb not null check (
    jsonb_typeof(library) = 'object'
    and library ?& array['prompts','categories']
    and jsonb_typeof(library->'prompts') = 'array'
    and jsonb_typeof(library->'categories') = 'array'
    and octet_length(library::text) <= 8388608
  )
);
alter table public.personal_libraries enable row level security;
revoke all on public.personal_libraries from public, anon, authenticated;
grant select, insert, update (library, revision) on public.personal_libraries to authenticated;

drop policy if exists personal_library_owner on public.personal_libraries;
create policy personal_library_owner on public.personal_libraries to authenticated
  using (user_id = (select auth.uid()))
  with check (user_id = (select auth.uid()));

-- Private attachments have no public or moderator policy, even after a prompt is shared.
insert into storage.buckets(id, name, public, file_size_limit, allowed_mime_types)
values ('personal-previews','personal-previews',false,20971520,
  array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','video/quicktime'])
on conflict(id) do update set public=false, file_size_limit=excluded.file_size_limit,
  allowed_mime_types=excluded.allowed_mime_types;

drop policy if exists personal_preview_owner on storage.objects;
create policy personal_preview_owner on storage.objects to authenticated
  using (bucket_id='personal-previews' and (storage.foldername(name))[1]=(select auth.uid())::text)
  with check (bucket_id='personal-previews' and (storage.foldername(name))[1]=(select auth.uid())::text);
commit;
