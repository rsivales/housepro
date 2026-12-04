create table public.consultant_goal_targets(
 agent_id uuid not null references public.profiles(id), agency_id uuid not null references public.agencies(id),cycle_start date not null,
 broker_revenue numeric(16,2) check(broker_revenue between 1000 and 10000000),broker_listings integer check(broker_listings between 0 and 1000),
 personal_revenue numeric(16,2) check(personal_revenue between 1000 and 10000000),personal_listings integer check(personal_listings between 0 and 1000),
 version integer not null default 1,updated_by uuid not null references public.profiles(id),updated_at timestamptz not null default now(),primary key(agent_id,cycle_start)
);
create table public.agency_team_goals(
 id uuid primary key default gen_random_uuid(),agency_id uuid not null references public.agencies(id),title text not null check(length(title) between 3 and 120),
 metric text not null check(metric in ('revenue','listings','deals')),target numeric(16,2) not null check(target>0 and target<=100000000),
 starts_on date not null,ends_on date not null check(ends_on>=starts_on and ends_on-starts_on<=366),reward text not null check(length(reward) between 3 and 1000),
 created_by uuid not null references public.profiles(id),created_at timestamptz not null default now(),cancelled_at timestamptz,reward_delivered_at timestamptz,version integer not null default 1,
 check(metric='revenue' or target=trunc(target))
);
create table public.agency_goal_events(
 id uuid primary key default gen_random_uuid(),agency_id uuid not null references public.agencies(id),actor_id uuid not null references public.profiles(id),
 action text not null,entity_id text not null,before_value jsonb,after_value jsonb,created_at timestamptz not null default now()
);
create index agency_team_goals_period on public.agency_team_goals(agency_id,ends_on);
create index agency_goal_events_scope on public.agency_goal_events(agency_id,created_at desc);
alter table public.consultant_goal_targets enable row level security;
alter table public.agency_team_goals enable row level security;
alter table public.agency_goal_events enable row level security;
revoke all on public.consultant_goal_targets,public.agency_team_goals,public.agency_goal_events from public,anon,authenticated;
grant select,insert,update on public.consultant_goal_targets,public.agency_team_goals to service_role;
grant select,insert on public.agency_goal_events to service_role;
create function helix_private.goal_manager(p_actor uuid,p_agency uuid) returns boolean language sql stable security invoker set search_path='' as $$
 select exists(select 1 from public.profiles a left join public.agency_finance_settings s on s.agency_id=p_agency
 where a.id=p_actor and a.active and (a.role_key in ('admin','superadmin') or s.broker_id=a.id or (a.role_key='diretor' and a.agency_id=p_agency)));
$$;
create function helix_private.team_goal_progress(g public.agency_team_goals) returns numeric language plpgsql stable security invoker set search_path='' as $$
declare n numeric;
begin
 if g.metric='listings' then
  select count(*) into n from public.properties p join public.profiles a on a.id=p.agent_id
  where a.agency_id=g.agency_id and p.approval='aprovado' and coalesce(p.listed_at,(p.created_at at time zone 'Europe/Lisbon')::date) between g.starts_on and g.ends_on
  and coalesce(p.listed_at,(p.created_at at time zone 'Europe/Lisbon')::date)<=(now() at time zone 'Europe/Lisbon')::date;
 else
  select case when g.metric='deals' then count(distinct c.deal_id)::numeric else coalesce(sum(c.gross),0) end into n
  from public.deal_financial_closures c where c.agency_id=g.agency_id and c.status='posted'
  and (c.closed_at at time zone 'Europe/Lisbon')::date between g.starts_on and g.ends_on and c.closed_at<=now();
 end if;
 return coalesce(n,0);
end $$;
create function public.read_team_goals(p_actor uuid,p_agency uuid) returns jsonb language plpgsql stable security invoker set search_path='' as $$
begin
 if not exists(select 1 from public.profiles where id=p_actor and active and agency_id=p_agency) and not helix_private.goal_manager(p_actor,p_agency) then raise exception 'forbidden' using errcode='42501';end if;
 return coalesce((select jsonb_agg(to_jsonb(g)||jsonb_build_object('achieved',helix_private.team_goal_progress(g)) order by g.ends_on desc,g.created_at desc) from public.agency_team_goals g where g.agency_id=p_agency),'[]'::jsonb);
