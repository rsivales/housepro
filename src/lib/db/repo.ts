import { operationalLead } from "@/lib/leads/identity";
import {commissionCycles} from "@/lib/db/commission-cycles";
import { leadAccessScope } from "@/lib/data/lead-access";
import { isCommercialAgent } from "@/lib/data/agent-directory";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient, hasServiceRole } from "@/lib/supabase/admin";
import {
  availableProperties,
  properties as allMockProperties,
  propertiesByAgent as mockByAgent,
  propertiesByAgency as mockByAgency,
  soldByAgency as mockSoldByAgency,
  similarProperties as mockSimilar,
  propertyById as mockById,
  agencies as baseAgencies,
  agentsByAgency as mockAgentsByAgency,
  agents as mockAgents,
} from "@/lib/data/mock";
import { leadsByOwner } from "@/lib/data/leads";
import type { Lead } from "@/lib/data/leads";
import { DEFAULT_CONCELHOS_CONFIG, type ConcelhosConfig } from "@/lib/data/concelhos";
import type { AuditEntry } from "@/lib/data/audit";
import { SEVERITY, type QualityEvent, type QualitySeverity, type QualityCategory } from "@/lib/data/quality";
import type { Agency, Agent, Property } from "@/lib/data/types";
import { DEFAULT_PROPERTY_HUB, mergePropertyHub, type PropertyHubConfig } from "@/lib/data/property-hub";

/**
 * Data-access layer. Reads from Supabase when configured, otherwise falls back
 * to the in-memory mock — so the app runs everywhere and pages migrate to the
 * database transparently as the rest of M2 lands.
 */

type Row = Record<string, unknown>;

const AGENT_COLS =
  "id, name, role, role_key, own_ami, agency, agency_id, code, whatsapp, email, photo_url, banner_url, accent, public_title";

function mapAgent(a: Row | null | undefined): Agent | undefined {
  if (!a) return undefined;
  return {
    id: String(a.id ?? ""),
    name: String(a.name ?? ""),
    role: String(a.role ?? "agente"),
    roleKey: (a.role_key as Agent["roleKey"]) ?? undefined,
    ownAMI: (a.own_ami as boolean | null) ?? undefined,
    agency: String(a.agency ?? ""),
    agencyId: String(a.agency_id ?? ""),
    code: (a.code as number | null) ?? undefined,
    whatsapp: String(a.whatsapp ?? ""),
    email: (a.email as string | null) ?? undefined,
    publicTitle: (a.public_title as string | null) ?? undefined,
    accent: String(a.accent ?? "var(--brand)"),
    photo: (a.photo_url as string) ?? undefined,
    banner: (a.banner_url as string) ?? undefined,
  };
}

const AGENCY_COLS =
  "id, name, slug, region, code, reference_city_code, suspended, services, show_active, show_sold, show_reserved, news, description, photos, prizes, ami_license, ami_expires, nipc, cae, legal_email, docs";

function mapAgencyRow(r: Row): Agency {
  return {
    id: String(r.id ?? ""),
    name: String(r.name ?? ""),
    slug: String(r.slug ?? ""),
    region: String(r.region ?? ""),
    code: (r.code as number | null) ?? undefined,
    referenceCityCode: (r.reference_city_code as number | null) ?? undefined,
    suspended: Boolean(r.suspended),
    services: (r.services as string[] | null) ?? [],
    showActive: r.show_active !== false,
    showSold: r.show_sold !== false,
    showReserved: r.show_reserved !== false,
    news: (r.news as Agency["news"]) ?? [],
    description: (r.description as string | null) ?? undefined,
    photos: (r.photos as string[] | null) ?? [],
    prizes: (r.prizes as Agency["prizes"]) ?? [],
    amiLicense: (r.ami_license as string | null) ?? undefined,
    amiExpires: (r.ami_expires as string | null) ?? undefined,
    nipc: (r.nipc as string | null) ?? undefined,
    cae: (r.cae as string | null) ?? undefined,
    legalEmail: (r.legal_email as string | null) ?? undefined,
    docs: (r.docs as Agency["docs"]) ?? {},
  };
}

async function readPrivatePropertyAddress(propertyId: string): Promise<Pick<Property, "streetName" | "streetNumber" | "postalCode">> {
  if (!hasServiceRole()) return {};
  const { data, error } = await createAdminClient()
    .from("property_addresses")
    .select("street_name,street_number,postal_code")
    .eq("property_id", propertyId)
    .maybeSingle();
  if (error || !data) return {};
  return {
    streetName: (data.street_name as string | null) ?? undefined,
    streetNumber: (data.street_number as string | null) ?? undefined,
    postalCode: (data.postal_code as string | null) ?? undefined,
  };
}

function mapRow(r: Row): Property {
  return {
    id: String(r.id),
    slug: (r.slug as string) ?? undefined,
    reference: String(r.reference ?? ""),
    legacyReference: (r.legacy_reference as string | null) ?? undefined,
    referenceAliases: Array.isArray(r.reference_aliases) ? r.reference_aliases as string[] : [],
    title: String(r.title ?? ""),
    operation: (r.operation as Property["operation"]) ?? "venda",
    acceptsExchange: Boolean(r.accepts_exchange),
    businessType: (r.business_type as string) ?? undefined,
    type: (r.type as Property["type"]) ?? "Apartamento",
    typology: (r.typology as string | null) ?? null,
    price: Number(r.price ?? 0),
    priceVisible: r.price_visible != null ? Boolean(r.price_visible) : undefined,
    locationPrivacy: (r.location_privacy as Property["locationPrivacy"]) ?? undefined,
    area: Number(r.area ?? 0),
    beds: Number(r.beds ?? 0),
    baths: Number(r.baths ?? 0),
    parish: String(r.parish ?? ""),
    municipality: String(r.municipality ?? ""),
    district: (r.district as string) ?? undefined,
    isDevelopment: r.is_development != null ? Boolean(r.is_development) : undefined,
    developmentName: (r.development_name as string) ?? undefined,
    unitLabel: (r.unit_label as string) ?? undefined,
    developmentStage: (r.development_stage as Property["developmentStage"]) ?? undefined,
    developmentUnits: r.development_units != null ? Number(r.development_units) : undefined,
    developmentBrochureUrl: (r.development_brochure_url as string) ?? undefined,
    isSignature: r.is_signature != null ? Boolean(r.is_signature) : undefined,
    signatureStatus: r.signature_status as Property["signatureStatus"],
    signatureOrder: r.signature_order != null ? Number(r.signature_order) : undefined,
    signatureHeroUrl: r.signature_hero_url as string | undefined,
    signatureEditorialTitle: r.signature_editorial_title as string | undefined,
    signatureEditorialIntro: r.signature_editorial_intro as string | undefined,
    signatureAttributes: Array.isArray(r.signature_attributes) ? r.signature_attributes as string[] : undefined,
    signatureCollection: r.signature_collection as string | undefined,
    signatureVisibility: r.signature_visibility as Property["signatureVisibility"],
    signaturePriceVisible: r.signature_price_visible != null ? Boolean(r.signature_price_visible) : undefined,
    signatureFeatured: r.signature_featured != null ? Boolean(r.signature_featured) : undefined,
    energy: (r.energy as Property["energy"]) ?? "C",
    status: (r.status as Property["status"]) ?? null,
    image: String(r.cover_url ?? ""),
    gallery: Array.isArray(r.gallery) && r.gallery.length ? (r.gallery as string[]) : undefined,
    galleryMeta: Array.isArray(r.gallery_meta) && r.gallery_meta.length ? (r.gallery_meta as Property["galleryMeta"]) : undefined,
    videoUrl: (r.video_url as string) ?? undefined,
    tourUrl: (r.tour_url as string) ?? undefined,
    beforeAfter: Array.isArray(r.before_after)
      ? (r.before_after as Property["beforeAfter"])
      : undefined,
    shortDescription: (r.short_description as string) ?? undefined,
    description: (r.description as string) ?? undefined,
    seoDescription: (r.seo_description as string) ?? undefined,
    keywords: (r.keywords as string) ?? undefined,
    areaUtil: r.area_util != null ? Number(r.area_util) : undefined,
    areaDependente: r.area_dependente != null ? Number(r.area_dependente) : undefined,
    landArea: r.land_area != null ? Number(r.land_area) : undefined,
    garage: r.garage != null ? Boolean(r.garage) : undefined,
    elevator: r.elevator != null ? Boolean(r.elevator) : undefined,
    accessible: r.accessible != null ? Boolean(r.accessible) : undefined,
    orientation: Array.isArray(r.orientation) ? r.orientation as string[] : undefined,
    conservation: (r.conservation as string) ?? undefined,
    rented: r.rented == null ? undefined : Boolean(r.rented),
    hasTenant: r.has_tenant == null ? undefined : Boolean(r.has_tenant),
    floorLabel: (r.floor_label as string) ?? undefined,
    blockLabel: (r.block_label as string) ?? undefined,
    lotLabel: (r.lot_label as string) ?? undefined,
    doorLabel: (r.door_label as string) ?? undefined,
    urbanizationName: (r.urbanization_name as string) ?? undefined,
    bankOwned: r.bank_owned == null ? undefined : Boolean(r.bank_owned),
    wheelchairAccess: r.wheelchair_access == null ? undefined : Boolean(r.wheelchair_access),
    rampAccess: r.ramp_access == null ? undefined : Boolean(r.ramp_access),
    heatingType: (r.heating_type as Property["heatingType"]) ?? undefined,
    view: (r.view_type as string) ?? undefined,
    amenities: Array.isArray(r.amenities) ? (r.amenities as string[]) : undefined,
    neighborhoodNotes: (r.neighborhood_notes as string) ?? undefined,
    constructionYear: r.construction_year != null ? Number(r.construction_year) : undefined,
    lat: r.latitude != null ? Number(r.latitude) : undefined,
    lng: r.longitude != null ? Number(r.longitude) : undefined,
    commissionType: (r.commission_type as "percent" | "fixed") ?? undefined,
    commissionPct: r.commission_pct != null ? Number(r.commission_pct) : undefined,
    commissionFixed: r.commission_fixed != null ? Number(r.commission_fixed) : undefined,
    commissionJustification: (r.commission_justification as string) ?? undefined,
    documents: Array.isArray(r.document_kinds) ? (r.document_kinds as string[]) : undefined,
    documentsMeta: Array.isArray(r.documents_meta) ? (r.documents_meta as Property["documentsMeta"]) : undefined,
    plans: Array.isArray(r.plans) ? (r.plans as string[]) : undefined,
    sellerType: (r.seller_type as "particular" | "empresa") ?? undefined,
    cmiExclusive: r.cmi_exclusive != null ? Boolean(r.cmi_exclusive) : undefined,
    cmiRenewable: r.cmi_renewable != null ? Boolean(r.cmi_renewable) : undefined,
    cmiStart: (r.cmi_start as string) ?? undefined,
    cmiMonths: r.cmi_months != null ? Number(r.cmi_months) : undefined,
    energyCertExpiry: (r.energy_cert_expiry as string) ?? undefined,
    developmentTypologies: (r.development_typologies as string) ?? undefined,
    developmentPriceFrom: r.development_price_from != null ? Number(r.development_price_from) : undefined,
    developmentDelivery: (r.development_delivery as string) ?? undefined,
    expenses: Array.isArray(r.expenses) ? (r.expenses as Property["expenses"]) : undefined,
    ownerName: (r.owner_name as string) ?? undefined,
    ownerPhone: (r.owner_phone as string) ?? undefined,
    ownerEmail: (r.owner_email as string) ?? undefined,
    ownerNif: (r.owner_nif as string) ?? undefined,
    tags: Array.isArray(r.tags) ? (r.tags as string[]) : undefined,
    hasPlaca: r.has_placa != null ? Boolean(r.has_placa) : undefined,
    hasKeys: r.has_keys != null ? Boolean(r.has_keys) : undefined,
    listingState: (r.listing_state as Property["listingState"]) ?? undefined,
    offMarket: r.off_market != null ? Boolean(r.off_market) : undefined,
    licenseEndorsed: r.license_endorsed != null ? Boolean(r.license_endorsed) : undefined,
    approval: (r.approval as Property["approval"]) ?? undefined,
    submittedAt: (r.submitted_at as string) ?? undefined,
    agent: mapAgent((r.agent ?? r.profiles) as Row | null | undefined),
    agentId: String(r.agent_id ?? ""),
    coAgentIds: Array.isArray(r.co_agent_ids) ? (r.co_agent_ids as string[]) : undefined,
    interest: r.interest != null ? Number(r.interest) : undefined,
    listedAt: (r.listed_at as string) ?? undefined,
    soldAt: (r.sold_at as string) ?? undefined,
    cpcvAt: (r.cpcv_at as string) ?? undefined,
  };
}

export async function listPropertiesByAgent(agentId: string): Promise<Property[]> {
  if (!isSupabaseConfigured()) return mockByAgent(agentId);

  const supabase = await createClient();
  const { data } = await supabase
    .from("properties")
    .select(`*, agent:profiles!agent_id(${AGENT_COLS})`)
    .eq("agent_id", agentId)
    .neq("status", "vendido")
    .neq("status", "arrendado")
    .order("listed_at", { ascending: false });
  return (data ?? []).map(mapRow);
}

