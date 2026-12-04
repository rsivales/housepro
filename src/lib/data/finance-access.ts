import type { Agent } from "./types";
import { agentRoleKeys } from "./roles";
export function isNetworkFinanceAdmin(agent: Pick<Agent,"roleKey"|"role"|"extraRoles">) {
 const roles=agentRoleKeys(agent);
 return roles.includes("admin")||roles.includes("superadmin")||["admin","superadmin"].includes(agent.role);
}
export function canManagePayout(agent: Pick<Agent,"id"|"agencyId"|"roleKey"|"role"|"extraRoles">, payout:{agency_id:string|null;role:string}) {
 if(isNetworkFinanceAdmin(agent)) return true;
 const roles=agentRoleKeys(agent);
 return payout.role!=="royalties" && Boolean(agent.agencyId && agent.agencyId===payout.agency_id && (roles.includes("diretor")||roles.includes("coordenador")));
}
export const formatMoney = (n:number) => new Intl.NumberFormat("pt-PT",{style:"currency",currency:"EUR",minimumFractionDigits:2,maximumFractionDigits:2}).format(n);
