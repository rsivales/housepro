import { randomBytes } from "crypto";

import { createAdminClient, hasServiceRole } from "@/lib/supabase/admin";
import type { LegalDocType, LegalPartyRole, LegalStatus } from "@/lib/data/legalflow";

export interface LegalProcessParty {
  id: string;
  role: LegalPartyRole;
  name: string;
  email: string | null;
  nrOrdem: string | null;
  hasAccessLink: boolean;
}

export interface LegalProcessSummary {
  id: string;
  dealId: string;
  ref: string;
  title: string;
  address: string;
  docType: LegalDocType;
  status: LegalStatus;
  parties: LegalProcessParty[];
  createdAt: string;
}

/**
 * Garante que o negócio (ao entrar em CPCV) tem um processo jurídico real —
 * idempotente (chamar outra vez não duplica). Semeia os participantes a
 * partir dos dados já conhecidos do negócio; o advogado fica por convidar
 * (acesso externo, por processo — ver inviteLawyerToProcess). Best-effort,
 * nunca deve travar o avanço de fase do negócio.
 */
export async function ensureLegalProcessForDeal(dealId: string): Promise<string | null> {
  if (!hasServiceRole()) return null;
  const sb = createAdminClient();

  const { data: existing } = await sb
    .from("legal_processes")
    .select("id")
    .eq("deal_id", dealId)
    .maybeSingle();
  if (existing?.id) return String(existing.id);

  const { data: deal } = await sb
    .from("deals")
    .select("id, property_id, buyer_name, buyer_contact_id, seller_name, angariador_id, consultor_comprador_id")
    .eq("id", dealId)
    .maybeSingle();
  if (!deal) return null;

  let ref = `CPCV-${new Date().getFullYear()}-${dealId.slice(0, 6).toUpperCase()}`;
  let ownerEmail: string | null = null;
  if (deal.property_id) {
    const { data: property } = await sb
      .from("properties")
      .select("reference, owner_email")
      .eq("id", deal.property_id)
      .maybeSingle();
    if (property?.reference) ref = String(property.reference);
    ownerEmail = property?.owner_email ? String(property.owner_email) : null;
  }

  const { data: created, error } = await sb
    .from("legal_processes")
    .insert({ deal_id: dealId, ref, doc_type: "cpcv", status: "normal" })
    .select("id")
    .maybeSingle();
  if (error || !created) return null;
  const processId = String(created.id);

  const parties: { role: LegalPartyRole; name: string; email: string | null }[] = [];

  const consultantId = deal.consultor_comprador_id ?? deal.angariador_id;
  if (consultantId) {
    const { data: agent } = await sb.from("profiles").select("name, email").eq("id", consultantId).maybeSingle();
    if (agent?.name) parties.push({ role: "consultor", name: String(agent.name), email: agent.email ? String(agent.email) : null });
  }
  if (deal.buyer_name) {
    let buyerEmail: string | null = null;
    if (deal.buyer_contact_id) {
      const { data: buyer } = await sb.from("contacts").select("email").eq("id", deal.buyer_contact_id).maybeSingle();
      buyerEmail = buyer?.email ? String(buyer.email) : null;
    }
    parties.push({ role: "comprador", name: String(deal.buyer_name), email: buyerEmail });
  }
  if (deal.seller_name) {
    parties.push({ role: "vendedor", name: String(deal.seller_name), email: ownerEmail });
  }
  if (parties.length) {
    await sb.from("legal_process_parties").insert(parties.map((p) => ({ process_id: processId, ...p })));
  }
  return processId;
}