export async function getPropertyById(id: string): Promise<Property | null> {
  if (!isSupabaseConfigured()) return mockById(id) ?? null;

  const supabase = await createClient();
  const { data } = await supabase
    .from("properties")
    .select(`*, agent:profiles!agent_id(${AGENT_COLS})`)
    .eq("id", id)
    .single();
  // Public records keep their existing fast path. Private drafts also respect
  // delegated portfolio roles instead of the legacy all-staff read policy.
  if (data && data.approval === "aprovado" && data.listing_state === "activo" && !data.off_market) {
    const property = mapRow(data);
    if (property.locationPrivacy === "exact") Object.assign(property, await readPrivatePropertyAddress(id));
    return property;
  }
  if (!hasServiceRole()) return null;
  const { getSession } = await import("@/lib/supabase/auth");
  const session = await getSession();
  if (!session || session.demo) return null;
  const admin = createAdminClient();
  const {data: allowed,error: accessError}=await admin.rpc("portfolio_allowed",{p_actor:session.agent.id,p_property:id,p_kind:"read"});
  if(accessError || allowed!==true) return null;
  let row = data;
  if(!row){const result=await admin.from("properties").select(`*, agent:profiles!agent_id(${AGENT_COLS})`).eq("id",id).maybeSingle();if(result.error)return null;row=result.data;}
  if(!row)return null;
  const property=mapRow(row);
  Object.assign(property, await readPrivatePropertyAddress(id));
  const {data: mayEdit}=await admin.rpc("portfolio_allowed",{p_actor:session.agent.id,p_property:id,p_kind:"edit"});
  if(mayEdit!==true){
    delete property.ownerName;delete property.ownerPhone;delete property.ownerEmail;delete property.ownerNif;delete property.documentsMeta;
    delete property.commissionPct;delete property.commissionFixed;delete property.commissionJustification;delete property.commissionApprovedBy;delete property.commissionSplit;
  }
  return property;
}

/** Vários imóveis pelo id, de uma vez — ex.: lista de favoritos do cliente. */
export async function getPropertiesByIds(ids: string[]): Promise<Property[]> {
  if (ids.length === 0) return [];
  if (!isSupabaseConfigured()) return ids.map((id) => mockById(id)).filter((p): p is Property => Boolean(p));

  const supabase = await createClient();
  const { data } = await supabase
    .from("properties")
    .select(`*, agent:profiles!agent_id(${AGENT_COLS})`)
    .in("id", ids);
  return (data ?? []).map(mapRow);
}

export async function listProperties(includeCompleted = false): Promise<Property[]> {
  if (!isSupabaseConfigured()) return includeCompleted ? allMockProperties.filter((p) => (p.approval == null || p.approval === "aprovado") && !p.offMarket && (p.listingState ?? "activo") === "activo") : availableProperties;

  const supabase = await createClient();
  let query = supabase
    .from("properties")
    .select(`*, agent:profiles!agent_id(${AGENT_COLS})`)
    .eq("approval", "aprovado")
    .eq("listing_state", "activo")
    .eq("off_market", false)
    .order("listed_at", { ascending: false });
  if (!includeCompleted) query = query.or("status.is.null,status.not.in.(vendido,arrendado)");
  const { data } = await query;
  return (data ?? []).map(mapRow);
}

/**
 * TODOS os imóveis não vendidos, independentemente de aprovação/publicação —
 * uso exclusivo de páginas de administração (ex.: prontidão para exportação
 * nos portais), onde a equipa precisa de ver precisamente os que ainda NÃO
 * estão prontos. Usa service_role (a RLS pública só deixa ver os aprovados/
 * ativos/próprios); a página que chama isto já está protegida a
 * coordenação+ no layout de /admin.
 */
export async function listAllPropertiesAdmin(): Promise<Property[]> {
  if (!isSupabaseConfigured()) return allMockProperties.filter((p) => p.status !== "vendido");
  if (!hasServiceRole()) return listProperties();

  const admin = createAdminClient();
  const { data } = await admin
    .from("properties")
    .select(`*, agent:profiles!agent_id(${AGENT_COLS})`)
    .neq("status", "vendido")
    .neq("status", "arrendado")
    .order("listed_at", { ascending: false });
  return (data ?? []).map(mapRow);
}

/** Empreendimentos novos (obra nova) publicados — categoria própria da montra. */
export async function listDevelopments(): Promise<Property[]> {
  if (!isSupabaseConfigured()) {
    return availableProperties.filter((p) => p.isDevelopment);
  }

  const supabase = await createClient();
  const { data } = await supabase
    .from("properties")
    .select(`*, agent:profiles!agent_id(${AGENT_COLS})`)
    .eq("is_development", true)
    .neq("status", "vendido")
    .neq("status", "arrendado")
    .eq("approval", "aprovado")
    .eq("listing_state", "activo")
    .eq("off_market", false)
    .order("listed_at", { ascending: false });
  return (data ?? []).map(mapRow);
}

/** Coleção pública, editorialmente aprovada, de imóveis portugueses Signature. */
export async function listSignatureProperties(): Promise<Property[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = await createClient();
  const { data } = await supabase.from("properties").select(`*, agent:profiles!agent_id(${AGENT_COLS})`)
    .eq("is_signature", true).eq("signature_status", "approved").eq("signature_visibility", "public")
    .eq("approval", "aprovado").eq("listing_state", "activo").eq("off_market", false)
    .order("signature_order", { ascending: true, nullsFirst: false });
  return (data ?? []).map(mapRow);
}

export async function getSignaturePropertyBySlug(slug: string): Promise<Property | null> {
  const rows = await listSignatureProperties();
  return rows.find((p) => p.id === slug || p.reference === slug || p.referenceAliases?.includes(slug) || p.slug === slug) ?? null;
}

export async function listPropertiesByAgency(agencyId: string): Promise<Property[]> {
  if (!isSupabaseConfigured()) return mockByAgency(agencyId);

  const supabase = await createClient();
  const { data } = await supabase
    .from("properties")
    .select(`*, agent:profiles!agent_id!inner(${AGENT_COLS})`)
    .eq("agent.agency_id", agencyId)
    .neq("status", "vendido")
    .neq("status", "arrendado")
    .eq("approval", "aprovado")
    .eq("listing_state", "activo")
    .eq("off_market", false)
    .order("listed_at", { ascending: false });
  return (data ?? []).map(mapRow);
}

export async function listSoldByAgency(agencyId: string): Promise<Property[]> {
  if (!isSupabaseConfigured()) return mockSoldByAgency(agencyId);

  const supabase = await createClient();
  const { data } = await supabase
    .from("properties")
    .select(`*, agent:profiles!agent_id!inner(${AGENT_COLS})`)
    .eq("agent.agency_id", agencyId)
    .in("status", ["vendido", "arrendado"])
    .eq("approval", "aprovado")
    .eq("listing_state", "activo")
    .eq("off_market", false)
    .order("sold_at", { ascending: false });
  return (data ?? []).map(mapRow);
}

export async function listSimilarProperties(
  property: Property,
  limit = 3
): Promise<Property[]> {
  if (!isSupabaseConfigured()) return mockSimilar(property, limit);

  const supabase = await createClient();
  const { data } = await supabase
    .from("properties")
    .select(`*, agent:profiles!agent_id(${AGENT_COLS})`)
    .neq("id", property.id)
    .neq("status", "vendido")
    .neq("status", "arrendado")
    .eq("approval", "aprovado")
    .eq("listing_state", "activo")
    .eq("off_market", false)
    .eq("municipality", property.municipality)
    .limit(limit);
  return (data ?? []).map(mapRow);
}

// --- Afilhados / rede de padrinhado ----------------------------------------

import type { AfilhadoNode } from "@/lib/data/afilhados";
import { demoAfilhados, uplineOf } from "@/lib/data/afilhados";
import { maxOverrideDepth } from "@/lib/commission/split";

export interface Notification {
  id: string;
  type: string;
  title: string;
  body?: string;
  amount?: number;
  href?: string;
  read: boolean;
  createdAt: string;
}

/** Árvore de afilhados enraizada no consultor `rootId`. Lê de Supabase quando
 *  configurado (via profiles.sponsor_id); caso contrário devolve a demo. */
export async function getAfilhadosTree(
  rootId: string,
  rootName = "Você (eu)"
): Promise<AfilhadoNode> {
  if (!isSupabaseConfigured()) return demoAfilhados;

  const supabase = await createClient();
  const { data } = await supabase
    .from("profiles")
    .select("id, name, whatsapp, sponsor_id, monthly_gross, created_at, network_active");
  const rows = (data ?? []) as Row[];
  const cycles=new Map((await commissionCycles(rows.map(r=>String(r.id)))).map(c=>[c.agentId,c]));

  // Filhos por padrinho.
  const childrenOf = new Map<string, Row[]>();
  for (const r of rows) {
    const sid = r.sponsor_id ? String(r.sponsor_id) : null;
    if (!sid) continue;
    (childrenOf.get(sid) ?? childrenOf.set(sid, []).get(sid)!).push(r);
  }

  const maxDepth = maxOverrideDepth();
  const build = (r: Row | undefined, id: string, name: string, depth: number): AfilhadoNode => {
    const gross = cycles.get(id)?.gross ?? 0;
    const kids = depth < maxDepth ? childrenOf.get(id) ?? [] : [];
    return {
      id,
      name,
      contact: "",
      joinedAt: String(r?.created_at ?? new Date().toISOString()),
      active: gross > 0,
      inactive: r?.network_active === false,
      monthlyGross: gross,
      children: kids.map((k) => build(k, String(k.id), String(k.name ?? "Consultor"), depth + 1)),
    };
  };

  const rootRow = rows.find((r) => String(r.id) === rootId);
  return build(rootRow, rootId, rootName, 0);
}

/** Cadeia de padrinhos (upline) de um consultor, do direto para cima. */
export async function getUplineChain(
  producerId: string
): Promise<{ id: string; name: string }[]> {
  const depth = maxOverrideDepth();
  if (!isSupabaseConfigured()) {
    return uplineOf(demoAfilhados, producerId).slice(0, depth);
  }
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select("id, name, sponsor_id");
  const byId = new Map((data ?? []).map((r: Row) => [String(r.id), r]));
  const chain: { id: string; name: string }[] = [];
  let cur = byId.get(producerId);
  while (cur && cur.sponsor_id && chain.length < depth) {
    const p = byId.get(String(cur.sponsor_id));
    if (!p) break;
    chain.push({ id: String(p.id), name: String(p.name ?? "Consultor") });
    cur = p;
  }
  return chain;
}

/** Faturação acumulada do mês/ciclo do consultor (0 em modo demo). */
export async function getMonthlyGross(agentId: string): Promise<number> {
 if(!isSupabaseConfigured())return 0;
 return (await commissionCycles([agentId]))[0]?.gross??0;
}

/** Vínculo do agente: tem empresa própria VALIDADA (escalão +10 pontos)? */
export async function getAgentCompanyValidated(agentId: string): Promise<boolean> {
  if (!isSupabaseConfigured()) return true; // demo assume validada
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("profiles")
      .select("company_validated")
      .eq("id", agentId)
      .single();
    return Boolean(data?.company_validated);
  } catch {
    return false;
  }
}

/** Credita comissão bruta ao mês do consultor (base do override). */
export async function addMonthlyGross(agentId: string, gross: number): Promise<void> {
  if (!isSupabaseConfigured()) return;
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("profiles")
      .select("monthly_gross")
      .eq("id", agentId)
      .single();
    const current = Number(data?.monthly_gross ?? 0);
    await supabase.from("profiles").update({ monthly_gross: current + gross }).eq("id", agentId);
  } catch {
    /* best-effort */
  }
}

/** Insere notificações (best-effort). */
export async function insertNotifications(
  rows: { userId: string; type: string; title: string; body?: string; amount?: number; href?: string }[]
): Promise<void> {
  if (!isSupabaseConfigured() || rows.length === 0) return;
  try {
    const supabase = await createClient();
    await supabase.from("notifications").insert(
      rows.map((r) => ({
        user_id: r.userId,
        type: r.type,
        title: r.title,
        body: r.body ?? null,
        amount: r.amount ?? null,
        href: r.href ?? null,
      }))
    );
  } catch {
    /* best-effort */
  }
}

/** Marca notificações do consultor como lidas (RLS garante que só as suas).
 *  Sem `ids`, marca todas as não lidas — usado por "marcar todas como lidas". */
export async function markNotificationsRead(userId: string, ids?: string[]): Promise<void> {
  if (!isSupabaseConfigured()) return;
  // The session-scoped client may be subject to RLS that silently updates zero rows.
  // The authenticated API supplies the user ID; the admin query is strictly scoped to it.
  const supabase = createAdminClient();
  let q = supabase.from("notifications").update({ read: true }).eq("user_id", userId);
  q = ids ? q.in("id", ids) : q.eq("read", false);
  const { error } = await q;
  if (error) throw new Error("notifications_update_failed");
}

/** Notificações do consultor (mais recentes primeiro). */
export async function listNotifications(userId: string, limit = 20, page = 0, unreadOnly = false): Promise<Notification[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = await createClient();
  let query = supabase
    .from("notifications")
    .select("*")
    .eq("user_id", userId)
    .is("dismissed_at", null)
    .order("created_at", { ascending: false })
    .range(page * limit, (page + 1) * limit - 1);
  if (unreadOnly) query = query.eq("read", false);
  const { data } = await query;
  return (data ?? []).map((r: Row) => ({
    id: String(r.id),
    type: String(r.type ?? "info"),
    title: String(r.title ?? ""),
    body: (r.body as string) ?? undefined,
    amount: r.amount != null ? Number(r.amount) : undefined,
    href: r.type === "qualidade" && /contacto/i.test(String(r.title)) && ["/app", "/app/qualidade", "/app/crm"].includes(String(r.href)) ? "/app/leads" : (r.href as string) ?? undefined,
    read: Boolean(r.read),
    createdAt: String(r.created_at ?? new Date().toISOString()),
  }));
}

/** Mapa de artes dos prémios (nome→URL), lido do Supabase (server). */
export async function getPrizeArt(): Promise<Record<string, string>> {
  if (!isSupabaseConfigured()) return {};
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("site_settings")
      .select("value")
      .eq("key", "prizeArt")
      .maybeSingle();
    return (data?.value as Record<string, string>) ?? {};
  } catch {
    return {};
  }
}

/** Configuração da secção "Concelhos mais procurados" (site_settings). */
export async function getConcelhosConfig(): Promise<ConcelhosConfig> {
  if (!isSupabaseConfigured()) return DEFAULT_CONCELHOS_CONFIG;
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("site_settings")
      .select("value")
      .eq("key", "concelhos")
      .maybeSingle();
    const v = data?.value as Partial<ConcelhosConfig> | undefined;
    return { ...DEFAULT_CONCELHOS_CONFIG, ...(v ?? {}), photos: v?.photos ?? {} };
  } catch {
    return DEFAULT_CONCELHOS_CONFIG;
  }
}

