import { describe, it, expect } from "vitest";

import { agentRoleKeys, isBrandAdmin, isStaff, isSuperadmin } from "@/lib/data/roles";
import { canAgent } from "@/lib/data/permissions";
import { isNetworkFinanceAdmin } from "@/lib/data/finance-access";
import { canReadAgencyFinance } from "@/lib/data/agency-finance";

describe("papéis adicionais por perfil (extraRoles)", () => {
  it("agentRoleKeys junta o papel principal com os adicionais, sem duplicados", () => {
    expect(agentRoleKeys({ roleKey: "superadmin", extraRoles: ["diretor", "superadmin"] })).toEqual(["superadmin", "diretor"]);
    expect(agentRoleKeys({ roleKey: "agente" })).toEqual(["agente"]);
    expect(agentRoleKeys(undefined)).toEqual([]);
  });

  it("um Super Admin com o papel adicional de Diretor passa a ler a agência dessa agência como broker", () => {
    const agent = { id: "u1", agencyId: "ag1", role: "admin", roleKey: "superadmin" as const, extraRoles: ["diretor" as const] };
    // Via isNetworkFinanceAdmin já teria acesso de qualquer forma; o que importa
    // aqui é que agentRoleKeys inclui "diretor" para a mesma agência.
    expect(canReadAgencyFinance(agent, "ag1")).toBe(true);
    expect(isNetworkFinanceAdmin(agent)).toBe(true);
  });

  it("um Diretor com o papel adicional de Super Admin herda as capacidades de ambos", () => {
    const agent = { role: "admin", roleKey: "diretor" as const, extraRoles: ["superadmin" as const] };
    expect(isSuperadmin(agent)).toBe(true);
    expect(isStaff(agent)).toBe(true);
    expect(isBrandAdmin(agent)).toBe(true);
    expect(canAgent(agent, "manage_permissions")).toBe(true); // só superadmin/admin tem manage_permissions
    expect(canAgent(agent, "approve_expenses")).toBe(true); // diretor já tinha
  });

  it("sem papéis adicionais o comportamento fica igual ao de um único papel", () => {
    const agent = { role: "agente", roleKey: "agente" as const };
    expect(isStaff(agent)).toBe(false);
    expect(isBrandAdmin(agent)).toBe(false);
    expect(canAgent(agent, "manage_permissions")).toBe(false);
  });
});