/** Lista os processos jurídicos reais (para o dashboard interno do LegalFlow). */
export async function listLegalProcesses(): Promise<LegalProcessSummary[]> {
  if (!hasServiceRole()) return [];
  const sb = createAdminClient();
  const { data: processes } = await sb
    .from("legal_processes")
    .select("id, deal_id, ref, doc_type, status, created_at")
    .order("created_at", { ascending: false })
    .limit(50);
  if (!processes?.length) return [];

  const ids = processes.map((p) => String(p.id));
  const { data: dealRows } = await sb
    .from("deals")
    .select("id, property_id")
    .in("id", processes.map((p) => String(p.deal_id)));
  const propertyIdByDeal = new Map((dealRows ?? []).map((d) => [String(d.id), d.property_id ? String(d.property_id) : null]));
  const propertyIds = [...new Set([...propertyIdByDeal.values()].filter(Boolean))] as string[];
  const { data: propertyRows } = propertyIds.length
    ? await sb.from("properties").select("id, title, address").in("id", propertyIds)
    : { data: [] as { id: string; title: string | null; address: string | null }[] };
  const propertyById = new Map((propertyRows ?? []).map((p) => [String(p.id), p]));

  const { data: partyRows } = await sb
    .from("legal_process_parties")
    .select("id, process_id, role, name, email, nr_ordem, access_token")
    .in("process_id", ids);
  const partiesByProcess = new Map<string, LegalProcessParty[]>();
  for (const row of partyRows ?? []) {
    const pid = String(row.process_id);
    const list = partiesByProcess.get(pid) ?? [];
    list.push({
      id: String(row.id),
      role: row.role as LegalPartyRole,
      name: String(row.name ?? ""),
      email: row.email ? String(row.email) : null,
      nrOrdem: row.nr_ordem ? String(row.nr_ordem) : null,
      hasAccessLink: Boolean(row.access_token),
    });
    partiesByProcess.set(pid, list);
  }

  return processes.map((p) => {
    const dealId = String(p.deal_id);
    const propertyId = propertyIdByDeal.get(dealId) ?? null;
    const property = propertyId ? propertyById.get(propertyId) : undefined;
    return {
      id: String(p.id),
      dealId,
      ref: String(p.ref),
      title: String(property?.title ?? ""),
      address: String(property?.address ?? ""),
      docType: p.doc_type as LegalDocType,
      status: p.status as LegalStatus,
      parties: partiesByProcess.get(String(p.id)) ?? [],
      createdAt: String(p.created_at),
    };
  });
}

/** Processo jurídico (com partes) por id — para o detalhe interno. */
export async function getLegalProcessById(id: string): Promise<LegalProcessSummary | null> {
  const all = await listLegalProcesses();
  return all.find((p) => p.id === id) ?? null;
}

/**
 * Convida um advogado/solicitador para UM processo, por acesso externo
 * (token) — nunca pelo login interno da equipa. Devolve o link a partilhar.
 */
export async function inviteLawyerToProcess(
  processId: string,
  input: { name: string; email?: string; nrOrdem: string },
): Promise<{ token: string } | { error: string }> {
  if (!hasServiceRole()) return { error: "not_configured" };
  if (!input.name.trim() || !input.nrOrdem.trim()) return { error: "bad_request" };
  const sb = createAdminClient();
  const { data: process } = await sb.from("legal_processes").select("id").eq("id", processId).maybeSingle();
  if (!process) return { error: "not_found" };

  const token = randomBytes(24).toString("base64url");
  const { error } = await sb.from("legal_process_parties").insert({
    process_id: processId,
    role: "advogado",
    name: input.name.trim(),
    email: input.email?.trim() || null,
    nr_ordem: input.nrOrdem.trim(),
    access_token: token,
  });
  if (error) return { error: error.message };
  return { token };
}

export interface LegalProcessPortal {
  party: { name: string; role: LegalPartyRole; nrOrdem: string | null };
  process: LegalProcessSummary;
}

/** Dados (só leitura) do acesso externo do advogado/solicitador, pelo token. */
export async function getLegalProcessPortalByToken(token: string): Promise<LegalProcessPortal | null> {
  if (!hasServiceRole() || !token) return null;
  const sb = createAdminClient();
  const { data: party } = await sb
    .from("legal_process_parties")
    .select("process_id, name, role, nr_ordem")
    .eq("access_token", token)
    .maybeSingle();
  if (!party) return null;
  const process = await getLegalProcessById(String(party.process_id));
  if (!process) return null;
  return {
    party: { name: String(party.name), role: party.role as LegalPartyRole, nrOrdem: party.nr_ordem ? String(party.nr_ordem) : null },
    process,
  };
}
