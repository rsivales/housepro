import "server-only";
import type {Agent} from "@/lib/data/types";
import {createAdminClient} from "@/lib/supabase/admin";
import {agencyWorkspaces,authorizedAgency} from "./agency-finance";
import {commissionTeam} from "./commission-management";
import {commissionCycles} from "./commission-cycles";
import {effectiveTargets,type TargetRow,type TeamGoal} from "@/lib/goals/model";
export async function goalsWorkspace(actor:Agent,agencyId?:string){
 const agencies=await agencyWorkspaces(actor);
 const id=agencyId||actor.agencyId;
 if(!id)throw new Error("Escolha uma agência.");
 const canManage=agencies.some(a=>a.id===id);
 if(id!==actor.agencyId)await authorizedAgency(actor,id);
 const sb=createAdminClient();
 const [own,team,{data:teamGoals,error:goalsError}]=await Promise.all([
  commissionCycles([actor.id]),canManage?commissionTeam(actor,id):Promise.resolve([]),sb.rpc("read_team_goals",{p_actor:actor.id,p_agency:id}),
 ]);
 if(goalsError)throw new Error("Não foi possível consultar os objetivos da agência.");
 const cycles=[...own,...team];const ids=[...new Set(cycles.map(c=>c.agentId))];
 const {data:targets,error}=await sb.from("consultant_goal_targets").select("*").in("agent_id",ids);
 if(error)throw new Error("Não foi possível consultar as metas.");
 const describe=(c:typeof cycles[number])=>{
  const row=(targets??[]).find(t=>t.agent_id===c.agentId&&t.cycle_start===c.cycleStart) as TargetRow|undefined;
  const raw=c as typeof c & {baseRevenueGoal?:number;baseListingsGoal?:number};
  const goals=effectiveTargets({...c,annualRevenueGoal:raw.baseRevenueGoal??c.annualRevenueGoal,annualListingsGoal:raw.baseListingsGoal??c.annualListingsGoal},row);
  return {...c,baseRevenue:goals.baseRevenue,baseListings:goals.baseListings,revenue:goals.revenue,listingsTarget:goals.listings,version:goals.version};
 };
 return {agencyId:id,agencies,canManage,self:own[0]?describe(own[0]):null,team:team.map(describe),teamGoals:(teamGoals??[]) as TeamGoal[]};
}
export type GoalsWorkspace=Awaited<ReturnType<typeof goalsWorkspace>>;