export async function getPropertyHubConfig(): Promise<PropertyHubConfig> {
  if (!isSupabaseConfigured()) return DEFAULT_PROPERTY_HUB;
  try {
    const supabase = await createClient();
    const { data } = await supabase.from("site_settings").select("value").eq("key", "hp_propertyhub").maybeSingle();
    return mergePropertyHub(data?.value as PropertyHubConfig | undefined);
  } catch { return DEFAULT_PROPERTY_HUB; }
}

/** Configuração do advogado (honorários/serviços/pagamento) — site_settings. */
export async function getLawyerConfig(): Promise<import("@/lib/data/legalflow").LawyerConfig> {
  const { DEFAULT_LAWYER_CONFIG } = await import("@/lib/data/legalflow");
  if (!isSupabaseConfigured()) return DEFAULT_LAWYER_CONFIG;
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("site_settings")
      .select("value")
      .eq("key", "lawyer")
      .maybeSingle();
    const v = data?.value as Partial<import("@/lib/data/legalflow").LawyerConfig> | undefined;
    if (!v) return DEFAULT_LAWYER_CONFIG;
    return {
      services: Array.isArray(v.services) ? v.services : DEFAULT_LAWYER_CONFIG.services,
      methods: Array.isArray(v.methods) ? v.methods : DEFAULT_LAWYER_CONFIG.methods,
      note: v.note ?? DEFAULT_LAWYER_CONFIG.note,
    };
  } catch {
    return DEFAULT_LAWYER_CONFIG;
  }
}

/** Frases de campanha/datas especiais geridas na administração (site_settings). */
export async function getQuotesConfig(): Promise<import("@/lib/data/quotes").DailyQuote[]> {
  if (!isSupabaseConfigured()) return [];
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("site_settings")
      .select("value")
      .eq("key", "quotes")
      .maybeSingle();
    const v = data?.value as { extra?: import("@/lib/data/quotes").DailyQuote[] } | undefined;
    return Array.isArray(v?.extra) ? v!.extra : [];
  } catch {
    return [];
  }
}

/** Histórico de rastreio de um imóvel (quem alterou o quê e quando). */
export async function listPropertyAudit(propertyId: string): Promise<AuditEntry[]> {
  if (!isSupabaseConfigured()) return [];
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("property_audit")
      .select("*")
      .eq("property_id", propertyId)
      .order("created_at", { ascending: false });
    return (data ?? []).map((r: Row) => ({
      id: String(r.id),
      propertyId: String(r.property_id ?? propertyId),
      propertyRef: (r.property_ref as string) ?? undefined,
      contactName: (r.contact_name as string) ?? undefined,
      location: (r.location as string) ?? undefined,
      actorId: String(r.actor_id ?? ""),
      actorName: String(r.actor_name ?? "—"),
      actorRole: (r.actor_role as string) ?? undefined,
      action: String(r.action ?? "editou"),
      changes: (r.changes as AuditEntry["changes"]) ?? undefined,
      at: String(r.created_at ?? new Date().toISOString()),
    }));
  } catch {
    return [];
  }
}

/**
 * Agências — fonte ÚNICA de verdade: a tabela real `agencies` (a mesma que
 * profiles.agency_id referencia). Antes existia um sistema paralelo, em
 * site_settings, com ids DIFERENTES dos reais ("algarve" vs. o UUID
 * verdadeiro) — por isso a página pública de uma agência nunca mostrava os
 * imóveis/equipa reais dela. Ver migration_agencies_real.sql.
 */
export async function listAgenciesReal(opts: { includeHidden?: boolean } = {}): Promise<Agency[]> {
  if (!isSupabaseConfigured()) return baseAgencies;
  const supabase = await createClient();
  let query = supabase.from("agencies").select(AGENCY_COLS).order("name");
  if (!opts.includeHidden) query = query.eq("suspended", false);
  const { data } = await query;
  return (data ?? []).map(mapAgencyRow);
}

/** Agência por slug (site público). */
export async function getAgencyBySlug(slug: string): Promise<Agency | undefined> {
  if (!isSupabaseConfigured()) return baseAgencies.find((a) => a.slug === slug);
  const supabase = await createClient();
  const { data } = await supabase.from("agencies").select(AGENCY_COLS).eq("slug", slug).maybeSingle();
  return data ? mapAgencyRow(data) : undefined;
}

/** Agência por id. */
export async function getAgencyById(id: string): Promise<Agency | undefined> {
  if (!isSupabaseConfigured()) return baseAgencies.find((a) => a.id === id);
  const supabase = await createClient();
  const { data } = await supabase.from("agencies").select(AGENCY_COLS).eq("id", id).maybeSingle();
  return data ? mapAgencyRow(data) : undefined;
}

/** Equipa ativa de uma agência (para a montra pública — broker, coordenação
 *  e consultores em atividade; suspensos ficam de fora). */
export async function listActiveAgentsByAgency(agencyId: string): Promise<Agent[]> {
  if (!isSupabaseConfigured()) return mockAgentsByAgency(agencyId);
  const supabase = await createClient();
  const { data } = await supabase
    .from("profiles")
    .select(AGENT_COLS)
    .eq("agency_id", agencyId)
    .eq("active", true)
    .order("role_key");
  return (data ?? []).map(mapAgent).filter((a): a is Agent => Boolean(a)).filter(isCommercialAgent);
}

/** Real active commercial profiles for operational selectors. System-only
 *  administrators stay in account management, not in client referrals. */
export async function listAgentsReal(): Promise<Agent[]> {
  if (!isSupabaseConfigured()) return mockAgents.filter((a) => a.roleKey !== "advogado" && a.roleKey !== "superadmin");
  const sb = await createClient();
  const { data, error } = await sb.from("profiles").select(AGENT_COLS).eq("active", true).order("name");
  if (error) throw new Error("Não foi possível carregar os consultores reais.");
  const agencies = await listAgenciesReal();
  const byId = new Map(agencies.map((a) => [a.id, a]));
  return (data ?? []).map(mapAgent).filter((a): a is Agent => Boolean(a))
    .filter(isCommercialAgent)
    .map((a) => ({ ...a, agency: byId.get(a.agencyId)?.name ?? a.agency }));
}

export async function listReferralsReal(agentId: string): Promise<import("@/lib/data/referrals").Referral[]> {
  if (!isSupabaseConfigured()) return [];
  const sb = await createClient();
  const { data, error } = await sb.from("referrals")
    .select("*, origin:profiles!from_id(name), destination:profiles!to_id(name), agency:agencies!agency_id(name), property:properties!property_id(reference,title)")
    .or(`from_id.eq.${agentId},to_id.eq.${agentId}`).order("created_at", { ascending: false });
  if (error) throw new Error("Não foi possível carregar as referências reais.");
  return (data ?? []).map((r) => ({
    id: String(r.id), type: r.type, fromId: r.from_id ?? "cliente", fromName: r.origin?.name ?? "Cliente",
    toId: r.to_id ?? undefined, toName: r.destination?.name ?? undefined,
    agencyId: r.agency_id ?? undefined, agencyName: r.agency?.name ?? undefined,
    propertyId: r.property_id ?? undefined, propertyRef: r.property?.reference, propertyTitle: r.property?.title,
    clientName: r.client_name, clientContact: r.client_contact, sharePct: Number(r.share_pct),
    proposedBy: r.proposed_by ?? "origem", note: r.note ?? undefined, status: r.status, createdAt: r.created_at,
  }));
}

/** Perfil público de um consultor/agente real (para a página /consultor/[id]
 *  e para atribuição/notificação de leads — NUNCA usar os dados de exemplo
 *  de @/lib/data/mock diretamente num caminho de produção). */
export async function getAgentPublicById(id: string): Promise<Agent | undefined> {
  if (!isSupabaseConfigured()) return mockAgents.find((a) => a.id === id);
  const supabase = await createClient();
  const { data } = await supabase.from("profiles").select(AGENT_COLS).eq("id", id).eq("active", true).maybeSingle();
  const agent = mapAgent(data ?? undefined);
  return agent && isCommercialAgent(agent) ? agent : undefined;
}

/** Dono de reserva para leads públicas sem consultor resolvido (sem `?ref`
 *  válido) — evita leads "no limbo" com owner_id vazio que nunca aparecem a
 *  ninguém no Helix. Mesmo critério já usado em signature/lead e
 *  project-interest: superadmin/admin/diretor ativo mais antigo. */
export async function getFallbackOwner(): Promise<Agent | undefined> {
  if (!isSupabaseConfigured()) return undefined;
  const supabase = await createClient();
  const { data } = await supabase
    .from("profiles")
    .select(AGENT_COLS)
    .in("role_key", ["superadmin", "admin", "diretor"])
    .eq("active", true)
    .or("role_key.neq.superadmin,public_title.not.is.null")
    .limit(1)
    .maybeSingle();
  return mapAgent(data ?? undefined);
}

/** O advogado da equipa (papel não-comercial único) — usado pelo LegalFlow
 *  para saber a quem notificar um novo pedido jurídico. */
export async function getLawyerAgent(): Promise<Agent | undefined> {
  if (!isSupabaseConfigured()) return mockAgents.find((a) => a.roleKey === "advogado");
  const supabase = await createClient();
  const { data } = await supabase
    .from("profiles")
    .select(AGENT_COLS)
    .eq("role_key", "advogado")
    .eq("active", true)
    .limit(1)
    .maybeSingle();
  return mapAgent(data ?? undefined);
}

/** Conteúdos geríveis da homepage (banners, histórias, vagas, imagens). */
export async function getSiteContent(): Promise<{
  banners?: unknown; stories?: unknown; vacancies?: unknown; newsimg?: unknown; homerule?: unknown;
}> {
  if (!isSupabaseConfigured()) return {};
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("site_settings")
      .select("key, value")
      .in("key", ["hp_banners", "hp_stories", "hp_vacancies", "hp_newsimg", "hp_homerule"]);
    const map = Object.fromEntries((data ?? []).map((r) => [r.key, r.value]));
    return {
      banners: map["hp_banners"],
      stories: map["hp_stories"],
      vacancies: map["hp_vacancies"],
      newsimg: map["hp_newsimg"],
      homerule: map["hp_homerule"],
    };
  } catch {
    return {};
  }
}


// --- Qualidade -------------------------------------------------------------

/** Insere uma infração PROPOSTA (best-effort), evitando duplicar a mesma
 *  ocorrência (mesmo agente + negócio + categoria ainda por decidir). Devolve
 *  true se criou uma nova (para o chamador notificar). */
export async function insertQualityInfraction(input: {
  agentId: string;
  severity: QualitySeverity;
  category: QualityCategory;
  reason: string;
  dealRef?: string;
  createdBy?: string;
}): Promise<boolean> {
  if (!isSupabaseConfigured()) return true; // demo: assume criada
  const sev = SEVERITY[input.severity] ?? SEVERITY.leve;
  try {
    const supabase = await createClient();
    if (input.dealRef) {
      const { data: dup } = await supabase
        .from("quality_events")
        .select("id")
        .eq("agent_id", input.agentId)
        .eq("deal_ref", input.dealRef)
        .eq("category", input.category)
        .in("status", ["proposta", "contestada"])
        .limit(1);
      if (dup && dup.length > 0) return false; // já sinalizada
    }
    await supabase.from("quality_events").insert({
      kind: "infracao",
      agent_id: input.agentId,
      category: input.category,
      severity: input.severity,
      points: -sev.points,
      amount: sev.amount,
      reason: input.reason,
      status: "proposta",
      deal_ref: input.dealRef ?? null,
      created_by: input.createdBy ?? null,
    });
    return true;
  } catch {
    return false;
  }
}

/** Eventos de qualidade (méritos + infrações) de um consultor. Vazio em demo,
 *  para a página cair no livro-razão de exemplo. */
export async function listQualityEvents(agentId: string): Promise<QualityEvent[]> {
  if (!isSupabaseConfigured()) return [];
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("quality_events")
      .select("*")
      .eq("agent_id", agentId)
      .order("created_at", { ascending: false });
    return (data ?? []).map((r: Row) => ({
      id: String(r.id),
      kind: (r.kind as QualityEvent["kind"]) ?? "infracao",
      agentId: String(r.agent_id ?? agentId),
      category: (r.category as QualityEvent["category"]) ?? undefined,
      severity: (r.severity as QualityEvent["severity"]) ?? undefined,
      points: Number(r.points ?? 0),
      amount: Number(r.amount ?? 0),
      reason: String(r.reason ?? ""),
      status: (r.status as QualityEvent["status"]) ?? undefined,
      origin: (r.origin as QualityEvent["origin"]) ?? undefined,
      submittedBy: (r.submitted_by as string) ?? undefined,
      contestNote: (r.contest_note as string) ?? undefined,
      reassignedTo: (r.reassigned_to as string) ?? undefined,
      residualPct: r.residual_pct != null ? Number(r.residual_pct) : undefined,
      createdAt: String(r.created_at ?? new Date().toISOString()),
    }));
  } catch {
    return [];
  }
}

/** Regista um reparo (best-effort) evitando duplicar por negócio/contacto. */
export async function insertQualityReparo(input: {
  agentId: string;
  category: string;
  reason: string;
  dealRef?: string;
  status?: string;
  origin?: string;
  reassignedTo?: string;
  residualPct?: number;
  createdBy?: string;
}): Promise<boolean> {
  if (!isSupabaseConfigured()) return true; // demo: assume criado
  try {
    const supabase = await createClient();
    if (input.dealRef) {
      const { data: dup } = await supabase
        .from("quality_events")
        .select("id")
        .eq("agent_id", input.agentId)
        .eq("deal_ref", input.dealRef)
        .eq("category", input.category)
        .in("status", ["pendente", "ativo"])
        .limit(1);
      if (dup && dup.length > 0) return false;
    }
    await supabase.from("quality_events").insert({
      kind: "reparo",
      agent_id: input.agentId,
      category: input.category,
      points: 0,
      amount: 0,
      reason: input.reason,
      status: input.status ?? "ativo",
      origin: input.origin ?? "manual",
      deal_ref: input.dealRef ?? null,
      reassigned_to: input.reassignedTo ?? null,
      residual_pct: input.residualPct ?? null,
      created_by: input.createdBy ?? null,
    });
    return true;
  } catch {
    return false;
  }
}

