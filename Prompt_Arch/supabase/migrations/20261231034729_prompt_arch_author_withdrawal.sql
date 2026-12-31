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