end $$;
create function public.save_consultant_goal(p_actor uuid,p_agent uuid,p_broker boolean,p_revenue numeric,p_listings integer,p_version integer) returns void language plpgsql security invoker set search_path='' as $$
declare c jsonb;r public.consultant_goal_targets%rowtype;a public.profiles%rowtype;start_date date;floor_revenue numeric;floor_listings integer;before_row jsonb;
begin
 select * into a from public.profiles where id=p_agent and active;
 if a.id is null or not exists(select 1 from public.profiles where id=p_actor and active) then raise exception 'forbidden' using errcode='42501';end if;
 if p_broker is null or p_version is null then raise exception 'invalid_goal';end if;
 if p_broker then
  if not helix_private.goal_manager(p_actor,a.agency_id) then raise exception 'forbidden' using errcode='42501';end if;
 elsif p_actor<>p_agent then raise exception 'forbidden' using errcode='42501';end if;
 if p_revenue is null or p_revenue<1000 or p_revenue>10000000 or p_listings is null or p_listings<0 or p_listings>1000 then raise exception 'invalid_goal';end if;
 c:=helix_private.agent_cycle_summary(p_agent);start_date:=(c->>'cycleStart')::date;
 perform pg_advisory_xact_lock(hashtextextended('goal:'||p_agent::text||start_date::text,0));
 select * into r from public.consultant_goal_targets where agent_id=p_agent and cycle_start=start_date for update;
 if coalesce(r.version,0)<>p_version then raise exception 'stale_version' using errcode='40001';end if;
 if r.agency_id is not null and r.agency_id<>a.agency_id then raise exception 'agency_changed';end if;
 before_row:=case when r.agent_id is not null then to_jsonb(r) else null end;
 floor_revenue:=(c->>'annualRevenueGoal')::numeric;floor_listings:=(c->>'annualListingsGoal')::integer;
 if not p_broker then floor_revenue:=greatest(floor_revenue,coalesce(r.broker_revenue,0),coalesce(r.personal_revenue,0));floor_listings:=greatest(floor_listings,coalesce(r.broker_listings,0),coalesce(r.personal_listings,0));end if;
 if p_revenue<floor_revenue or p_listings<floor_listings then raise exception 'goals_may_only_increase';end if;
 insert into public.consultant_goal_targets(agent_id,agency_id,cycle_start,broker_revenue,broker_listings,personal_revenue,personal_listings,version,updated_by)
 values(p_agent,a.agency_id,start_date,case when p_broker then p_revenue else r.broker_revenue end,case when p_broker then p_listings else r.broker_listings end,case when not p_broker then p_revenue else r.personal_revenue end,case when not p_broker then p_listings else r.personal_listings end,coalesce(r.version,0)+1,p_actor)
 on conflict(agent_id,cycle_start) do update set broker_revenue=excluded.broker_revenue,broker_listings=excluded.broker_listings,personal_revenue=excluded.personal_revenue,personal_listings=excluded.personal_listings,version=excluded.version,updated_by=p_actor,updated_at=now() returning * into r;
 insert into public.agency_goal_events(agency_id,actor_id,action,entity_id,before_value,after_value) values(a.agency_id,p_actor,case when p_broker then 'broker_target' else 'personal_increase' end,p_agent::text,before_row,to_jsonb(r));
end $$;
create function public.manage_team_goal(p_actor uuid,p_agency uuid,p_action text,p_data jsonb) returns uuid language plpgsql security invoker set search_path='' as $$
declare g public.agency_team_goals%rowtype;b jsonb;
begin
 if not helix_private.goal_manager(p_actor,p_agency) then raise exception 'forbidden' using errcode='42501';end if;
 if p_action='create' then
  insert into public.agency_team_goals(agency_id,title,metric,target,starts_on,ends_on,reward,created_by)
  values(p_agency,trim(p_data->>'title'),p_data->>'metric',(p_data->>'target')::numeric,(p_data->>'startsOn')::date,(p_data->>'endsOn')::date,trim(p_data->>'reward'),p_actor) returning * into g;
 elsif p_action in ('cancel','reward_delivered') then
  select * into g from public.agency_team_goals where id=(p_data->>'id')::uuid and agency_id=p_agency for update;
  if g.id is null then raise exception 'missing_goal';end if;
  if g.version is distinct from (p_data->>'version')::integer then raise exception 'stale_version' using errcode='40001';end if;
  if g.cancelled_at is not null or g.reward_delivered_at is not null then raise exception 'goal_closed';end if;
  b:=to_jsonb(g);
  if p_action='cancel' then
   update public.agency_team_goals set cancelled_at=now(),version=version+1 where id=g.id returning * into g;
  else
   if helix_private.team_goal_progress(g)<g.target then raise exception 'goal_not_achieved';end if;
   update public.agency_team_goals set reward_delivered_at=now(),version=version+1 where id=g.id returning * into g;
  end if;
 else raise exception 'invalid_action';end if;
 insert into public.agency_goal_events(agency_id,actor_id,action,entity_id,before_value,after_value) values(p_agency,p_actor,'team_'||p_action,g.id::text,b,to_jsonb(g));
 return g.id;
end $$;
revoke all on function helix_private.goal_manager(uuid,uuid),helix_private.team_goal_progress(public.agency_team_goals),public.read_team_goals(uuid,uuid),public.save_consultant_goal(uuid,uuid,boolean,numeric,integer,integer),public.manage_team_goal(uuid,uuid,text,jsonb) from public,anon,authenticated;
grant execute on function helix_private.goal_manager(uuid,uuid),helix_private.team_goal_progress(public.agency_team_goals),public.read_team_goals(uuid,uuid),public.save_consultant_goal(uuid,uuid,boolean,numeric,integer,integer),public.manage_team_goal(uuid,uuid,text,jsonb) to service_role;