/** Fecha o reparo de abandono de um contacto marcando a reatribuição. */
export async function resolveContactReparo(
  agentId: string,
  dealRef: string,
  toAgentId: string,
  residualPct: number
): Promise<void> {
  if (!isSupabaseConfigured()) return;
  try {
    const supabase = await createClient();
    await supabase
      .from("quality_events")
      .update({ status: "resolvido", reassigned_to: toAgentId, residual_pct: residualPct })
      .eq("agent_id", agentId)
      .eq("deal_ref", dealRef)
      .eq("category", "abandono")
      .eq("status", "ativo");
  } catch {
    /* best-effort */
  }
}

/** Reatribui o dono de uma lead (best-effort). */
export async function reassignLeadOwner(leadId: string, toAgentId: string): Promise<void> {
  if (!isSupabaseConfigured()) return;
  try {
    const supabase = await createClient();
    await supabase.from("leads").update({ owner_id: toAgentId }).eq("id", leadId);
  } catch {
    /* best-effort */
  }
}

// --- Leads -----------------------------------------------------------------

export interface NewLead extends Partial<Omit<Lead, "id" | "status" | "createdAt">> {
  /** Dono comercial da lead. */
  ownerId: string;
  name: string;
  contact: string;
  intent: Lead["intent"];
}

/** Regista uma lead. Grava no Supabase quando configurado; caso contrário
 *  devolve-a (modo demo) para o fluxo poder ser testado ponta a ponta. */
export async function createLead(input: NewLead): Promise<Lead> {
  if (!isSupabaseConfigured()) return {
    id: `l-${Date.now()}`, status: "novo", source: input.source ?? "site",
    createdAt: new Date().toISOString(), ...input,
  };
  if (!hasServiceRole()) throw new Error("lead_intake_not_configured");
  // This is a write-only public intake. Never widen anonymous SELECT policies.
  const sb = createAdminClient();
  const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
  const requested = input.assignedAgentId || input.ownerId;
  let owner: { id: string; agency_id: string | null } | null = null;
  if (uuid.test(requested)) {
    const result = await sb.from("profiles").select("id,agency_id").eq("id", requested).eq("active", true).maybeSingle();
    owner = result.data;
  }
  if (!owner) {
    const { data: agency } = await sb.from("agencies").select("id").eq("slug", "housepro").maybeSingle();
    if (!agency) throw new Error("lead_agency_unavailable");
    const { data: staff } = await sb.from("profiles").select("id,agency_id")
      .eq("agency_id", agency.id).eq("active", true)
      .in("role_key", ["diretor", "admin", "superadmin", "coordenador"])
      .order("created_at").limit(1).maybeSingle();
    owner = staff;
  }
  if (!owner) throw new Error("lead_owner_unavailable");
  const { data, error } = await sb.from("leads").insert({
    property_id: input.propertyId ?? null, owner_id: owner.id,
    assigned_agent_id: owner.id, agency_id: owner.agency_id,
    referrer_id: requested === owner.id && input.referrerId === owner.id ? owner.id : null,
    name: input.name, contact: input.contact, email: input.email ?? null,
    message: input.message ?? null, intent: input.intent, source: input.source ?? "site",
    sub_source: input.subSource ?? null, page_url: input.pageUrl ?? null,
    referrer_url: input.referrerUrl ?? null, utm: input.utm ?? null,
    contact_preference: input.contactPreference ?? null, best_time: input.bestTime ?? null,
    marketing_consent: input.marketingConsent ?? false, email_status: input.emailStatus ?? null,
    form_version: input.formVersion ?? null, fiscal_year: input.fiscalYear ?? null,
    pipeline: input.pipeline ?? null, stage: input.stage ?? 0,
    qualification: input.qualification ?? "novo", unassigned: false,
    zone: input.zone ?? null, budget: input.budget ?? null, consent: input.consent ?? null,
    preferred_at: input.preferredAt ?? null,
  }).select("*").single();
  if (error || !data) throw new Error("lead_persist_failed");
  return mapLeadRow(data);
}

export async function listLeadsByAgent(agentId: string): Promise<Lead[]> {
  if (!isSupabaseConfigured()) return leadsByOwner(agentId);

  const supabase = await createClient();
  const { data } = await supabase
    .from("leads")
    .select("*, property:properties!property_id(cover_url,reference)")
    .eq("owner_id", agentId)
    .order("created_at", { ascending: false });
  return (data ?? []).filter(operationalLead).map(mapLeadRow);
}

/** Leads do consultor atribuídas diretamente a uma lista de email (envio em massa). */
export async function listLeadsByEmailList(agentId: string, emailListId: string): Promise<Lead[]> {
  if (!isSupabaseConfigured()) return [];
  const supabase = await createClient();
  const { data } = await supabase
    .from("leads")
    .select("*")
    .eq("owner_id", agentId)
    .eq("email_list_id", emailListId);
  return (data ?? []).map(mapLeadRow);
}

/** Mapeia uma linha da tabela `leads` para o modelo Lead (inclui campos Meta). */
function mapLeadRow(r: Row): Lead {
  const propJoin = (Array.isArray(r.property) ? r.property[0] : r.property) as
    | { cover_url?: string; reference?: string }
    | undefined;
  return {
    id: String(r.id),
    crmArchivedAt: (r.crm_archived_at as string) ?? undefined,
    propertyId: (r.property_id as string) ?? undefined,
    propertyRef: (r.property_ref as string) ?? propJoin?.reference ?? undefined,
    propertyImage: propJoin?.cover_url || undefined,
    ownerId: String(r.owner_id ?? ""),
    referrerId: (r.referrer_id as string) ?? undefined,
    name: String(r.name ?? ""),
    contact: String(r.contact ?? ""),
    email: (r.email as string) ?? undefined,
    intent: (r.intent as Lead["intent"]) ?? "mensagem",
    message: (r.message as string) ?? undefined,
    preferredAt: (r.preferred_at as string) ?? undefined,
    source: (r.source as Lead["source"]) ?? "site",
    status: (r.status as Lead["status"]) ?? "novo",
    createdAt: String(r.created_at ?? new Date().toISOString()),
    coOwnerIds: (r.co_owner_ids as string[]) ?? [],
    contactedAt: (r.contacted_at as string) ?? undefined,
    contactedBy: (r.contacted_by as string) ?? undefined,
    subSource: (r.sub_source as string) ?? undefined,
    formVersion: (r.form_version as string) ?? undefined,
    fiscalYear: r.fiscal_year != null ? Number(r.fiscal_year) : undefined,
    emailStatus: (r.email_status as string) ?? undefined,
    bestTime: (r.best_time as string) ?? undefined,
    contactPreference: (r.contact_preference as Lead["contactPreference"]) ?? undefined,
    pageUrl: (r.page_url as string) ?? undefined,
    campaignId: (r.campaign_id as string) ?? undefined,
    formId: (r.form_id as string) ?? undefined,
    commercialOriginId: (r.commercial_origin_id as string) ?? undefined,
    assignedAgentId: (r.assigned_agent_id as string) ?? undefined,
    assignedTeamId: (r.assigned_team_id as string) ?? undefined,
    pipeline: (r.pipeline as string) ?? undefined,
    stage: r.stage != null ? Number(r.stage) : undefined,
    qualification: (r.qualification as Lead["qualification"]) ?? undefined,
    score: r.score != null ? Number(r.score) : undefined,
    unassigned: r.unassigned != null ? Boolean(r.unassigned) : undefined,
    zone: (r.zone as string) ?? undefined,
    budget: (r.budget as string) ?? undefined,
    creditStatus: (r.credit_status as Lead["creditStatus"]) ?? undefined,
    emailListId: (r.email_list_id as string) ?? undefined,
    language: (r.language as string) ?? undefined,
    specialty: (r.specialty as string) ?? undefined,
    offeredTo: Array.isArray(r.offered_to) ? (r.offered_to as string[]) : undefined,
    externalId: (r.external_id as string) ?? undefined,
    consent: (r.consent as Lead["consent"]) ?? undefined,
  };
}

// --- Módulo Meta CRM -------------------------------------------------------

import {
  demoMetaConnection,
  demoCampaigns,
  demoLeadForms,
  demoAssignmentRules,
  fieldMappingForForm,
  type MetaConnection,
  type Campaign,
  type LeadForm,
  type FieldMapping,
  type AssignmentRule,
  type LeadActivity,
  type LeadAnswer,
} from "@/lib/data/meta";
import {
  metaLeadsByAgent,
  unassignedMetaLeads,
  allMetaLeads,
} from "@/lib/data/leads";

/** Ligação Meta ativa (ou a de demonstração). */
export async function getMetaConnection(): Promise<MetaConnection> {
  if (!isSupabaseConfigured()) return demoMetaConnection;
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("meta_connections")
      .select("*")
      .order("created_at", { ascending: false })
      .limit(1)
      .maybeSingle();
    if (!data) return { ...demoMetaConnection, status: "desligada" };
    return {
      id: String(data.id),
      pageId: String(data.page_id ?? ""),
      pageName: (data.page_name as string) ?? undefined,
      igId: (data.ig_id as string) ?? undefined,
      igName: (data.ig_name as string) ?? undefined,
      tokenRef: (data.token_ref as string) ?? undefined,
      scopes: Array.isArray(data.scopes) ? (data.scopes as string[]) : [],
      status: (data.status as MetaConnection["status"]) ?? "desligada",
      connectedAt: (data.connected_at as string) ?? undefined,
    };
  } catch {
    return { ...demoMetaConnection, status: "erro" };
  }
}

/** Campanhas (todas — gestão). */
export async function listCampaigns(): Promise<Campaign[]> {
  if (!isSupabaseConfigured()) return demoCampaigns;
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("campaigns")
      .select("*")
      .order("created_at", { ascending: false });
    return (data ?? []).map((r: Row) => ({
      id: String(r.id),
      name: String(r.name ?? ""),
      type: (r.type as Campaign["type"]) ?? "OTHER",
      ownerType: (r.owner_type as Campaign["ownerType"]) ?? "AGENCY",
      ownerId: String(r.owner_id ?? ""),
      responsibleId: (r.responsible_id as string) ?? undefined,
      objective: (r.objective as string) ?? undefined,
      metaCampaignId: (r.meta_campaign_id as string) ?? undefined,
      status: (r.status as Campaign["status"]) ?? "rascunho",
      createdAt: String(r.created_at ?? new Date().toISOString()),
    }));
  } catch {
    return demoCampaigns;
  }
}

/** Formulários Meta (todos, ou de uma campanha). */
export async function listLeadForms(campaignId?: string): Promise<LeadForm[]> {
  if (!isSupabaseConfigured()) {
    return campaignId
      ? demoLeadForms.filter((f) => f.campaignId === campaignId)
      : demoLeadForms;
  }
  try {
    const supabase = await createClient();
    let q = supabase.from("lead_forms").select("*, lead_form_questions(*)");
    if (campaignId) q = q.eq("campaign_id", campaignId);
    const { data } = await q.order("created_at", { ascending: false });
    return (data ?? []).map((r: Row) => ({
      id: String(r.id),
      metaFormId: String(r.meta_form_id ?? ""),
      name: String(r.name ?? ""),
      campaignId: (r.campaign_id as string) ?? undefined,
      createdAt: String(r.created_at ?? new Date().toISOString()),
      questions: Array.isArray(r.lead_form_questions)
        ? (r.lead_form_questions as Row[])
            .map((q2) => ({
              key: String(q2.key ?? ""),
              label: String(q2.label ?? ""),
              type: (q2.type as LeadForm["questions"][number]["type"]) ?? "text",
              options: Array.isArray(q2.options) ? (q2.options as string[]) : undefined,
            }))
        : [],
    }));
  } catch {
    return demoLeadForms;
  }
}

/** Formulário Meta pelo ID do formulário NO META (vem no evento do webhook). */
export async function getLeadFormByMetaFormId(metaFormId: string): Promise<LeadForm | undefined> {
  const forms = await listLeadForms();
  return forms.find((f) => f.metaFormId === metaFormId);
}

/** Regista um formulário Meta (o ID de formulário dado no Gestor de Anúncios,
 *  em Publicação → Biblioteca de formulários) e as suas perguntas — para o
 *  webhook passar a reconhecer as leads que chegam desse formulário. */
export async function createLeadForm(input: {
  metaFormId: string;
  name: string;
  campaignId?: string;
  questions: LeadForm["questions"];
}): Promise<LeadForm> {
  const form: LeadForm = {
    id: `form-${Date.now()}`,
    metaFormId: input.metaFormId,
    name: input.name,
    campaignId: input.campaignId,
    questions: input.questions,
    createdAt: new Date().toISOString(),
  };
  if (!isSupabaseConfigured()) return form;
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("lead_forms")
      .insert({
        meta_form_id: input.metaFormId,
        name: input.name,
        campaign_id: input.campaignId ?? null,
      })
      .select("id")
      .single();
    const id = data ? String(data.id) : form.id;
    if (input.questions.length) {
      await supabase.from("lead_form_questions").insert(
        input.questions.map((q) => ({
          form_id: id,
          key: q.key,
          label: q.label,
          type: q.type,
          options: q.options ?? null,
        }))
      );
    }
    return { ...form, id };
  } catch {
    return form;
  }
}

/** Mapeamento pergunta→campo de um formulário. */
export async function getFieldMapping(formId: string): Promise<FieldMapping | undefined> {
  if (!isSupabaseConfigured()) return fieldMappingForForm(formId);
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("field_mappings")
      .select("*")
      .eq("form_id", formId);
    if (!data || data.length === 0) return fieldMappingForForm(formId);
    return {
      formId,
      map: data.map((r: Row) => ({
        questionKey: String(r.question_key ?? ""),
        leadField: (r.lead_field as FieldMapping["map"][number]["leadField"]) ?? "custom",
        note: (r.note as string) ?? undefined,
      })),
    };
  } catch {
    return fieldMappingForForm(formId);
  }
}

