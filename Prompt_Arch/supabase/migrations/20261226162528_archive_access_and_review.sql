-- Apply after the two 20261020 updates on an existing installation.
-- Keep anonymous evaluation independent of the private role lookup.
begin;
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
