import {NextResponse} from "next/server";
import {revalidatePath} from "next/cache";
import {getSession} from "@/lib/supabase/auth";
import {createAdminClient} from "@/lib/supabase/admin";
import {goalsWorkspace} from "@/lib/db/goals";
import {validateTargets,validTeamGoal} from "@/lib/goals/model";
const uuid=(v:unknown)=>typeof v==="string"&&/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(v);
export async function GET(request:Request){
 const s=await getSession();if(!s||s.demo)return NextResponse.json({error:"Entre numa conta profissional para consultar metas reais."},{status:401});
 const agency=new URL(request.url).searchParams.get("agency")||undefined;
 if(agency&&!uuid(agency))return NextResponse.json({error:"Agência inválida."},{status:422});
 try{return NextResponse.json({...await goalsWorkspace(s.agent,agency),readOnly:Boolean(s.viewingAs)},{headers:{"cache-control":"no-store"}});}catch{return NextResponse.json({error:"Não foi possível consultar os objetivos desta agência."},{status:403});}
}
export async function POST(request:Request){
 const s=await getSession();if(!s||s.demo||s.viewingAs)return NextResponse.json({error:"É necessária uma sessão real, fora do modo Ver como."},{status:401});
 const b=await request.json().catch(()=>null);if(!b||typeof b!=="object"||Array.isArray(b))return NextResponse.json({error:"Pedido inválido."},{status:422});
 let result;
 const sb=createAdminClient();
 if(b.action==="personal"||b.action==="broker"){
  if(!validateTargets(b)||(b.action==="broker"&&!uuid(b.agentId)))return NextResponse.json({error:"Reveja os valores das metas."},{status:422});
  result=await sb.rpc("save_consultant_goal",{p_actor:s.agent.id,p_agent:b.action==="personal"?s.agent.id:b.agentId,p_broker:b.action==="broker",p_revenue:b.revenue,p_listings:b.listings,p_version:b.version});
 }else if(["create","cancel","reward_delivered"].includes(b.action)){
  if(!uuid(b.agencyId)||(b.action==="create"?!validTeamGoal(b):!uuid(b.id)||!Number.isInteger(b.version)||b.version<1))return NextResponse.json({error:"Indique título, métrica, meta, datas e prémio válidos."},{status:422});
  result=await sb.rpc("manage_team_goal",{p_actor:s.agent.id,p_agency:b.agencyId,p_action:b.action,p_data:b});
 }else return NextResponse.json({error:"Ação inválida."},{status:422});
 if(result.error){const message=result.error.message;return NextResponse.json({error:message.includes("goals_may_only_increase")?"Respeite as metas mínimas da agência. As metas pessoais já assumidas neste ciclo só podem aumentar.":message.includes("stale_version")?"As metas foram alteradas. Atualize a página antes de guardar.":message.includes("goal_not_achieved")?"O objetivo ainda não foi atingido.":"Sem autorização ou dados inválidos para esta alteração."},{status:result.error.code==="40001"?409:403});}
 revalidatePath("/app");revalidatePath("/app/premios");return NextResponse.json({ok:true});
}