/** Regras de atribuição (todas, ou de uma campanha). */
export async function listAssignmentRules(campaignId?: string): Promise<AssignmentRule[]> {
  if (!isSupabaseConfigured()) {
    return campaignId
      ? demoAssignmentRules.filter((r) => r.campaignId === campaignId)
      : demoAssignmentRules;
  }
  try {
    const supabase = await createClient();
    let q = supabase.from("assignment_rules").select("*");
    if (campaignId) q = q.eq("campaign_id", campaignId);
    const { data } = await q.order("created_at", { ascending: false });
    return (data ?? []).map((r: Row) => ({
      id: String(r.id),
      campaignId: String(r.campaign_id ?? ""),
      strategy: (r.strategy as AssignmentRule["strategy"]) ?? "unassigned",
      agentId: (r.agent_id as string) ?? undefined,
      teamId: (r.team_id as string) ?? undefined,
      pool: Array.isArray(r.pool) ? (r.pool as string[]) : undefined,
      rrIndex: r.rr_index != null ? Number(r.rr_index) : undefined,
      weights: (r.weights as Record<string, number>) ?? undefined,
      zoneMap: (r.zone_map as Record<string, string>) ?? undefined,
      budgetMap: (r.budget_map as Record<string, string>) ?? undefined,
      languageMap: (r.language_map as Record<string, string>) ?? undefined,
      specialtyMap: (r.specialty_map as Record<string, string>) ?? undefined,
      substituteId: (r.substitute_id as string) ?? undefined,
      fallbackId: (r.fallback_id as string) ?? undefined,
      dailyLimit: r.daily_limit != null ? Number(r.daily_limit) : undefined,
      acceptanceDeadlineH: r.acceptance_deadline_h != null ? Number(r.acceptance_deadline_h) : undefined,
      notifyManagerId: (r.notify_manager_id as string) ?? undefined,
      active: r.active != null ? Boolean(r.active) : true,
      createdAt: String(r.created_at ?? new Date().toISOString()),
    }));
  } catch {
    return demoAssignmentRules;
  }
}

/** Leads Meta do agente (responsável atual OU origem comercial). */
export async function listMetaLeadsByAgent(agentId: string): Promise<Lead[]> {
  if (!isSupabaseConfigured()) return metaLeadsByAgent(agentId);
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("leads")
      .select("*")
      .not("campaign_id", "is", null)
      .or(`assigned_agent_id.eq.${agentId},commercial_origin_id.eq.${agentId}`)
      .order("created_at", { ascending: false });
    return (data ?? []).filter(operationalLead).map(mapLeadRow);
  } catch {
    return metaLeadsByAgent(agentId);
  }
}

/** Leads Meta sem responsável (inbox). */
export async function listUnassignedMetaLeads(): Promise<Lead[]> {
  if (!isSupabaseConfigured()) return unassignedMetaLeads();
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("leads")
      .select("*")
      .not("campaign_id", "is", null)
      .eq("unassigned", true)
      .order("created_at", { ascending: false });
    return (data ?? []).filter(operationalLead).map(mapLeadRow);
  } catch {
    return unassignedMetaLeads();
  }
}

/** Todas as leads Meta (gestão/relatórios), opcionalmente por pipeline. */
export async function listAllMetaLeads(pipeline?: string): Promise<Lead[]> {
  if (!isSupabaseConfigured()) return allMetaLeads(pipeline);
  try {
    const supabase = await createClient();
    let q = supabase.from("leads").select("*").not("campaign_id", "is", null);
    if (pipeline) q = q.eq("pipeline", pipeline);
    const { data } = await q.order("created_at", { ascending: false });
    return (data ?? []).filter(operationalLead).map(mapLeadRow);
  } catch {
    return allMetaLeads(pipeline);
  }
}

/** Cria uma campanha. Grava no Supabase quando configurado; em demo devolve
 *  o objeto construído (para o fluxo ser testável ponta-a-ponta). */
export async function createCampaign(input: {
  name: string;
  type: Campaign["type"];
  ownerType: Campaign["ownerType"];
  ownerId: string;
  ownerName?: string;
  responsibleId?: string;
  responsibleName?: string;
  objective?: string;
  metaCampaignId?: string;
  status?: Campaign["status"];
  createdBy?: string;
}): Promise<Campaign> {
  const campaign: Campaign = {
    id: `cmp-${Date.now()}`,
    name: input.name,
    type: input.type,
    ownerType: input.ownerType,
    ownerId: input.ownerId,
    ownerName: input.ownerName,
    responsibleId: input.responsibleId,
    responsibleName: input.responsibleName,
    objective: input.objective,
    metaCampaignId: input.metaCampaignId,
    status: input.status ?? "rascunho",
    createdAt: new Date().toISOString(),
  };
  if (!isSupabaseConfigured()) return campaign;
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("campaigns")
      .insert({
        name: input.name,
        type: input.type,
        owner_type: input.ownerType,
        owner_id: input.ownerId,
        responsible_id: input.responsibleId ?? null,
        objective: input.objective ?? null,
        meta_campaign_id: input.metaCampaignId ?? null,
        status: input.status ?? "rascunho",
        created_by: input.createdBy ?? null,
      })
      .select("id")
      .single();
    return { ...campaign, id: data ? String(data.id) : campaign.id };
  } catch {
    return campaign;
  }
}

/** Cria/atualiza a regra de atribuição de uma campanha (uma ativa por campanha). */
export async function saveAssignmentRule(input: {
  campaignId: string;
  strategy: AssignmentRule["strategy"];
  agentId?: string;
  teamId?: string;
  pool?: string[];
  weights?: Record<string, number>;
  zoneMap?: Record<string, string>;
  budgetMap?: Record<string, string>;
  languageMap?: Record<string, string>;
  specialtyMap?: Record<string, string>;
  substituteId?: string;
  fallbackId?: string;
  dailyLimit?: number;
  acceptanceDeadlineH?: number;
  notifyManagerId?: string;
}): Promise<AssignmentRule> {
  const rule: AssignmentRule = {
    id: `rule-${Date.now()}`,
    campaignId: input.campaignId,
    strategy: input.strategy,
    agentId: input.agentId,
    teamId: input.teamId,
    pool: input.pool,
    weights: input.weights,
    zoneMap: input.zoneMap,
    budgetMap: input.budgetMap,
    languageMap: input.languageMap,
    specialtyMap: input.specialtyMap,
    substituteId: input.substituteId,
    fallbackId: input.fallbackId,
    dailyLimit: input.dailyLimit,
    acceptanceDeadlineH: input.acceptanceDeadlineH,
    notifyManagerId: input.notifyManagerId,
    active: true,
    createdAt: new Date().toISOString(),
  };
  if (!isSupabaseConfigured()) return rule;
  try {
    const supabase = await createClient();
    // uma regra ativa por campanha: desativa as anteriores.
    await supabase.from("assignment_rules").update({ active: false }).eq("campaign_id", input.campaignId);
    const { data } = await supabase
      .from("assignment_rules")
      .insert({
        campaign_id: input.campaignId,
        strategy: input.strategy,
        agent_id: input.agentId ?? null,
        team_id: input.teamId ?? null,
        pool: input.pool ?? null,
        weights: input.weights ?? null,
        zone_map: input.zoneMap ?? null,
        budget_map: input.budgetMap ?? null,
        language_map: input.languageMap ?? null,
        specialty_map: input.specialtyMap ?? null,
        substitute_id: input.substituteId ?? null,
        fallback_id: input.fallbackId ?? null,
        daily_limit: input.dailyLimit ?? null,
        acceptance_deadline_h: input.acceptanceDeadlineH ?? null,
        notify_manager_id: input.notifyManagerId ?? null,
        active: true,
      })
      .select("id")
      .single();
    return { ...rule, id: data ? String(data.id) : rule.id };
  } catch {
    return rule;
  }
}

/** Guarda o mapeamento pergunta→campo de um formulário (substitui o existente). */
export async function saveFieldMapping(
  formId: string,
  entries: FieldMapping["map"]
): Promise<boolean> {
  if (!isSupabaseConfigured()) return true; // demo: assume guardado
  try {
    const supabase = await createClient();
    await supabase.from("field_mappings").delete().eq("form_id", formId);
    if (entries.length) {
      await supabase.from("field_mappings").insert(
        entries.map((e) => ({
          form_id: formId,
          question_key: e.questionKey,
          lead_field: e.leadField,
          note: e.note ?? null,
        }))
      );
    }
    return true;
  } catch {
    return false;
  }
}

/** Regista uma entrada na linha do tempo de uma lead (best-effort). */
export async function addLeadActivity(input: {
  leadId: string;
  type: LeadActivity["type"];
  actorId?: string;
  actorName?: string;
  note?: string;
  from?: string;
  to?: string;
}): Promise<void> {
  if (!isSupabaseConfigured()) return;
  try {
    const supabase = await createClient();
    await supabase.from("lead_activities").insert({
      lead_id: input.leadId,
      type: input.type,
      actor_id: input.actorId ?? null,
      actor_name: input.actorName ?? null,
      note: input.note ?? null,
      from_val: input.from ?? null,
      to_val: input.to ?? null,
    });
  } catch {
    /* best-effort */
  }
}

/**
 * Recebe uma lead do Meta já normalizada e persiste-a (lead + respostas +
 * atividade "created"). Em modo demo devolve o objeto construído sem persistir,
 * para o fluxo ponta-a-ponta ser demonstrável sem Supabase nem Meta reais.
 */
export async function ingestMetaLead(input: {
  lead: Partial<Lead>;
  answers: Omit<LeadAnswer, "leadId">[];
}): Promise<Lead> {
  const now = new Date().toISOString();
  const lead: Lead = {
    id: `ml-${Date.now()}`,
    ownerId: "",
    name: "Sem nome",
    contact: "",
    intent: "mensagem",
    source: "facebook",
    status: "novo",
    createdAt: now,
    ...input.lead,
  };

  if (!isSupabaseConfigured()) return lead;

  try {
    const supabase = await createClient();

    // Idempotência: se já existe uma lead com o mesmo leadgen_id, devolve-a
    // (não duplica na reentrega de webhooks).
    if (lead.externalId) {
      const { data: dup } = await supabase
        .from("leads")
        .select("*")
        .eq("external_id", lead.externalId)
        .maybeSingle();
      if (dup) return mapLeadRow(dup as Row);
    }

    const { data } = await supabase
      .from("leads")
      .insert({
        name: lead.name,
        contact: lead.contact,
        email: lead.email ?? null,
        message: lead.message ?? null,
        intent: lead.intent,
        preferred_at: lead.preferredAt ?? null,
        source: lead.source,
        status: lead.status,
        property_id: lead.propertyId ?? null,
        property_ref: lead.propertyRef ?? null,
        owner_id: lead.ownerId || null,
        campaign_id: lead.campaignId ?? null,
        form_id: lead.formId ?? null,
        commercial_origin_id: lead.commercialOriginId || null,
        assigned_agent_id: lead.assignedAgentId ?? null,
        assigned_team_id: lead.assignedTeamId ?? null,
        pipeline: lead.pipeline ?? null,
        stage: lead.stage ?? 0,
        qualification: lead.qualification ?? "novo",
        score: lead.score ?? null,
        unassigned: lead.unassigned ?? true,
        zone: lead.zone ?? null,
        budget: lead.budget ?? null,
        language: lead.language ?? null,
        specialty: lead.specialty ?? null,
        offered_to: lead.offeredTo ?? null,
        external_id: lead.externalId ?? null,
        consent: lead.consent ?? null,
      })
      .select("id")
      .single();
    const id = data ? String(data.id) : lead.id;

    if (input.answers.length) {
      await supabase.from("lead_answers").insert(
        input.answers.map((a) => ({
          lead_id: id,
          question_key: a.questionKey,
          label: a.label ?? null,
          value: a.value,
          pii: a.pii ?? false,
        }))
      );
    }
    await supabase.from("lead_activities").insert({
      lead_id: id,
      type: "created",
      note: "Lead recebida via Meta Lead Ads.",
    });
    return { ...lead, id };
  } catch {
    return lead;
  }
}

/** Atribui (ou reatribui) uma lead ao agente responsável atual e regista. */
export async function assignLead(input: {
  leadId: string;
  agentId?: string;
  agentName?: string;
  teamId?: string;
  reassign?: boolean;
  note?: string;
  actorId?: string;
  actorName?: string;
}): Promise<boolean> {
  if (!isSupabaseConfigured()) return true; // demo: assume aplicado
  try {
    const supabase = await createClient();
    await supabase
      .from("leads")
      .update({
        assigned_agent_id: input.agentId ?? null,
        assigned_team_id: input.teamId ?? null,
        unassigned: false,
      })
      .eq("id", input.leadId);
    await supabase.from("lead_activities").insert({
      lead_id: input.leadId,
      type: input.reassign ? "reassigned" : "assigned",
      actor_id: input.actorId ?? null,
      actor_name: input.actorName ?? null,
      note: input.note ?? null,
      to_val: input.agentName ?? input.agentId ?? null,
    });
    return true;
  } catch {
    return false;
  }
}

/** Move uma lead de etapa no pipeline (Kanban) e regista (dual). */
export async function updateLeadStage(input: {
  leadId: string;
  stage: number;
  pipeline?: string;
  actor: Agent;
  actorName?: string;
}): Promise<boolean> {
  if (!isSupabaseConfigured()) return true; // demo: assume aplicado
  try {
    const supabase = createAdminClient();
    const patch: Record<string, unknown> = { stage: input.stage };
    if (input.pipeline) patch.pipeline = input.pipeline;
    const { data, error } = await supabase.from("leads").update(patch)
      .eq("id", input.leadId).or(leadAccessScope(input.actor)).select("id").maybeSingle();
    if (error || !data) return false;
    await supabase.from("lead_activities").insert({
      lead_id: input.leadId,
      type: "stage",
      actor_id: input.actor.id,
      actor_name: input.actorName ?? null,
      to_val: String(input.stage),
      note: input.pipeline ? `Pipeline: ${input.pipeline}` : null,
    });
    return true;
  } catch {
    return false;
  }
}

