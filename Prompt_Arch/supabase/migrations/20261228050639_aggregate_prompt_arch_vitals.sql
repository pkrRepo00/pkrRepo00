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
