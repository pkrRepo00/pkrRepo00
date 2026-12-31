-- Future inserts must explicitly publish. Existing rows and statuses are unchanged.
begin;
alter table public.prompts alter column status set default 'draft';
alter table public.community_prompts alter column status set default 'pending';
commit;