/** Qualifica/desqualifica uma lead e regista na linha do tempo (dual). */
export async function qualifyLead(input: {
  leadId: string;
  qualification: Lead["qualification"];
  score?: number;
  note?: string;
  actorId?: string;
  actorName?: string;
}): Promise<boolean> {
  if (!isSupabaseConfigured()) return true; // demo: assume aplicado
  try {
    const supabase = await createClient();
    const patch: Record<string, unknown> = { qualification: input.qualification };
    if (input.score != null) patch.score = input.score;
    await supabase.from("leads").update(patch).eq("id", input.leadId);
    await supabase.from("lead_activities").insert({
      lead_id: input.leadId,
      type: input.qualification === "desqualificado" ? "disqualified" : "qualified",
      actor_id: input.actorId ?? null,
      actor_name: input.actorName ?? null,
      note: input.note ?? null,
      to_val: input.qualification ?? null,
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * RGPD — anonimiza uma lead (direito ao apagamento): remove os dados pessoais
 * (nome, contacto, email, mensagem) e as respostas marcadas como PII, mantendo
 * a lead para estatística sem identificar o titular. Regista a operação.
 */
export async function anonymizeLead(input: {
  leadId: string;
  actorId?: string;
  actorName?: string;
}): Promise<boolean> {
  if (!isSupabaseConfigured()) return true; // demo: assume anonimizada
  try {
    const supabase = await createClient();
    await supabase
      .from("leads")
      .update({
        name: "[anonimizada]",
        contact: "",
        email: null,
        message: null,
        consent: null,
      })
      .eq("id", input.leadId);
    await supabase.from("lead_answers").delete().eq("lead_id", input.leadId).eq("pii", true);
    await supabase.from("lead_activities").insert({
      lead_id: input.leadId,
      type: "note",
      actor_id: input.actorId ?? null,
      actor_name: input.actorName ?? null,
      note: "Lead anonimizada (RGPD — direito ao apagamento).",
    });
    return true;
  } catch {
    return false;
  }
}

// --- Contactos, cronologia, tarefas e agenda (F2) --------------------------

import {
  contactsByOwner as demoContactsByOwner,
  contactById as demoContactById,
  demoContacts,
  activitiesForContact as demoActivitiesForContact,
  tasksByOwner as demoTasksByOwner,
  visitsByOwner as demoVisitsByOwner,
  buildTimeline,
  type Contact,
  type ContactActivity,
  type Task,
  type Visit,
} from "@/lib/data/contacts";

export function mapContact(r: Row): Contact {
  return {
    id: String(r.id),
    name: String(r.name ?? ""),
    phone: (r.phone as string) ?? undefined,
    email: (r.email as string) ?? undefined,
    type: (r.type as Contact["type"]) ?? "outro",
    ownerId: String(r.owner_id ?? ""),
    agencyId: (r.agency_id as string) ?? undefined,
    zone: (r.zone as string) ?? undefined,
    budget: (r.budget as string) ?? undefined,
    buyerProfile: (r.buyer_profile as Contact["buyerProfile"]) ?? undefined,
    language: (r.language as string) ?? undefined,
    tags: Array.isArray(r.tags) ? (r.tags as string[]) : undefined,
    source: (r.source as string) ?? undefined,
    consent: (r.consent as Contact["consent"]) ?? undefined,
    nif: (r.nif as string) ?? undefined,
    idDocument: (r.id_document as string) ?? undefined,
    address: (r.address as string) ?? undefined,
    birthDate: (r.birth_date as string) ?? undefined,
    authUserId: (r.auth_user_id as string) ?? undefined,
    originPropertyId: (r.origin_property_id as string) ?? undefined,
    originPropertyRef: (r.origin_property_ref as string) ?? undefined,
    createdAt: String(r.created_at ?? new Date().toISOString()),
    lastActivityAt: (r.last_activity_at as string) ?? undefined,
  };
}

function mapActivity(r: Row): ContactActivity {
  return {
    id: String(r.id),
    contactId: String(r.contact_id ?? ""),
    type: (r.type as ContactActivity["type"]) ?? "system",
    title: String(r.title ?? ""),
    body: (r.body as string) ?? undefined,
    actorId: (r.actor_id as string) ?? undefined,
    actorName: (r.actor_name as string) ?? undefined,
    direction: (r.direction as ContactActivity["direction"]) ?? undefined,
    leadId: (r.lead_id as string) ?? undefined,
    dealRef: (r.deal_ref as string) ?? undefined,
    propertyRef: (r.property_ref as string) ?? undefined,
    at: String(r.created_at ?? new Date().toISOString()),
  };
}

/** Contactos do consultor (mais recente atividade primeiro). */
export async function listContactsByOwner(ownerId: string): Promise<Contact[]> {
  if (!isSupabaseConfigured()) return demoContactsByOwner(ownerId);
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("contacts")
      .select("*")
      .eq("owner_id", ownerId)
      .order("updated_at", { ascending: false });
    return (data ?? []).map(mapContact);
  } catch {
    return demoContactsByOwner(ownerId);
  }
}

/** Todos os contactos de um dado tipo, de qualquer consultor — para staff
 *  conseguir ligar comprador/vendedor a um negócio sem depender de ter o
 *  contacto na sua própria carteira. */
export async function listAllContactsByType(type: Contact["type"]): Promise<Contact[]> {
  if (!isSupabaseConfigured()) return demoContacts.filter((c) => c.type === type);
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("contacts")
      .select("*")
      .eq("type", type)
      .order("updated_at", { ascending: false })
      .limit(500);
    return (data ?? []).map(mapContact);
  } catch {
    return [];
  }
}

/** Contacto por id. */
export async function getContact(id: string): Promise<Contact | undefined> {
  if (!isSupabaseConfigured()) return demoContactById(id);
  try {
    const supabase = await createClient();
    const { data } = await supabase.from("contacts").select("*").eq("id", id).maybeSingle();
    return data ? mapContact(data as Row) : undefined;
  } catch {
    return demoContactById(id);
  }
}

/** Cria um contacto (dual). Em demo devolve o objeto construído.
 *  Antes de criar, verifica se já existe um contacto com o mesmo e-mail —
 *  evita duplicar quem já se autorregistou em /cliente/entrar ou já foi
 *  criado por outro consultor (devolve o existente em vez de duplicar). */
export async function createContact(input: {
  name: string;
  phone?: string;
  email?: string;
  type: Contact["type"];
  ownerId: string;
  agencyId?: string;
  zone?: string;
  budget?: string;
  buyerProfile?: Contact["buyerProfile"];
  language?: string;
  source?: string;
  nif?: string;
  idDocument?: string;
  address?: string;
}): Promise<Contact> {
  const contact: Contact = {
    id: `ct-${Date.now()}`,
    createdAt: new Date().toISOString(),
    ...input,
  };
  if (!isSupabaseConfigured()) return contact;
  try {
    const supabase = await createClient();
    if (input.email?.trim()) {
      const { data: existing } = await supabase
        .from("contacts")
        .select("*")
        .ilike("email", input.email.trim())
        .maybeSingle();
      if (existing) {
        const mapped = mapContact(existing as Row);
        // Sem dono ainda (ex.: autorregisto) — este consultor assume-o.
        if (!mapped.ownerId) {
          await supabase.from("contacts").update({ owner_id: input.ownerId }).eq("id", mapped.id);
          mapped.ownerId = input.ownerId;
        }
        if (mapped.ownerId === input.ownerId && input.buyerProfile) {
          const {error} = await supabase.from("contacts").update({buyer_profile:input.buyerProfile,type:input.type,updated_at:new Date().toISOString()}).eq("id",mapped.id).eq("owner_id",input.ownerId);
          if (error) throw new Error("contact_qualification_failed");
          mapped.buyerProfile=input.buyerProfile; mapped.type=input.type;
        }
        return mapped;
      }
    }
    const { data, error } = await supabase
      .from("contacts")
      .insert({
        name: input.name,
        phone: input.phone ?? null,
        email: input.email ?? null,
        type: input.type,
        owner_id: input.ownerId,
        agency_id: input.agencyId ?? null,
        zone: input.zone ?? null,
        budget: input.budget ?? null,
        buyer_profile: input.buyerProfile ?? {},
        language: input.language ?? null,
        source: input.source ?? null,
        nif: input.nif ?? null,
        id_document: input.idDocument ?? null,
        address: input.address ?? null,
      })
      .select("id")
      .single();
    if (error || !data) throw new Error("Não foi possível guardar o contacto.");
    return { ...contact, id: String(data.id) };
  } catch {
    throw new Error("Não foi possível guardar o contacto.");
  }
}

/** Atribui um consultor a um contacto ainda sem dono (ex.: autorregisto em
 *  /cliente/entrar) — "puxar" o cliente para a carteira ao ligá-lo a um
 *  negócio. Não faz nada se já tiver dono (nunca rouba contactos). */
export async function claimContactIfUnowned(contactId: string, ownerId: string): Promise<void> {
  if (!isSupabaseConfigured()) return;
  try {
    const supabase = await createClient();
    await supabase.from("contacts").update({ owner_id: ownerId }).eq("id", contactId).is("owner_id", null);
  } catch {
    /* best-effort */
  }
}

/** Pesquisa contactos por nome/e-mail/telefone, de qualquer consultor — para
 *  "puxar" um comprador já existente (incluindo autorregistado em
 *  /cliente/entrar, ainda sem consultor) em vez de criar duplicado. */
export async function searchContacts(query: string, type?: Contact["type"]): Promise<Contact[]> {
  const q = query.trim();
  if (q.length < 2) return [];
  if (!isSupabaseConfigured()) {
    return demoContacts
      .filter((c) => (!type || c.type === type) && `${c.name} ${c.email ?? ""} ${c.phone ?? ""}`.toLowerCase().includes(q.toLowerCase()))
      .slice(0, 8);
  }
  try {
    const supabase = await createClient();
    let qb = supabase
      .from("contacts")
      .select("*")
      .or(`name.ilike.%${q}%,email.ilike.%${q}%,phone.ilike.%${q}%`)
      .order("updated_at", { ascending: false })
      .limit(8);
    if (type) qb = qb.eq("type", type);
    const { data } = await qb;
    return (data ?? []).map(mapContact);
  } catch {
    return [];
  }
}

/** Contacto ligado a uma conta de cliente (magic link) — null se ainda não
 *  tiver contacto associado. Usa o cliente admin: a sessão aqui é do
 *  COMPRADOR (auth.users), não de um consultor, por isso não passa pela RLS
 *  desenhada para a equipa. */
export async function getContactByAuthUser(authUserId: string): Promise<Contact | undefined> {
  if (!hasServiceRole()) return undefined;
  const sb = createAdminClient();
  const { data } = await sb.from("contacts").select("*").eq("auth_user_id", authUserId).maybeSingle();
  return data ? mapContact(data as Row) : undefined;
}

/** Garante que um comprador autenticado (login por magic link) tem um
 *  contacto — para o seu histórico (favoritos, depois negócios) ficar
 *  salvaguardado desde o primeiro acesso, sem depender de um consultor criar
 *  o contacto primeiro. Liga a um contacto já existente com o mesmo e-mail
 *  (ex.: criado manualmente por um consultor) em vez de duplicar. */
export async function ensureBuyerContact(authUserId: string, email: string): Promise<Contact | undefined> {
  if (!hasServiceRole() || !email.trim()) return undefined;
  const sb = createAdminClient();

  const { data: byAuth } = await sb.from("contacts").select("*").eq("auth_user_id", authUserId).maybeSingle();
  if (byAuth) return mapContact(byAuth as Row);

  const { data: byEmail } = await sb.from("contacts").select("*").ilike("email", email.trim()).maybeSingle();
  if (byEmail) {
    await sb.from("contacts").update({ auth_user_id: authUserId }).eq("id", byEmail.id);
    return mapContact({ ...byEmail, auth_user_id: authUserId } as Row);
  }

  const name = email.split("@")[0]?.replace(/[._]/g, " ") || "Comprador";
  const { data: created } = await sb
    .from("contacts")
    .insert({ name, email: email.trim(), type: "comprador", owner_id: null, source: "autorregisto", auth_user_id: authUserId })
    .select("*")
    .single();
  return created ? mapContact(created as Row) : undefined;
}

/** Edita um contacto já criado — dono do contacto ou staff. */
export async function updateContact(
  id: string,
  patch: {
    name?: string;
    phone?: string | null;
    email?: string | null;
    type?: Contact["type"];
    zone?: string | null;
    budget?: string | null;
    buyerProfile?: Contact["buyerProfile"];
    language?: string | null;
    nif?: string | null;
    idDocument?: string | null;
    address?: string | null;
    birthDate?: string | null;
  }
): Promise<{ ok: true } | { error: string }> {
  if (!isSupabaseConfigured()) return { ok: true };
  const dbPatch: Record<string, unknown> = { updated_at: new Date().toISOString() };
  if ("name" in patch) dbPatch.name = patch.name;
  if ("phone" in patch) dbPatch.phone = patch.phone || null;
  if ("email" in patch) dbPatch.email = patch.email || null;
  if ("type" in patch) dbPatch.type = patch.type;
  if ("zone" in patch) dbPatch.zone = patch.zone || null;
  if ("buyerProfile" in patch) dbPatch.buyer_profile = patch.buyerProfile;
  if ("budget" in patch) dbPatch.budget = patch.budget || null;
  if ("language" in patch) dbPatch.language = patch.language || null;
  if ("nif" in patch) dbPatch.nif = patch.nif || null;
  if ("idDocument" in patch) dbPatch.id_document = patch.idDocument || null;
  if ("address" in patch) dbPatch.address = patch.address || null;
  if ("birthDate" in patch) dbPatch.birth_date = patch.birthDate || null;
  try {
    const supabase = await createClient();
    const { error, data } = await supabase.from("contacts").update(dbPatch).eq("id", id).select("id");
    if (error || !data?.length) return { error: "Não foi possível guardar o contacto." };
    return { ok: true };
  } catch (e) {
    return { error: e instanceof Error ? e.message : "update_failed" };
  }
}

/** Cronologia única de um contacto (mais recente primeiro). */
export async function listContactActivities(contactId: string): Promise<ContactActivity[]> {
  if (!isSupabaseConfigured()) return demoActivitiesForContact(contactId);
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("contact_activities")
      .select("*")
      .eq("contact_id", contactId)
      .order("created_at", { ascending: false });
    return buildTimeline((data ?? []).map(mapActivity));
  } catch {
    return demoActivitiesForContact(contactId);
  }
}

/** Acrescenta um evento à cronologia de um contacto (best-effort). */
export async function addContactActivity(input: {
  contactId: string;
  type: ContactActivity["type"];
  title: string;
  body?: string;
  actorId?: string;
  actorName?: string;
  direction?: ContactActivity["direction"];
  leadId?: string;
  dealRef?: string;
  propertyRef?: string;
}): Promise<boolean> {
  if (!isSupabaseConfigured()) return true;
  try {
    const supabase = await createClient();
    await supabase.from("contact_activities").insert({
      contact_id: input.contactId,
      type: input.type,
      title: input.title,
      body: input.body ?? null,
      actor_id: input.actorId ?? null,
      actor_name: input.actorName ?? null,
      direction: input.direction ?? null,
      lead_id: input.leadId ?? null,
      deal_ref: input.dealRef ?? null,
      property_ref: input.propertyRef ?? null,
    });
    await supabase.from("contacts").update({ updated_at: new Date().toISOString() }).eq("id", input.contactId);
    return true;
  } catch {
    return false;
  }
}

/** Tarefas do consultor (por prazo). */
export async function listTasksByOwner(ownerId: string): Promise<Task[]> {
  if (!isSupabaseConfigured()) return demoTasksByOwner(ownerId);
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("tasks")
      .select("*")
      .eq("owner_id", ownerId)
      .order("due_at", { ascending: true });
    return (data ?? []).map((r: Row) => ({
      id: String(r.id),
      ownerId: String(r.owner_id ?? ownerId),
      contactId: (r.contact_id as string) ?? undefined,
      title: String(r.title ?? ""),
      kind: (r.kind as Task["kind"]) ?? "other",
      priority: (r.priority as Task["priority"]) ?? "normal",
      dueAt: (r.due_at as string) ?? undefined,
      done: Boolean(r.done),
      createdAt: String(r.created_at ?? new Date().toISOString()),
    }));
  } catch {
    return demoTasksByOwner(ownerId);
  }
}

