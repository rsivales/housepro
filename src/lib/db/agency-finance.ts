import "server-only";
import type {Agent} from "@/lib/data/types";
import {isNetworkFinanceAdmin} from "@/lib/data/finance-access";
import {agencyTotals,canReadAgencyFinance,dayInLisbon,type AgencyClosure,type AgencyCash,type AgencyPeriod} from "@/lib/data/agency-finance";
import {createAdminClient} from "@/lib/supabase/admin";
import {OTHER_INCOME_CATEGORIES} from "@/lib/data/commission-regime";
import {isCommercialAgent} from "@/lib/data/agent-directory";
import {cycleProgress} from "@/lib/data/commission-cycle";
import {agentRoleKeys} from "@/lib/data/roles";
import {commissionCycles} from "./commission-cycles";
export async function agencyWorkspaces(agent:Agent){const sb=createAdminClient();const isDiretor=agentRoleKeys(agent).includes("diretor");let settingsQuery=sb.from("agency_finance_settings").select("agency_id,broker_id,broker:profiles!broker_id(name)");if(!isNetworkFinanceAdmin(agent))settingsQuery=isDiretor?settingsQuery.eq("agency_id",agent.agencyId):settingsQuery.eq("broker_id",agent.id);const {data:settings,error:settingError}=await settingsQuery;if(settingError)throw new Error("agency_settings_unavailable");let q=sb.from("agencies").select("id,name,suspended").order("name");if(!isNetworkFinanceAdmin(agent)){const ids=[...new Set([...(settings??[]).map(s=>s.agency_id),...(isDiretor?[agent.agencyId]:[])])];if(!ids.length)return [];q=q.in("id",ids);}const {data,error}=await q;if(error)throw new Error("agency_unavailable");return (data??[]).map(a=>{const s=settings?.find(s=>s.agency_id===a.id);return {...a,brokerId:s?.broker_id||null,brokerName:(Array.isArray(s?.broker)?s.broker[0]:s?.broker)?.name||null};}).filter(a=>canReadAgencyFinance(agent,a.id,a.brokerId));}
export async function authorizedAgency(agent:Agent,id:string){const all=await agencyWorkspaces(agent);const agency=all.find(a=>a.id===id);if(!agency)throw new Error("forbidden");return agency;}
export async function agencyDashboard(agent:Agent,id:string,period:AgencyPeriod){const agency=await authorizedAgency(agent,id);const sb=createAdminClient();const results=await Promise.all([
 sb.from("deal_financial_closures").select("*").eq("agency_id",id).eq("status","posted").order("closed_at",{ascending:false}),
 sb.from("agency_financial_adjustments").select("closure_id,amount").eq("agency_id",id),
 sb.from("agency_cash_entries").select("*,creator:profiles!created_by(name)").eq("agency_id",id).gte("entry_date",period.from).lte("entry_date",period.to).order("entry_date",{ascending:false}).order("created_at",{ascending:false}),
 sb.from("payouts").select("amount,status,paid_at").eq("agency_id",id).eq("status","pago"),
 sb.from("deals").select("id,stage,property:properties!property_id(reference,operation)").eq("agency_id",id),
 sb.from("profiles").select("id,name,role_key,public_title").eq("agency_id",id).eq("active",true).order("name"),
 sb.from("consultant_other_income").select("category,status,gross_amount,consultant_amount,agency_amount").eq("agency_id",id).gte("earned_on",period.from).lte("earned_on",period.to),
 sb.from("consultant_other_income").select("consultant_amount,decided_at").eq("agency_id",id).eq("status","pago"),
 sb.from("agency_expense_series").select("id,category,description,amount,starts_on,months,stopped_at").eq("agency_id",id).order("created_at",{ascending:false}),
]);if(results.some(r=>r.error))throw new Error("agency_report_unavailable");
 const closures=((results[0].data??[]) as unknown as AgencyClosure[]).filter(c=>{const day=dayInLisbon(c.closed_at);return day>=period.from&&day<=period.to;});
 const cash=(results[2].data??[]).map(c=>({...c,createdBy:(Array.isArray(c.creator)?c.creator[0]:c.creator)?.name||"—"})) as AgencyCash[];
 const payments=(results[3].data??[]).filter(p=>p.paid_at&&dayInLisbon(p.paid_at)>=period.from&&dayInLisbon(p.paid_at)<=period.to);
 const otherPaid=(results[7].data??[]).filter(r=>r.decided_at&&dayInLisbon(r.decided_at)>=period.from&&dayInLisbon(r.decided_at)<=period.to);
 const totals=agencyTotals(closures,results[1].data??[],cash,payments,results[6].data??[],otherPaid);
 const adjustments=new Map((results[1].data??[]).map(a=>[a.closure_id,Number(a.amount)]));
 const operations=new Map((results[4].data??[]).map(d=>[d.id,(Array.isArray(d.property)?d.property[0]:d.property)?.operation]));
 const revenue=new Map<string,{source:string;count:number;gross:number;agency:number}>();
 const add=(key:string,source:string,gross:number,agencyShare:number)=>{const current=revenue.get(key)??{source,count:0,gross:0,agency:0};current.count++;current.gross+=gross;current.agency+=agencyShare;revenue.set(key,current);};
 for(const c of closures)add(operations.get(c.deal_id)==="arrendamento"?"arrendamento":"venda",operations.get(c.deal_id)==="arrendamento"?"Arrendamentos imobiliários":"Vendas imobiliárias",Number(c.gross),Number(c.agency_net)-(adjustments.get(c.id)||0));
 for(const r of results[6].data??[])if(r.status==="aprovado"||r.status==="pago")add(r.category,OTHER_INCOME_CATEGORIES[r.category as keyof typeof OTHER_INCOME_CATEGORIES]??"Outra parceria",Number(r.gross_amount),Number(r.agency_amount));
 const receipts=new Map<string,{source:string;count:number;amount:number}>();
 for(const c of cash)if(c.kind==="income"&&!c.voided_at){const source=c.category;const current=receipts.get(source)??{source,count:0,amount:0};current.count++;current.amount+=Number(c.amount);receipts.set(source,current);}
 const production=new Map<string,AgencyClosure["snapshot"]["financials"]["producers"][number]&{count:number}>();
 for(const c of closures)for(const p of c.snapshot.financials.producers){const current=production.get(p.id);if(!current)production.set(p.id,{...p,count:1});else{current.count++;for(const key of ["commissionBase","agentGross","agencyGross","royalties","royaltiesAgency","pension","agentNet"] as const)current[key]+=Number(p[key]);}}
 const team=results[5].data??[];
 const commercialIds=team.filter(p=>isCommercialAgent({roleKey:p.role_key,publicTitle:p.public_title})&&p.role_key!=="parceiro").map(p=>p.id);
 const cycles=await commissionCycles(commercialIds);
 const teamCommission=cycles.map(c=>({agentId:c.agentId,name:c.name,companyValidated:c.companyValidated,proProducer:c.proProducer,rate:cycleProgress(c).rate})).sort((a,b)=>a.name.localeCompare(b.name,"pt"));
 return {agency,period,totals,revenueSources:[...revenue.values()],receipts:[...receipts.values()],series:results[8].data??[],closures:closures.map(c=>({id:c.id,dealId:c.deal_id,reference:c.property_reference,date:c.closed_at,gross:Number(c.gross),agencyGross:c.snapshot.financials.producers.reduce((n,p)=>n+Number(p.agencyGross),0),royalties:Number(c.royalties_agency),pensionBroker:Number(c.broker_pension_total)+(adjustments.get(c.id)||0),net:Number(c.agency_net)-(adjustments.get(c.id)||0)})),cash,cashDeals:(results[4].data??[]).filter(d=>d.stage!=="cancelado").map(d=>({dealId:d.id,reference:(Array.isArray(d.property)?d.property[0]:d.property)?.reference||d.id.slice(0,8)})),production:[...production.values()],openDeals:(results[4].data??[]).filter(d=>!["concluido","cancelado"].includes(d.stage)).length,team,teamCommission};}
export type AgencyDashboard=Awaited<ReturnType<typeof agencyDashboard>>;
