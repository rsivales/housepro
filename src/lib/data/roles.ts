/**
 * Papéis (roles) e a vista de supervisão do Super Admin.
 *
 * O Super Admin está acima da administração: supervisiona e modela todo o
 * sistema e pode "ver como" qualquer papel para analisar comportamentos,
 * relações e acessos a funcionalidades entre os diferentes roles. A escolha é
 * guardada num cookie e lida pelo getSession (em modo demo).
 */

import type { Agent, RoleKey } from "@/lib/data/types";

export const VIEW_AS_COOKIE = "hp_view_as";

/**
 * "Ver como" em PRODUÇÃO (dados reais) — distinto de VIEW_AS_COOKIE, que só
 * funciona em modo demo (sem Supabase). Só tem efeito quando a identidade
 * REAL autenticada (auth.uid()) é Super Admin — getSession() confirma isso
 * antes de aplicar; nunca escala privilégios, só estreita a vista para
 * inspecionar/navegar como outro papel real.
 */
export const PROD_VIEW_AS_COOKIE = "hp_super_view_as";

export const ROLE_LABEL: Record<RoleKey, string> = {
  superadmin: "Super Admin",
  admin: "Administração",
  diretor: "Diretor de agência",
  coordenador: "Coordenação",
  marketing: "Marketing",
  recrutamento: "Recrutamento",
  apoio: "Apoio administrativo",
  agente_ami: "Consultor (AMI próprio)",
  agente: "Consultor",
  advogado: "Advogado",
  parceiro: "Parceiro / fornecedor",
};

/** Ordem hierárquica (do topo para a base) — para menus e navegação. */
export const ROLE_ORDER: RoleKey[] = [
  "superadmin",
  "admin",
  "diretor",
  "coordenador",
  "marketing",
  "recrutamento",
  "apoio",
  "advogado",
  "agente_ami",
  "agente",
  "parceiro",
];

export function roleLabel(role?: RoleKey): string {
  return role ? ROLE_LABEL[role] : "Consultor";
}

/** Papéis assinaláveis por um gestor (papel principal ou adicional). */
export const ASSIGNABLE_ROLES: RoleKey[] = ["superadmin", "admin", "diretor", "coordenador", "agente", "agente_ami"];

/**
 * Todos os papéis ATIVOS de um perfil: o principal (roleKey) + os adicionais
 * (extraRoles), sem duplicados. Base de qualquer verificação de acesso que
 * deva valer para a união dos papéis — ex.: um Super Admin a quem também se
 * ativou "Diretor de agência" fica com as duas capacidades, sem deixar de
 * ser Super Admin.
 */
export function agentRoleKeys(agent?: Pick<Agent, "roleKey" | "extraRoles">): RoleKey[] {
  if (!agent) return [];
  return [...new Set([agent.roleKey, ...(agent.extraRoles ?? [])].filter((r): r is RoleKey => Boolean(r)))];
}

/**
 * Papel a mostrar ao PÚBLICO (site, fichas de imóvel, montra do consultor) —
 * nunca "Administração"/"Super Admin"/"Coordenação". Usa o alias escolhido
 * pelo próprio (publicTitle) quando definido; senão cai num rótulo genérico
 * para papéis não-comerciais, ou no papel comercial normal para os restantes.
 */
export function publicRoleLabel(agent: Pick<Agent, "roleKey" | "role" | "publicTitle">): string {
  if (agent.publicTitle?.trim()) return agent.publicTitle.trim();
  const isAdminish =
    agent.roleKey === "admin" || agent.roleKey === "superadmin" || agent.roleKey === "coordenador" ||
    /admin|coorden/i.test(agent.role ?? "");
  if (isAdminish) return "Consultor HousePro";
  return agent.roleKey ? ROLE_LABEL[agent.roleKey] : agent.role || "Consultor";
}

export function isSuperadmin(agent?: Pick<Agent, "roleKey" | "role" | "extraRoles">): boolean {
  return agentRoleKeys(agent).includes("superadmin") || agent?.role === "superadmin";
}

/** Pode gerir/supervisionar (coordenação e acima). Considera papel principal + adicionais. */
export function isStaff(agent?: Pick<Agent, "roleKey" | "role" | "extraRoles">): boolean {
  const roles = agentRoleKeys(agent);
  return roles.some((r) => r === "superadmin" || r === "admin" || r === "diretor" || r === "coordenador") || agent?.role === "admin";
}

/** Gestão de marca/rede (agências): direção e acima. Coordenação não gere a rede. */
export function isBrandAdmin(agent?: Pick<Agent, "roleKey" | "role" | "extraRoles">): boolean {
  const roles = agentRoleKeys(agent);
  return roles.some((r) => r === "superadmin" || r === "admin" || r === "diretor") || agent?.role === "admin";
}