/** Cria uma tarefa (dual). */
export async function createTask(input: {
  ownerId: string;
  title: string;
  kind: Task["kind"];
  priority?: Task["priority"];
  contactId?: string;
  contactName?: string;
  dueAt?: string;
}): Promise<Task> {
  const task: Task = {
    id: `tk-${Date.now()}`,
    priority: input.priority ?? "normal",
    done: false,
    createdAt: new Date().toISOString(),
    ...input,
  };
  if (!isSupabaseConfigured()) return task;
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("tasks")
      .insert({
        owner_id: input.ownerId,
        contact_id: input.contactId ?? null,
        title: input.title,
        kind: input.kind,
        priority: input.priority ?? "normal",
        due_at: input.dueAt ?? null,
      })
      .select("id")
      .single();
    return { ...task, id: data ? String(data.id) : task.id };
  } catch {
    return task;
  }
}

/** Marca/desmarca uma tarefa como feita (best-effort). */
export async function setTaskDone(id: string, done: boolean): Promise<boolean> {
  if (!isSupabaseConfigured()) return true;
  try {
    const supabase = await createClient();
    await supabase.from("tasks").update({ done }).eq("id", id);
    return true;
  } catch {
    return false;
  }
}

/** Agenda do consultor (visitas/eventos, por data). */
export async function listVisitsByOwner(ownerId: string): Promise<Visit[]> {
  if (!isSupabaseConfigured()) return demoVisitsByOwner(ownerId);
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("visits")
      .select("*")
      .eq("owner_id", ownerId)
      .order("at", { ascending: true });
    if (error) throw error;
    return (data ?? []).map((r: Row) => ({
      id: String(r.id),
      ownerId: String(r.owner_id ?? ownerId),
      contactId: (r.contact_id as string) ?? undefined,
      propertyId: (r.property_id as string) ?? undefined,
      propertyRef: (r.property_ref as string) ?? undefined,
      kind: (r.kind as Visit["kind"]) ?? "visita",
      at: String(r.at ?? new Date().toISOString()),
      durationMin: r.duration_min != null ? Number(r.duration_min) : undefined,
      status: (r.status as Visit["status"]) ?? "agendada",
      note: (r.note as string) ?? undefined,
    }));
}

/** Cria uma visita/evento na agenda (dual). */
export async function createVisit(input: {
  ownerId: string;
  contactId?: string;
  contactName?: string;
  propertyId?: string;
  propertyRef?: string;
  location?: string;
  kind: Visit["kind"];
  at: string;
  durationMin?: number;
  note?: string;
}): Promise<Visit> {
  const visit: Visit = {
    id: `vs-${Date.now()}`,
    status: "agendada",
    ...input,
  };
  if (!isSupabaseConfigured()) return visit;
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("visits")
      .insert({
        owner_id: input.ownerId,
        contact_id: input.contactId ?? null,
        property_id: input.propertyId ?? null,
        property_ref: input.propertyRef ?? null,
        contact_name: input.contactName ?? null,
        location: input.location ?? null,
        kind: input.kind,
        at: input.at,
        duration_min: input.durationMin ?? null,
        note: input.note ?? null,
      })
      .select("id")
      .single();
    if (error || !data) throw error ?? new Error("visit_create_failed");
    return { ...visit, id: String(data.id) };
}

/** Edita apenas eventos pertencentes ao consultor autenticado. */
export async function updateVisit(ownerId: string, id: string, patch: Pick<Visit,"kind"|"at"|"contactName"|"propertyRef"|"location"|"durationMin"|"note">): Promise<Visit | null> {
  if (!isSupabaseConfigured()) return { id, ownerId, status:"agendada", ...patch };
  const supabase = await createClient();
  const { data, error } = await supabase.from("visits").update({
    kind:patch.kind, at:patch.at, contact_name:patch.contactName ?? null,
    property_ref:patch.propertyRef ?? null, location:patch.location ?? null,
    duration_min:patch.durationMin ?? null, note:patch.note ?? null,
  }).eq("id",id).eq("owner_id",ownerId).select("*").maybeSingle();
  if (error) throw error;
  if (!data) return null;
  return {
    id:String(data.id),ownerId:String(data.owner_id),contactId:data.contact_id ?? undefined,
    contactName:data.contact_name ?? undefined,propertyId:data.property_id ?? undefined,
    propertyRef:data.property_ref ?? undefined,location:data.location ?? undefined,
    kind:data.kind,at:data.at,durationMin:data.duration_min ?? undefined,
    status:data.status,note:data.note ?? undefined,
  };
}

// --- X Call (chamadas assistidas, F3) --------------------------------------

import {
  callLogsByAgent as demoCallLogsByAgent,
  stageNameForResult,
  type CallLog,
} from "@/lib/data/xcall";

/** Chamadas do consultor (mais recente primeiro). */
export async function listCallLogs(agentId: string): Promise<CallLog[]> {
  if (!isSupabaseConfigured()) return demoCallLogsByAgent(agentId);
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("call_logs")
      .select("*")
      .eq("agent_id", agentId)
      .order("created_at", { ascending: false });
    return (data ?? []).map((r: Row) => ({
      id: String(r.id),
      agentId: String(r.agent_id ?? agentId),
      contactId: (r.contact_id as string) ?? undefined,
      leadId: (r.lead_id as string) ?? undefined,
      scriptKey: (r.script_key as CallLog["scriptKey"]) ?? "comprador",
      objective: (r.objective as string) ?? undefined,
      result: (r.result as CallLog["result"]) ?? "outro",
      temperature: (r.temperature as CallLog["temperature"]) ?? undefined,
      score: r.score != null ? Number(r.score) : undefined,
      notes: (r.notes as string) ?? undefined,
      nextTaskTitle: (r.next_task_title as string) ?? undefined,
      nextTaskDueAt: (r.next_task_due_at as string) ?? undefined,
      lostReason: (r.lost_reason as string) ?? undefined,
      durationSec: r.duration_sec != null ? Number(r.duration_sec) : undefined,
      createdAt: String(r.created_at ?? new Date().toISOString()),
    }));
  } catch {
    return demoCallLogsByAgent(agentId);
  }
}

/**
 * Regista uma chamada e propaga: cronologia do contacto, próxima tarefa e
 * atualização da lead (estado/qualificação). Em demo devolve o objeto sem
 * persistir. É o "depois da chamada" do X Call.
 */
export async function logCall(input: {
  agentId: string;
  agentName?: string;
  contactId?: string;
  contactName?: string;
  leadId?: string;
  scriptKey: CallLog["scriptKey"];
  objective?: string;
  result: CallLog["result"];
  temperature?: CallLog["temperature"];
  score?: number;
  notes?: string;
  nextTaskTitle?: string;
  nextTaskDueAt?: string;
  lostReason?: string;
}): Promise<CallLog> {
  const log: CallLog = {
    id: `cl-${Date.now()}`,
    createdAt: new Date().toISOString(),
    ...input,
  };
  if (!isSupabaseConfigured()) return log;

  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("call_logs")
      .insert({
        agent_id: input.agentId,
        contact_id: input.contactId ?? null,
        lead_id: input.leadId ?? null,
        script_key: input.scriptKey,
        objective: input.objective ?? null,
        result: input.result,
        temperature: input.temperature ?? null,
        score: input.score ?? null,
        notes: input.notes ?? null,
        next_task_title: input.nextTaskTitle ?? null,
        next_task_due_at: input.nextTaskDueAt ?? null,
        lost_reason: input.lostReason ?? null,
      })
      .select("id")
      .single();
    const id = data ? String(data.id) : log.id;

    // Cronologia do contacto.
    if (input.contactId) {
      await addContactActivity({
        contactId: input.contactId,
        type: "call",
        title: `Chamada — ${input.result}`,
        body: input.notes,
        direction: "out",
        actorId: input.agentId,
        actorName: input.agentName,
        leadId: input.leadId,
      });
    }
    // Próxima tarefa.
    if (input.nextTaskTitle) {
      await createTask({
        ownerId: input.agentId,
        title: input.nextTaskTitle,
        kind: "followup",
        contactId: input.contactId,
        contactName: input.contactName,
        dueAt: input.nextTaskDueAt,
      });
    }
    // Atualização da lead (estado/qualificação) conforme o resultado.
    if (input.leadId) {
      const patch: Record<string, unknown> = {};
      if (stageNameForResult(input.result)) patch.status = "contactado";
      if (input.result === "qualificada") patch.qualification = "qualificado";
      if (input.result === "sem_interesse") {
        patch.qualification = "desqualificado";
        patch.status = "perdido";
      }
      if (Object.keys(patch).length) {
        await supabase.from("leads").update(patch).eq("id", input.leadId);
      }
    }
    return { ...log, id };
  } catch {
    return log;
  }
}

// --- X Campaigns (email marketing, F4) -------------------------------------

import {
  emailCampaignsByOwner as demoEmailCampaignsByOwner,
  type EmailCampaign,
  type EmailStats,
  type EmailList,
} from "@/lib/data/xcampaigns";

function mapEmailCampaign(r: Row): EmailCampaign {
  return {
    id: String(r.id),
    name: String(r.name ?? ""),
    type: (r.type as EmailCampaign["type"]) ?? "campanha",
    subject: String(r.subject ?? ""),
    preheader: (r.preheader as string) ?? undefined,
    blocks: Array.isArray(r.blocks) ? (r.blocks as EmailCampaign["blocks"]) : [],
    segment: (r.segment as EmailCampaign["segment"]) ?? {},
    status: (r.status as EmailCampaign["status"]) ?? "rascunho",
    scheduleAt: (r.schedule_at as string) ?? undefined,
    ownerId: String(r.owner_id ?? ""),
    stats: (r.stats as EmailStats) ?? undefined,
    createdAt: String(r.created_at ?? new Date().toISOString()),
  };
}

/** Campanhas de email do consultor. */
export async function listEmailCampaigns(ownerId: string): Promise<EmailCampaign[]> {
  if (!isSupabaseConfigured()) return demoEmailCampaignsByOwner(ownerId);
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("email_campaigns")
      .select("*")
      .eq("owner_id", ownerId)
      .order("created_at", { ascending: false });
    return (data ?? []).map(mapEmailCampaign);
  } catch {
    return demoEmailCampaignsByOwner(ownerId);
  }
}

/** Uma campanha de email do consultor, pelo id (envio real precisa dos blocos). */
export async function getEmailCampaignById(id: string, ownerId: string): Promise<EmailCampaign | null> {
  if (!isSupabaseConfigured()) return demoEmailCampaignsByOwner(ownerId).find((c) => c.id === id) ?? null;
  try {
    const supabase = await createClient();
    const { data } = await supabase.from("email_campaigns").select("*").eq("id", id).eq("owner_id", ownerId).maybeSingle();
    return data ? mapEmailCampaign(data) : null;
  } catch {
    return null;
  }
}

/** Cria uma campanha de email (dual). */
export async function createEmailCampaign(input: {
  ownerId: string;
  name: string;
  type: EmailCampaign["type"];
  subject: string;
  blocks: EmailCampaign["blocks"];
  segment: EmailCampaign["segment"];
  scheduleAt?: string;
}): Promise<EmailCampaign> {
  const campaign: EmailCampaign = {
    id: `ec-${Date.now()}`,
    status: input.scheduleAt ? "agendada" : "rascunho",
    createdAt: new Date().toISOString(),
    ...input,
  };
  if (!isSupabaseConfigured()) return campaign;
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("email_campaigns")
      .insert({
        owner_id: input.ownerId,
        name: input.name,
        type: input.type,
        subject: input.subject,
        blocks: input.blocks,
        segment: input.segment,
        status: campaign.status,
        schedule_at: input.scheduleAt ?? null,
      })
      .select("id")
      .single();
    return { ...campaign, id: data ? String(data.id) : campaign.id };
  } catch {
    return campaign;
  }
}

