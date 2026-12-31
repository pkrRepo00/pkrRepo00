-- Prompt Arch hosted backend schema (Supabase PostgreSQL + Auth + Storage)
-- Public clients use only the publishable key. Never expose service_role/secret keys.
begin;
create schema if not exists private;

create table if not exists public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  display_name text,
  role text not null default 'user' check (role in ('user','admin')),
  created_at timestamptz not null default now()
);

create or replace function private.handle_new_prompt_arch_user()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (new.id, coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', split_part(new.email, '@', 1)))
  on conflict (id) do nothing;
  return new;
end;
$$;
revoke all on function private.handle_new_prompt_arch_user() from public, anon, authenticated;
drop trigger if exists on_auth_user_created_prompt_arch on auth.users;
create trigger on_auth_user_created_prompt_arch after insert on auth.users
for each row execute procedure private.handle_new_prompt_arch_user();

create or replace function private.is_prompt_arch_admin()
returns boolean language sql stable security definer set search_path = ''
as $$
  select exists (select 1 from public.profiles p where p.id = (select auth.uid()) and p.role = 'admin');
$$;
revoke all on function private.is_prompt_arch_admin() from public, anon;
grant execute on function private.is_prompt_arch_admin() to authenticated;

create table if not exists public.prompts (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  content text not null check (char_length(content) between 1 and 50000),
  category text not null default 'Other',
  prompt_type text not null default 'Other',
  tags text[] not null default '{}',
  media_url text,
  media_type text,
  status text not null default 'draft' check (status in ('draft','published','archived')),
  created_by uuid references auth.users(id) on delete set null,
  model_name text,
  aspect_ratio text,
  resolution text,
  duration_seconds numeric,
  fps integer,
  style text,
  negative_prompt text,
  seed text,
  camera_movement text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.prompt_suggestions (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  content text not null check (char_length(content) between 1 and 50000),
  category text not null default 'Other',
  prompt_type text not null default 'Other',
  tags text[] not null default '{}',
  media_url text,
  media_type text,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_by uuid not null references auth.users(id) on delete cascade,
  model_name text,
  aspect_ratio text,
  resolution text,
  duration_seconds numeric,
  fps integer,
  style text,
  negative_prompt text,
  seed text,
  camera_movement text,
  created_at timestamptz not null default now(),
  reviewed_by uuid references auth.users(id) on delete set null,
  reviewed_at timestamptz
);

create index if not exists prompts_public_created_idx on public.prompts (created_at desc) where status = 'published';
create index if not exists prompts_type_idx on public.prompts (prompt_type) where status = 'published';
create index if not exists prompts_visual_type_created_idx on public.prompts (prompt_type, created_at desc) where status = 'published';
create index if not exists prompt_suggestions_type_created_idx on public.prompt_suggestions (prompt_type, created_at desc) where status = 'pending';
create index if not exists prompts_created_by_idx on public.prompts (created_by);
create index if not exists suggestions_queue_idx on public.prompt_suggestions (created_at) where status = 'pending';
create index if not exists suggestions_created_by_idx on public.prompt_suggestions (created_by);
create index if not exists suggestions_reviewed_by_idx on public.prompt_suggestions (reviewed_by);

alter table public.profiles enable row level security;
alter table public.prompts enable row level security;
alter table public.prompt_suggestions enable row level security;
grant usage on schema public to anon, authenticated;
grant usage on schema private to authenticated;
revoke all on function private.is_prompt_arch_admin() from public, anon;
grant execute on function private.is_prompt_arch_admin() to authenticated;
revoke all on public.profiles from anon, authenticated;
grant select on public.profiles to authenticated;
revoke all on public.prompts from anon, authenticated;
grant select on public.prompts to anon, authenticated;
grant insert, update, delete on public.prompts to authenticated;
revoke all on public.prompt_suggestions from anon, authenticated;
grant select, insert, update on public.prompt_suggestions to authenticated;

drop policy if exists profiles_read_own on public.profiles;
create policy profiles_read_own on public.profiles for select to authenticated
using (id = (select auth.uid()) or private.is_prompt_arch_admin());
drop policy if exists admins_insert_prompts on public.prompts;
create policy admins_insert_prompts on public.prompts for insert to authenticated
with check (private.is_prompt_arch_admin());
drop policy if exists admins_update_prompts on public.prompts;
create policy admins_update_prompts on public.prompts for update to authenticated
using (private.is_prompt_arch_admin()) with check (private.is_prompt_arch_admin());
drop policy if exists admins_delete_prompts on public.prompts;
create policy admins_delete_prompts on public.prompts for delete to authenticated
using (private.is_prompt_arch_admin());
drop policy if exists users_submit_own_suggestions on public.prompt_suggestions;
create policy users_submit_own_suggestions on public.prompt_suggestions for insert to authenticated
with check (created_by = (select auth.uid()) and status = 'pending');
drop policy if exists users_read_own_or_admin_suggestions on public.prompt_suggestions;
create policy users_read_own_or_admin_suggestions on public.prompt_suggestions for select to authenticated
using (created_by = (select auth.uid()) or private.is_prompt_arch_admin());
drop policy if exists admins_review_suggestions on public.prompt_suggestions;
create policy admins_review_suggestions on public.prompt_suggestions for update to authenticated
using (private.is_prompt_arch_admin()) with check (private.is_prompt_arch_admin());

-- Community submissions are separate from permanent, administrator-curated prompts.
create table if not exists public.community_prompts (
  id uuid primary key default gen_random_uuid(),
  title text not null check (char_length(title) between 1 and 120),
  content text not null check (char_length(content) between 1 and 50000),
  category text not null default 'Other',
  prompt_type text not null default 'Other',
  tags text[] not null default '{}',
  media_url text,
  media_type text,
  status text not null default 'pending' check (status in ('pending','published','hidden')),
  created_by uuid not null references auth.users(id) on delete cascade,
  model_name text,
  aspect_ratio text,
  resolution text,
  duration_seconds numeric,
  fps integer,
  style text,
  negative_prompt text,
  seed text,
  camera_movement text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists community_prompts_published_idx
  on public.community_prompts (created_at desc) where status = 'published';
create index if not exists community_prompts_user_idx
  on public.community_prompts (created_by, created_at desc);

alter table public.community_prompts enable row level security;
revoke all on public.community_prompts from anon, authenticated;
grant select on public.community_prompts to anon, authenticated;
grant insert, update, delete on public.community_prompts to authenticated;

drop policy if exists community_prompts_update_owner_or_admin on public.community_prompts;
drop policy if exists community_prompts_update_admin_only on public.community_prompts;
create policy community_prompts_update_admin_only on public.community_prompts for update to authenticated
  using (private.is_prompt_arch_admin()) with check (private.is_prompt_arch_admin());
drop policy if exists community_prompts_delete_owner_or_admin on public.community_prompts;
create policy community_prompts_delete_owner_or_admin on public.community_prompts for delete to authenticated
  using (created_by = (select auth.uid()) or private.is_prompt_arch_admin());

create or replace function private.enforce_community_prompt_submission()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not private.is_prompt_arch_admin() then
    new.created_by := (select auth.uid());
    new.status := 'pending';
  end if;
  return new;
end;
$$;
revoke all on function private.enforce_community_prompt_submission() from public, anon, authenticated;
drop trigger if exists enforce_community_prompt_submission on public.community_prompts;
create trigger enforce_community_prompt_submission
before insert on public.community_prompts
for each row execute function private.enforce_community_prompt_submission();

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('prompt-media', 'prompt-media', true, 26214400,
  array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','video/quicktime'])
on conflict (id) do update set public = true, file_size_limit = 26214400, allowed_mime_types = excluded.allowed_mime_types;
drop policy if exists owners_delete_own_prompt_media on storage.objects;
create policy owners_delete_own_prompt_media on storage.objects for delete to authenticated
using (bucket_id = 'prompt-media' and ((storage.foldername(name))[1] = (select auth.uid())::text or private.is_prompt_arch_admin()));

grant usage on schema private to authenticated;
revoke all on function private.is_prompt_arch_admin() from public, anon;
grant execute on function private.is_prompt_arch_admin() to authenticated;

drop policy if exists public_read_published_prompts on public.prompts;
create policy public_read_published_prompts on public.prompts for select to anon, authenticated
  using (status = 'published');
drop policy if exists admins_read_prompts on public.prompts;
create policy admins_read_prompts on public.prompts for select to authenticated
  using ((select private.is_prompt_arch_admin()));

drop policy if exists community_prompts_read_published on public.community_prompts;
create policy community_prompts_read_published on public.community_prompts for select to anon, authenticated
  using (status = 'published');
drop policy if exists community_admin_read on public.community_prompts;
create policy community_admin_read on public.community_prompts for select to authenticated
  using ((select private.is_prompt_arch_admin()));

-- Server time orders the queue. Only moderators can publish reviewed legacy submissions.
revoke insert on public.community_prompts from authenticated;
grant insert (title, content, category, prompt_type, tags, media_url, media_type, status, created_by,
  model_name, aspect_ratio, resolution, duration_seconds, fps, style, negative_prompt, seed, camera_movement)
  on public.community_prompts to authenticated;
drop policy if exists community_prompts_submit on public.community_prompts;
create policy community_prompts_submit on public.community_prompts for insert to authenticated
  with check (
    created_by = (select auth.uid()) and status = 'pending'
    and btrim(title) <> '' and btrim(content) <> ''
    and char_length(category) <= 80 and char_length(prompt_type) <= 80
    and cardinality(tags) <= 20 and char_length(array_to_string(tags, ',')) <= 840
    and coalesce(char_length(negative_prompt), 0) <= 10000
    and char_length(concat(model_name, aspect_ratio, resolution, style, seed, camera_movement)) <= 960
    and (duration_seconds is null or duration_seconds between 0 and 3600)
    and (fps is null or fps between 0 and 1000)
    and (media_url is null or (
      media_url like 'private:' || (select auth.uid())::text || '/%'
      and char_length(media_url) <= 160 and media_type in
        ('image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','video/quicktime')
    ))
  );
drop policy if exists community_admin_publish on public.community_prompts;
create policy community_admin_publish on public.community_prompts for insert to authenticated
  with check ((select private.is_prompt_arch_admin()) and status = 'published');
create index if not exists community_queue_idx on public.community_prompts (created_at, id) where status = 'pending';

-- No new writes to the old intake table. Retain the ability to review existing rows.
revoke insert on public.prompt_suggestions from authenticated;
create or replace function public.review_prompt_suggestion(suggestion_id uuid, approve boolean)
returns void language plpgsql security invoker set search_path = ''
as $$
declare
  item public.prompt_suggestions%rowtype;
begin
  if not private.is_prompt_arch_admin() or approve is null then
    raise exception 'Admin review required';
  end if;

  update public.prompt_suggestions
  set status = case when approve then 'approved' else 'rejected' end,
      reviewed_at = now(), reviewed_by = (select auth.uid())
  where id = suggestion_id and status = 'pending'
  returning * into item;
  if not found then
    raise exception 'Suggestion missing or already reviewed';
  end if;
  if approve then
    insert into public.community_prompts
      (title, content, category, prompt_type, tags, media_url, media_type, status, created_by,
       model_name, aspect_ratio, resolution, duration_seconds, fps, style, negative_prompt, seed, camera_movement)
    values (item.title, item.content, item.category, item.prompt_type, item.tags, item.media_url, item.media_type,
            'published', item.created_by, item.model_name, item.aspect_ratio, item.resolution, item.duration_seconds,
            item.fps, item.style, item.negative_prompt, item.seed, item.camera_movement);
  end if;
end;
$$;
revoke all on function public.review_prompt_suggestion(uuid,boolean) from public, anon;
grant execute on function public.review_prompt_suggestion(uuid,boolean) to authenticated;

-- Existing public URLs still resolve. Stop public directory listings and route new uploads
-- into a private bucket. A published record grants read access to its own preview only.
drop policy if exists public_read_prompt_media on storage.objects;
drop policy if exists authenticated_upload_own_prompt_media on storage.objects;
drop policy if exists own_legacy_media on storage.objects;
create policy own_legacy_media on storage.objects for select to authenticated using (
  bucket_id = 'prompt-media' and ((storage.foldername(name))[1] = (select auth.uid())::text or (select private.is_prompt_arch_admin()))
);
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
values ('prompt-previews','prompt-previews',false,26214400,
  array['image/jpeg','image/png','image/webp','image/gif','video/mp4','video/webm','video/quicktime'])
on conflict(id) do update set public=false, file_size_limit=excluded.file_size_limit,
  allowed_mime_types=excluded.allowed_mime_types;

create index if not exists community_media_idx on public.community_prompts using hash (media_url)
  where status = 'published' and media_url like 'private:%';
create index if not exists curated_media_idx on public.prompts using hash (media_url)
  where status = 'published' and media_url like 'private:%';

drop policy if exists preview_upload on storage.objects;
create policy preview_upload on storage.objects for insert to authenticated with check (
  bucket_id = 'prompt-previews' and (storage.foldername(name))[1] = (select auth.uid())::text
);
drop policy if exists preview_read on storage.objects;
create policy preview_read on storage.objects for select to anon, authenticated using (
  bucket_id = 'prompt-previews' and (
    exists (select 1 from public.community_prompts p where p.status='published'
      and p.media_url like 'private:%'
      and p.media_url='private:' || objects.name and p.created_by::text=(storage.foldername(objects.name))[1])
    or exists (select 1 from public.prompts p where p.status='published'
      and p.media_url like 'private:%'
      and p.media_url='private:' || objects.name)
  )
);
drop policy if exists preview_review on storage.objects;
create policy preview_review on storage.objects for select to authenticated using (
  bucket_id='prompt-previews' and ((storage.foldername(name))[1]=(select auth.uid())::text or (select private.is_prompt_arch_admin()))
);
drop policy if exists preview_cleanup on storage.objects;
create policy preview_cleanup on storage.objects for delete to authenticated using (
  bucket_id='prompt-previews' and ((storage.foldername(name))[1]=(select auth.uid())::text or (select private.is_prompt_arch_admin()))
);
commit;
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
-- App administrators can moderate the public archive. Role assignment stays server-side.
begin;
revoke all on public.profiles from public, anon, authenticated;
grant select (id, role) on public.profiles to authenticated;
drop policy if exists profiles_read_own on public.profiles;
create policy profiles_read_own on public.profiles for select to authenticated
  using (id = (select auth.uid()));

-- Keep submitted content and attribution separate from moderation decisions.
-- The legacy review RPC runs as its caller and also needs the reviewer fields.
revoke update on public.community_prompts, public.prompt_suggestions from public, anon, authenticated;
grant update (status, updated_at) on public.community_prompts to authenticated;
grant update (status, reviewed_by, reviewed_at) on public.prompt_suggestions to authenticated;

-- Bind direct curated publishing to the signed-in administrator.
-- Existing curated rows and the original authors of legacy submissions are unaffected.
drop policy if exists admins_insert_prompts on public.prompts;
create policy admins_insert_prompts on public.prompts for insert to authenticated
  with check ((select private.is_prompt_arch_admin()) and created_by = (select auth.uid()));
revoke update on public.prompts from public, anon, authenticated;
grant update (status, updated_at) on public.prompts to authenticated;
commit;
-- Authors can track decisions on their own Community uploads.
-- Membership does not confer any moderation or editing privileges.
begin;
create policy community_read_own_submissions on public.community_prompts
  for select to authenticated using (created_by = (select auth.uid()));
commit;
-- Apply publication and literal keyword filters before PostgREST orders and pages the rows.
begin;
create or replace function public.search_prompt_archive(keywords text, kind text, feed text)
returns table (
  source text, id uuid, title text, content text, category text, prompt_type text, tags text[],
  media_url text, media_type text, status text, model_name text, aspect_ratio text, resolution text,
  duration_seconds numeric, fps integer, style text, negative_prompt text, seed text, camera_movement text,
  created_at timestamptz, updated_at timestamptz
)
language sql stable security invoker set search_path = ''
as $$
  with entries as (
    select 'prompts'::text as source, p.id, p.title, p.content, p.category, p.prompt_type, p.tags,
      p.media_url, p.media_type, p.status, p.model_name, p.aspect_ratio, p.resolution,
      p.duration_seconds, p.fps, p.style, p.negative_prompt, p.seed, p.camera_movement,
      p.created_at, p.updated_at
    from public.prompts p where p.status = 'published' and feed in ('all','prompts')
    union all
    select 'community_prompts', p.id, p.title, p.content, p.category, p.prompt_type, p.tags,
      p.media_url, p.media_type, p.status, p.model_name, p.aspect_ratio, p.resolution,
      p.duration_seconds, p.fps, p.style, p.negative_prompt, p.seed, p.camera_movement,
      p.created_at, p.updated_at
    from public.community_prompts p where p.status = 'published' and feed in ('all','community_prompts')
  )
  select e.* from entries e
  where length(keywords) between 1 and 256 and btrim(keywords) <> ''
    and (kind = '' or kind = e.prompt_type or (kind = 'Untagged' and cardinality(e.tags) = 0))
    and not exists (
      select from regexp_split_to_table(lower(keywords), '[[:space:]]+') term
      where strpos(lower(concat_ws(' ',e.title,e.content,e.category,e.prompt_type,
        e.negative_prompt,e.model_name,e.aspect_ratio,e.resolution,e.duration_seconds,e.fps,
        e.style,e.seed,e.camera_movement,array_to_string(e.tags,' '))),term) = 0
    );
$$;
revoke all on function public.search_prompt_archive(text,text,text) from public;
grant execute on function public.search_prompt_archive(text,text,text) to anon, authenticated;
commit;
-- Keep prompt_metrics outside the exposed API schemas. Each measurement increments
-- a fixed counter. No visitor ID, event payload or individual timing is stored.
begin;
create schema if not exists prompt_metrics;
revoke all on schema prompt_metrics from public, anon, authenticated;
grant usage on schema prompt_metrics to anon, authenticated;

create table if not exists prompt_metrics.daily (
  day date not null,
  metric text not null check (metric in ('LCP','INP','CLS')),
  rating text not null check (rating in ('good','needs-improvement','poor')),
  samples bigint not null default 1 check (samples > 0),
  primary key (day,metric,rating)
);
alter table prompt_metrics.daily enable row level security;
revoke all on prompt_metrics.daily from public, anon, authenticated;
grant select on prompt_metrics.daily to authenticated;
create policy prompt_metrics_admin on prompt_metrics.daily for select to authenticated
  using ((select private.is_prompt_arch_admin()));

-- Privileged code is confined to a bounded increment in this internal schema.
create or replace function prompt_metrics.increment_vital(vital text, grade text)
returns void language sql volatile security definer set search_path = ''
as $$
  insert into prompt_metrics.daily(day,metric,rating)
    values ((now() at time zone 'UTC')::date,vital,grade)
  on conflict (day,metric,rating) do update
    set samples=prompt_metrics.daily.samples + 1;
$$;
revoke all on function prompt_metrics.increment_vital(text,text) from public, anon, authenticated;
grant execute on function prompt_metrics.increment_vital(text,text) to anon;

create or replace function public.record_prompt_vital(vital text, grade text)
returns void language sql volatile security invoker set search_path = ''
as $$
  select prompt_metrics.increment_vital(vital,grade);
$$;
revoke all on function public.record_prompt_vital(text,text) from public, anon, authenticated;
grant execute on function public.record_prompt_vital(text,text) to anon;

create or replace function public.prompt_vital_report()
returns table(metric text, good bigint, needs_improvement bigint, poor bigint)
language sql stable security invoker set search_path = ''
as $$
  select d.metric,
    coalesce(sum(d.samples) filter (where d.rating='good'),0)::bigint,
    coalesce(sum(d.samples) filter (where d.rating='needs-improvement'),0)::bigint,
    coalesce(sum(d.samples) filter (where d.rating='poor'),0)::bigint
  from prompt_metrics.daily d
  where d.day between (now() at time zone 'UTC')::date - 27 and (now() at time zone 'UTC')::date
  group by d.metric;
$$;
revoke all on function public.prompt_vital_report() from public, anon, authenticated;
grant execute on function public.prompt_vital_report() to authenticated;
commit;
-- Keep a preview while any archive record still references it, including hidden entries.
begin;
create or replace function private.prompt_preview_unreferenced(bucket text, object_name text)
returns boolean language sql stable security definer set search_path = ''
as $$
  select bucket in ('prompt-previews','prompt-media')
    and (select auth.uid()) is not null
    and ((storage.foldername(object_name))[1] = (select auth.uid())::text
      or private.is_prompt_arch_admin())
    and not exists (
      select 1 from (
        select media_url from public.prompts
        union all select media_url from public.community_prompts
        union all select media_url from public.prompt_suggestions
      ) as entries
      where (bucket = 'prompt-previews' and media_url = 'private:' || object_name)
        or (bucket = 'prompt-media'
          and right(media_url, length('/storage/v1/object/public/prompt-media/' || object_name)) = '/storage/v1/object/public/prompt-media/' || object_name)
    );
$$;
revoke all on function private.prompt_preview_unreferenced(text,text) from public, anon, authenticated;
grant execute on function private.prompt_preview_unreferenced(text,text) to authenticated;

drop policy if exists preview_cleanup on storage.objects;
create policy preview_cleanup on storage.objects for delete to authenticated
  using (bucket_id = 'prompt-previews'
    and private.prompt_preview_unreferenced(bucket_id,name));
drop policy if exists owners_delete_own_prompt_media on storage.objects;
create policy owners_delete_own_prompt_media on storage.objects for delete to authenticated
  using (bucket_id = 'prompt-media'
    and private.prompt_preview_unreferenced(bucket_id,name));
commit;
-- Atomic successful-write quotas. Deleting an entry does not refund its daily allowance.
begin;
create table if not exists private.prompt_arch_daily_usage (
  user_id uuid not null references auth.users(id) on delete cascade,
  day date not null,
  kind text not null check (kind in ('community_submission','public_preview','private_preview')),
  used int not null check (used > 0),
  primary key (user_id,day,kind)
);
alter table private.prompt_arch_daily_usage enable row level security;
revoke all on private.prompt_arch_daily_usage from public, anon, authenticated;

create or replace function private.charge_prompt_arch_quota(owner_id uuid, action_name text)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  is_admin boolean := exists(select 1 from public.profiles where id = owner_id and role = 'admin');
  cap int;
  consumed int;
  display_action text;
begin
  if owner_id is null then raise exception 'A preview must belong to an account'; end if;
  case action_name
    when 'community_submission' then
      cap := 10;
      display_action := 'community submission';
    when 'public_preview' then
      cap := case when is_admin then 100 else 20 end;
      display_action := 'public preview upload';
    when 'private_preview' then
      cap := 100;
      display_action := 'private preview upload';
    else raise exception 'Unknown Prompt Arch quota';
  end case;
  insert into private.prompt_arch_daily_usage(user_id,day,kind,used)
    values (owner_id,(now() at time zone 'UTC')::date,action_name,1)
  on conflict (user_id,day,kind) do update
    set used = private.prompt_arch_daily_usage.used + 1
    where private.prompt_arch_daily_usage.used < cap
  returning used into consumed;
  if not found then
    raise exception 'Daily % limit reached (% per UTC day).', display_action,cap using errcode='P0001';
  end if;
end;
$$;
revoke all on function private.charge_prompt_arch_quota(uuid,text) from public, anon, authenticated;

create or replace function private.count_prompt_arch_submission()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  -- Regular members submit to the queue. Admin reviews and privileged imports are not member submissions.
  if (select auth.uid()) is not null and not private.is_prompt_arch_admin() then
    perform private.charge_prompt_arch_quota(new.created_by,'community_submission');
  end if;
  return new;
end;
$$;
revoke all on function private.count_prompt_arch_submission() from public, anon, authenticated;
drop trigger if exists prompt_arch_submission_quota on public.community_prompts;
create trigger prompt_arch_submission_quota
  after insert on public.community_prompts
  for each row execute function private.count_prompt_arch_submission();

-- Storage authorization probes roll back; the actual object metadata write can run
-- with elevated privileges. Count the completed write in a narrow trigger, not RLS
-- side effects, and derive the account from the RLS-bound first path segment.
-- Never change Storage metadata or delete its objects directly with SQL.
create or replace function private.count_prompt_arch_preview()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  if new.bucket_id not in ('prompt-previews','personal-previews') then return new; end if;
  if tg_op = 'UPDATE' then
    if new.version is not distinct from old.version
      and new.name is not distinct from old.name
      and new.bucket_id is not distinct from old.bucket_id then return new; end if;
  end if;
  perform private.charge_prompt_arch_quota(
    (storage.foldername(new.name))[1]::uuid,
    case when new.bucket_id = 'prompt-previews' then 'public_preview' else 'private_preview' end
  );
  return new;
end;
$$;
revoke all on function private.count_prompt_arch_preview() from public, anon, authenticated;
drop trigger if exists prompt_arch_preview_quota on storage.objects;
create trigger prompt_arch_preview_quota
  after insert or update of version,name,bucket_id on storage.objects
  for each row execute function private.count_prompt_arch_preview();
commit;
-- Reports concern published database archive entries, never private libraries or account emails.
begin;
alter table private.prompt_arch_daily_usage drop constraint if exists prompt_arch_daily_usage_kind_check;
alter table private.prompt_arch_daily_usage add constraint prompt_arch_daily_usage_kind_check
  check (kind in ('community_submission','public_preview','private_preview','report'));

create or replace function private.charge_prompt_arch_quota(owner_id uuid, action_name text)
returns void language plpgsql volatile security definer set search_path = ''
as $$
declare
  is_admin boolean := exists(select 1 from public.profiles where id = owner_id and role = 'admin');
  cap int;
  consumed int;
  display_action text;
begin
  if owner_id is null then raise exception 'A preview must belong to an account'; end if;
  case action_name
    when 'community_submission' then
      cap := 10;
      display_action := 'community submission';
    when 'public_preview' then
      cap := case when is_admin then 100 else 20 end;
      display_action := 'public preview upload';
    when 'report' then
      cap := 10;
      display_action := 'report';
    when 'private_preview' then
      cap := 100;
      display_action := 'private preview upload';
    else raise exception 'Unknown Prompt Arch quota';
  end case;
  insert into private.prompt_arch_daily_usage(user_id,day,kind,used)
    values (owner_id,(now() at time zone 'UTC')::date,action_name,1)
  on conflict (user_id,day,kind) do update
    set used = private.prompt_arch_daily_usage.used + 1
    where private.prompt_arch_daily_usage.used < cap
  returning used into consumed;
  if not found then
    raise exception 'Daily % limit reached (% per UTC day).', display_action,cap using errcode='P0001';
  end if;
end;
$$;
revoke all on function private.charge_prompt_arch_quota(uuid,text) from public, anon, authenticated;

create table if not exists public.prompt_reports (
  id uuid primary key default gen_random_uuid(),
  source text not null check (source in ('prompts','community_prompts')),
  prompt_id uuid not null,
  reporter_id uuid not null default auth.uid() references auth.users(id) on delete cascade,
  reason text not null check (reason in ('spam','harmful','privacy','copyright','other')),
  details text not null default '' check (char_length(details) <= 500),
  status text not null default 'open' check (status in ('open','dismissed','resolved')),
  created_at timestamptz not null default now(),
  reviewed_at timestamptz,
  unique (reporter_id,source,prompt_id)
);
create index if not exists prompt_reports_queue_idx on public.prompt_reports(created_at,id)
  where status='open';
alter table public.prompt_reports enable row level security;
revoke all on public.prompt_reports from public, anon, authenticated;
grant insert (source,prompt_id,reason,details) on public.prompt_reports to authenticated;
grant select (id,source,prompt_id,reason,details,status,created_at,reviewed_at) on public.prompt_reports to authenticated;
grant update (status,reviewed_at) on public.prompt_reports to authenticated;

drop policy if exists prompt_reports_insert on public.prompt_reports;
create policy prompt_reports_insert on public.prompt_reports for insert to authenticated
  with check (
    reporter_id = (select auth.uid()) and status='open' and reviewed_at is null
    and ((source='prompts' and exists (
       select 1 from public.prompts p where p.id=prompt_id and p.status='published'
    )) or (source='community_prompts' and exists (
       select 1 from public.community_prompts p where p.id=prompt_id and p.status='published'
    )))
  );
drop policy if exists prompt_reports_admin_read on public.prompt_reports;
create policy prompt_reports_admin_read on public.prompt_reports for select to authenticated
  using ((select private.is_prompt_arch_admin()));
drop policy if exists prompt_reports_admin_review on public.prompt_reports;
create policy prompt_reports_admin_review on public.prompt_reports for update to authenticated
  using ((select private.is_prompt_arch_admin())) with check ((select private.is_prompt_arch_admin()));

create or replace function private.count_prompt_arch_report()
returns trigger language plpgsql security definer set search_path = ''
as $$
begin
  perform private.charge_prompt_arch_quota(new.reporter_id,'report');
  return new;
end;
$$;
revoke all on function private.count_prompt_arch_report() from public, anon, authenticated;
drop trigger if exists prompt_arch_report_quota on public.prompt_reports;
create trigger prompt_arch_report_quota after insert on public.prompt_reports
  for each row execute function private.count_prompt_arch_report();

-- Invoker privileges and RLS apply throughout. Resolve all open reports on a target
-- when hiding it; if the author already withdrew it, there is nothing public to hide.
create or replace function public.review_prompt_report(report_id uuid, decision text)
returns void language plpgsql security invoker set search_path = ''
as $$
declare
  target_source text;
  target_id uuid;
begin
  if not private.is_prompt_arch_admin() or decision is null
    or decision not in ('dismiss','unpublish') then
    raise exception 'Admin report review required';
  end if;
  select source,prompt_id into target_source,target_id from public.prompt_reports
    where id=report_id and status='open' for update;
  if not found then raise exception 'Report missing or already reviewed'; end if;
  if decision='dismiss' then
    update public.prompt_reports set status='dismissed',reviewed_at=now() where id=report_id;
  else
    if target_source='prompts' then
      update public.prompts set status='archived',updated_at=now() where id=target_id and status='published';
    else
      update public.community_prompts set status='hidden',updated_at=now() where id=target_id and status='published';
    end if;
    update public.prompt_reports set status='resolved',reviewed_at=now()
      where source=target_source and prompt_id=target_id and status='open';
  end if;
end;
$$;
revoke all on function public.review_prompt_report(uuid,text) from public, anon;
grant execute on function public.review_prompt_report(uuid,text) to authenticated;
commit;
-- Future inserts must explicitly publish. Existing rows and statuses are unchanged.
begin;
alter table public.prompts alter column status set default 'draft';
alter table public.community_prompts alter column status set default 'pending';
commit;
