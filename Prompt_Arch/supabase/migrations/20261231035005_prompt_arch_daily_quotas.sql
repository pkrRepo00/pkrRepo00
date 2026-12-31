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
