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
