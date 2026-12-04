import type {CommissionCycle} from "@/lib/data/commission-cycle";
export type TargetRow={agent_id:string;cycle_start:string;broker_revenue:number|null;broker_listings:number|null;personal_revenue:number|null;personal_listings:number|null;version:number};
export const METRICS={revenue:"Faturação bruta (€)",listings:"Angariações aprovadas",deals:"Negócios fechados"} as const;
export type TeamGoal={id:string;title:string;metric:keyof typeof METRICS;target:number;starts_on:string;ends_on:string;reward:string;achieved:number;cancelled_at:string|null;reward_delivered_at:string|null;version:number};
export function effectiveTargets(c:CommissionCycle,t?:TargetRow){
 const baseRevenue=Math.max(c.annualRevenueGoal,Number(t?.broker_revenue??0));
 const baseListings=Math.max(c.annualListingsGoal,Number(t?.broker_listings??0));
 return {baseRevenue,baseListings,revenue:Math.max(baseRevenue,Number(t?.personal_revenue??0)),listings:Math.max(baseListings,Number(t?.personal_listings??0)),version:t?.version??0};
}
export function validateTargets(b:Record<string,unknown>){return typeof b.revenue==="number"&&Number.isFinite(b.revenue)&&b.revenue>=1000&&b.revenue<=10000000&&typeof b.listings==="number"&&Number.isInteger(b.listings)&&b.listings>=0&&b.listings<=1000&&Number.isInteger(b.version)&&Number(b.version)>=0;}
export function validTeamGoal(b:Record<string,unknown>){
 const date=(v:unknown)=>typeof v==="string"&&/^\d{4}-\d{2}-\d{2}$/.test(v)&&Number.isFinite(Date.parse(v))&&new Date(v).toISOString().slice(0,10)===v;
 return typeof b.title==="string"&&b.title.trim().length>=3&&b.title.length<=120&&typeof b.reward==="string"&&b.reward.trim().length>=3&&b.reward.length<=1000&&typeof b.metric==="string"&&b.metric in METRICS&&typeof b.target==="number"&&Number.isFinite(b.target)&&b.target>0&&b.target<=100000000&&(b.metric==="revenue"||Number.isInteger(b.target))&&date(b.startsOn)&&date(b.endsOn)&&String(b.endsOn)>=String(b.startsOn)&&Date.parse(String(b.endsOn))-Date.parse(String(b.startsOn))<=366*86400000;
}
