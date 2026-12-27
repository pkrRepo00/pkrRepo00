-- Authors can track decisions on their own Community uploads.
-- Membership does not confer any moderation or editing privileges.
begin;
create policy community_read_own_submissions on public.community_prompts
  for select to authenticated using (created_by = (select auth.uid()));
commit;
