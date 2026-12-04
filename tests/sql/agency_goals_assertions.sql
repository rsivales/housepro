begin;
do $$
declare test_consultant uuid;test_manager uuid;test_agency uuid;v integer;test_summary jsonb;test_target_value numeric;test_goal uuid;test_before_count integer;
begin
 select id,agency_id into test_consultant,test_agency from public.profiles where active and role_key='agente' limit 1;
 select id into test_manager from public.profiles where active and agency_id=test_agency and role_key='diretor' limit 1;
 if test_consultant is null or test_manager is null then raise exception 'test_fixture_missing';end if;
 test_summary:=helix_private.agent_cycle_summary(test_consultant);test_target_value:=greatest(60000,(test_summary->>'annualRevenueGoal')::numeric);
 select coalesce(max(version),0) into v from public.consultant_goal_targets where agent_id=test_consultant and cycle_start=(test_summary->>'cycleStart')::date;
 perform public.save_consultant_goal(test_consultant,test_consultant,false,test_target_value+1000,100,v);
 select version into v from public.consultant_goal_targets where agent_id=test_consultant and cycle_start=(test_summary->>'cycleStart')::date;
 begin perform public.save_consultant_goal(test_consultant,test_consultant,false,test_target_value,100,v);raise exception 'decrease_allowed';exception when raise_exception then if sqlerrm<>'goals_may_only_increase' then raise;end if;end;
 begin perform public.save_consultant_goal(test_consultant,test_consultant,false,test_target_value+2000,100,v-1);raise exception 'stale_allowed';exception when serialization_failure then null;end;
 begin perform public.save_consultant_goal(test_consultant,test_manager,true,test_target_value,100,0);raise exception 'broker_spoof_allowed';exception when insufficient_privilege then null;end;
 perform public.save_consultant_goal(test_manager,test_consultant,true,test_target_value+3000,101,v);
 if not exists(select 1 from public.agency_goal_events where actor_id=test_manager and action='broker_target' and entity_id=test_consultant::text) then raise exception 'audit_missing';end if;
 begin perform public.manage_team_goal(test_consultant,test_agency,'create','{}');raise exception 'consultant_can_create_prize';exception when insufficient_privilege then null;end;
 test_goal:=public.manage_team_goal(test_manager,test_agency,'create',jsonb_build_object('title','Integration test','metric','deals','target',1000000,'startsOn',current_date,'endsOn',current_date+30,'reward','Jantar de equipa'));
 if not exists(select 1 from jsonb_array_elements(public.read_team_goals(test_consultant,test_agency)) g where g->>'id'=test_goal::text and g ? 'achieved') then raise exception 'team_goal_not_visible';end if;
 begin perform public.manage_team_goal(test_manager,test_agency,'reward_delivered',jsonb_build_object('id',test_goal,'version',1));raise exception 'unearned_reward_allowed';exception when raise_exception then if sqlerrm<>'goal_not_achieved' then raise;end if;end;
 begin perform public.read_team_goals(test_consultant,'00000000-0000-0000-0000-000000000001');raise exception 'foreign_agency_read';exception when insufficient_privilege then null;end;
 perform public.manage_team_goal(test_manager,test_agency,'cancel',jsonb_build_object('id',test_goal,'version',1));
 if not exists(select 1 from public.agency_team_goals where id=test_goal and cancelled_at is not null) then raise exception 'cancel_failed';end if;
 if has_function_privilege('authenticated','public.save_consultant_goal(uuid,uuid,boolean,numeric,integer,integer)','execute') or has_table_privilege('authenticated','public.consultant_goal_targets','update') then raise exception 'direct_write_exposed';end if;
end $$;
rollback;
