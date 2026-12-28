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
