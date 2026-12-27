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