function mapEmailList(r: Row): EmailList {
  return {
    id: String(r.id),
    name: String(r.name ?? ""),
    segment: (r.segment as EmailList["segment"]) ?? {},
    ownerId: String(r.owner_id ?? ""),
    createdAt: String(r.created_at ?? new Date().toISOString()),
  };
}

/** Listas de email guardadas (audiências reutilizáveis) do consultor. */
export async function listEmailLists(ownerId: string): Promise<EmailList[]> {
  if (!isSupabaseConfigured()) return [];
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("email_lists")
      .select("*")
      .eq("owner_id", ownerId)
      .order("created_at", { ascending: false });
    return (data ?? []).map(mapEmailList);
  } catch {
    return [];
  }
}

/** Guarda o segmento atual como lista reutilizável. */
export async function createEmailList(input: {
  ownerId: string;
  name: string;
  segment: EmailList["segment"];
}): Promise<EmailList | null> {
  if (!isSupabaseConfigured()) {
    return { id: `el-${Date.now()}`, name: input.name, segment: input.segment, ownerId: input.ownerId, createdAt: new Date().toISOString() };
  }
  try {
    const supabase = await createClient();
    const { data, error } = await supabase
      .from("email_lists")
      .insert({ owner_id: input.ownerId, name: input.name, segment: input.segment })
      .select("*")
      .single();
    if (error || !data) return null;
    return mapEmailList(data);
  } catch {
    return null;
  }
}

/** Remove uma lista guardada (só o dono). */
export async function deleteEmailList(id: string, ownerId: string): Promise<boolean> {
  if (!isSupabaseConfigured()) return true;
  try {
    const supabase = await createClient();
    await supabase.from("email_lists").delete().eq("id", id).eq("owner_id", ownerId);
    return true;
  } catch {
    return false;
  }
}

/** Emails suprimidos (unsubscribe/devoluções) — nunca receber. */
export async function listSuppressions(): Promise<string[]> {
  if (!isSupabaseConfigured()) return [];
  try {
    const supabase = await createClient();
    const { data } = await supabase.from("email_suppressions").select("email");
    return (data ?? []).map((r: Row) => String(r.email ?? "").toLowerCase());
  } catch {
    return [];
  }
}

/**
 * Regista o resultado de um envio SANDBOX: guarda as estatísticas, marca a
 * campanha e escreve o email na cronologia dos destinatários. NÃO envia emails
 * reais. Em demo devolve ok.
 */
export async function recordSandboxSend(input: {
  campaignId: string;
  subject: string;
  recipients: { contactId?: string; email?: string; name?: string }[];
  stats: EmailStats;
  actorId?: string;
  actorName?: string;
  /** false = envio real (Resend); true (por defeito) = simulação sandbox. */
  sandbox?: boolean;
}): Promise<boolean> {
  if (!isSupabaseConfigured()) return true;
  const sandbox = input.sandbox ?? true;
  try {
    const supabase = await createClient();
    await supabase
      .from("email_campaigns")
      .update({ status: sandbox ? "sandbox" : "enviada", stats: input.stats })
      .eq("id", input.campaignId);
    if (input.recipients.length) {
      await supabase.from("email_sends").insert(
        input.recipients.map((r) => ({
          campaign_id: input.campaignId,
          contact_id: r.contactId ?? null,
          email: r.email ?? null,
          status: sandbox ? "sandbox" : "enviado",
          sandbox,
        }))
      );
      // Cronologia de cada contacto conhecido.
      for (const r of input.recipients) {
        if (r.contactId) {
          await addContactActivity({
            contactId: r.contactId,
            type: "email",
            title: `Email${sandbox ? " (sandbox)" : ""}: ${input.subject}`,
            direction: "out",
            actorId: input.actorId,
            actorName: input.actorName,
          });
        }
      }
    }
    return true;
  } catch {
    return false;
  }
}

// --- X Market (marketplace, carteira, créditos, F5) ------------------------

import {
  demoProducts,
  demoWallet,
  ordersByBuyer as demoOrdersByBuyer,
  orderTotal,
  needsApproval,
  type Product,
  type Wallet,
  type Order,
  type OrderItem,
} from "@/lib/data/xmarket";

/** Catálogo de produtos/serviços. */
export async function listProducts(): Promise<Product[]> {
  if (!isSupabaseConfigured()) return demoProducts;
  try {
    const supabase = await createClient();
    const { data } = await supabase.from("products").select("*").eq("active", true).order("category");
    if (!data || data.length === 0) return demoProducts;
    return data.map((r: Row) => ({
      id: String(r.id),
      name: String(r.name ?? ""),
      category: (r.category as Product["category"]) ?? "outros",
      price: Number(r.price ?? 0),
      unit: (r.unit as string) ?? undefined,
      supplier: (r.supplier as string) ?? undefined,
      creditType: (r.credit_type as Product["creditType"]) ?? undefined,
      creditAmount: r.credit_amount != null ? Number(r.credit_amount) : undefined,
      stock: r.stock != null ? Number(r.stock) : undefined,
      description: (r.description as string) ?? undefined,
    }));
  } catch {
    return demoProducts;
  }
}

/** Carteira do consultor (saldo + créditos). */
export async function getWallet(ownerId: string, ownerName?: string): Promise<Wallet> {
  if (!isSupabaseConfigured()) return demoWallet(ownerId, ownerName);
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("wallets")
      .select("*")
      .eq("owner_id", ownerId)
      .eq("scope", "agent")
      .maybeSingle();
    if (!data) return demoWallet(ownerId, ownerName);
    return {
      id: String(data.id),
      scope: (data.scope as Wallet["scope"]) ?? "agent",
      ownerId: String(data.owner_id ?? ownerId),
      ownerName,
      balance: Number(data.balance ?? 0),
      monthlyBudget: data.monthly_budget != null ? Number(data.monthly_budget) : undefined,
      monthlySpent: Number(data.monthly_spent ?? 0),
      approvalThreshold: data.approval_threshold != null ? Number(data.approval_threshold) : undefined,
      blockWhenEmpty: Boolean(data.block_when_empty),
      credits: Array.isArray(data.credits) ? (data.credits as Wallet["credits"]) : [],
    };
  } catch {
    return demoWallet(ownerId, ownerName);
  }
}

/** Encomendas do comprador. */
export async function listOrders(buyerId: string): Promise<Order[]> {
  if (!isSupabaseConfigured()) return demoOrdersByBuyer(buyerId);
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("orders")
      .select("*, order_items(*)")
      .eq("buyer_id", buyerId)
      .order("created_at", { ascending: false });
    return (data ?? []).map((r: Row) => ({
      id: String(r.id),
      buyerId: String(r.buyer_id ?? buyerId),
      total: Number(r.total ?? 0),
      status: (r.status as Order["status"]) ?? "pendente_aprovacao",
      createdAt: String(r.created_at ?? new Date().toISOString()),
      items: Array.isArray(r.order_items)
        ? (r.order_items as Row[]).map((i) => ({
            productId: String(i.product_id ?? ""),
            name: String(i.name ?? ""),
            qty: Number(i.qty ?? 1),
            unitPrice: Number(i.unit_price ?? 0),
          }))
        : [],
    }));
  } catch {
    return demoOrdersByBuyer(buyerId);
  }
}

/**
 * Cria uma encomenda. Aplica a regra de aprovação (acima do limite da carteira
 * → "pendente_aprovacao"), senão debita a carteira e marca "paga". Regista no
 * livro-razão. Em demo devolve o objeto sem persistir.
 */
export async function createOrder(input: {
  buyerId: string;
  buyerName?: string;
  items: OrderItem[];
}): Promise<Order> {
  const total = orderTotal(input.items);
  const wallet = await getWallet(input.buyerId, input.buyerName);
  const requiresApproval = needsApproval(total, wallet.approvalThreshold);
  const status: Order["status"] = requiresApproval ? "pendente_aprovacao" : "paga";

  const order: Order = {
    id: `o-${Date.now()}`,
    buyerId: input.buyerId,
    buyerName: input.buyerName,
    items: input.items,
    total,
    status,
    createdAt: new Date().toISOString(),
  };
  if (!isSupabaseConfigured()) return order;

  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("orders")
      .insert({ buyer_id: input.buyerId, total, status })
      .select("id")
      .single();
    const id = data ? String(data.id) : order.id;
    if (input.items.length) {
      await supabase.from("order_items").insert(
        input.items.map((i) => ({
          order_id: id,
          product_id: i.productId || null,
          name: i.name,
          qty: i.qty,
          unit_price: i.unitPrice,
        }))
      );
    }
    // Debita a carteira só quando não precisa de aprovação.
    if (!requiresApproval) {
      await supabase
        .from("wallets")
        .update({ balance: wallet.balance - total, monthly_spent: wallet.monthlySpent + total })
        .eq("id", wallet.id);
      await supabase.from("wallet_ledger").insert({
        wallet_id: wallet.id,
        kind: "encomenda",
        amount: total,
        note: input.items.map((i) => `${i.qty}× ${i.name}`).join(", "),
      });
    }
    return { ...order, id };
  } catch {
    return order;
  }
}

/** Cria um produto no catálogo (staff). */
export async function createProduct(input: Omit<Product, "id">): Promise<Product> {
  const product: Product = { id: `p-${Date.now()}`, ...input };
  if (!isSupabaseConfigured()) return product;
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("products")
      .insert({
        name: input.name,
        category: input.category,
        price: input.price,
        unit: input.unit ?? null,
        supplier: input.supplier ?? null,
        credit_type: input.creditType ?? null,
        credit_amount: input.creditAmount ?? null,
        stock: input.stock ?? null,
        description: input.description ?? null,
      })
      .select("id")
      .single();
    return { ...product, id: data ? String(data.id) : product.id };
  } catch {
    return product;
  }
}

/** Atualiza preço/stock/estado de um produto (staff). */
export async function updateProduct(
  id: string,
  patch: Partial<Pick<Product, "price" | "stock" | "supplier" | "name">> & { active?: boolean }
): Promise<boolean> {
  if (!isSupabaseConfigured()) return true;
  try {
    const supabase = await createClient();
    const row: Record<string, unknown> = {};
    if (patch.price != null) row.price = patch.price;
    if (patch.stock != null) row.stock = patch.stock;
    if (patch.supplier != null) row.supplier = patch.supplier;
    if (patch.name != null) row.name = patch.name;
    if (patch.active != null) row.active = patch.active;
    await supabase.from("products").update(row).eq("id", id);
    return true;
  } catch {
    return false;
  }
}

/** Encomendas pendentes de aprovação (staff — todas). */
export async function listPendingOrders(): Promise<Order[]> {
  if (!isSupabaseConfigured()) {
    return demoOrdersByBuyer("rui").filter((o) => o.status === "pendente_aprovacao");
  }
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("orders")
      .select("*, order_items(*)")
      .eq("status", "pendente_aprovacao")
      .order("created_at", { ascending: false });
    return (data ?? []).map((r: Row) => ({
      id: String(r.id),
      buyerId: String(r.buyer_id ?? ""),
      total: Number(r.total ?? 0),
      status: (r.status as Order["status"]) ?? "pendente_aprovacao",
      createdAt: String(r.created_at ?? new Date().toISOString()),
      items: Array.isArray(r.order_items)
        ? (r.order_items as Row[]).map((i) => ({
            productId: String(i.product_id ?? ""),
            name: String(i.name ?? ""),
            qty: Number(i.qty ?? 1),
            unitPrice: Number(i.unit_price ?? 0),
          }))
        : [],
    }));
  } catch {
    return [];
  }
}

/** Aprova/rejeita/atualiza o estado de uma encomenda (staff). */
export async function setOrderStatus(id: string, status: Order["status"]): Promise<boolean> {
  if (!isSupabaseConfigured()) return true;
  try {
    const supabase = await createClient();
    await supabase.from("orders").update({ status }).eq("id", id);
    return true;
  } catch {
    return false;
  }
}

/** Nº de encomendas pendentes de aprovação (observabilidade — staff). */
export async function countPendingApprovals(): Promise<number> {
  if (!isSupabaseConfigured()) {
    return demoOrdersByBuyer("rui").filter((o) => o.status === "pendente_aprovacao").length;
  }
  try {
    const supabase = await createClient();
    const { count } = await supabase
      .from("orders")
      .select("id", { count: "exact", head: true })
      .eq("status", "pendente_aprovacao");
    return count ?? 0;
  } catch {
    return 0;
  }
}

/** Atividade/linha do tempo de uma lead. */
export async function listLeadActivity(leadId: string): Promise<LeadActivity[]> {
  if (!isSupabaseConfigured()) return [];
  try {
    const supabase = await createClient();
    const { data } = await supabase
      .from("lead_activities")
      .select("*")
      .eq("lead_id", leadId)
      .order("created_at", { ascending: false });
    return (data ?? []).map((r: Row) => ({
      id: String(r.id),
      leadId: String(r.lead_id ?? leadId),
      type: (r.type as LeadActivity["type"]) ?? "note",
      actorId: (r.actor_id as string) ?? undefined,
      actorName: (r.actor_name as string) ?? undefined,
      note: (r.note as string) ?? undefined,
      from: (r.from_val as string) ?? undefined,
      to: (r.to_val as string) ?? undefined,
      at: String(r.created_at ?? new Date().toISOString()),
    }));
  } catch {
    return [];
  }
}


export async function notificationCounts(userId: string) {
  if (!isSupabaseConfigured()) return { unread: 0, total: 0 };
  const sb = await createClient();
  const [all, unread] = await Promise.all([
    sb.from("notifications").select("id", { head: true, count: "exact" }).eq("user_id", userId).is("dismissed_at", null),
    sb.from("notifications").select("id", { head: true, count: "exact" }).eq("user_id", userId).is("dismissed_at", null).eq("read", false),
  ]);
  return { total: all.count ?? 0, unread: unread.count ?? 0 };
}
