export const maxDuration = 120;
import { after } from "next/server";
import { runMatching } from "@/lib/matching/server";
import { NextResponse } from "next/server";

import { getSession } from "@/lib/supabase/auth";
import { createClient } from "@/lib/supabase/server";
import { createAdminClient, hasServiceRole } from "@/lib/supabase/admin";
import { isSupabaseConfigured } from "@/lib/supabase/env";
import { getPropertyById } from "@/lib/db/repo";
import { auditFieldLabel, type AuditChange, type AuditEntry } from "@/lib/data/audit";
import { isStaff } from "@/lib/data/roles";
import { mayEditProperty } from "@/lib/portfolio/server";
import { formatEuro } from "@/lib/format";

/** Campos editáveis e como se mapeiam para a coluna do Supabase.
 *  Cobrem o mesmo conjunto que o carregamento (paridade edição↔carregamento). */
const FIELDS: Record<string, string> = {
  title: "title",
  operation: "operation",
  businessType: "business_type",
  acceptsExchange: "accepts_exchange",
  type: "type",
  priceVisible: "price_visible",
  locationPrivacy: "location_privacy",
  typology: "typology",
  price: "price",
  area: "area",
  areaUtil: "area_util",
  landArea: "land_area",
  beds: "beds",
  baths: "baths",
  parish: "parish",
  municipality: "municipality",
  district: "district",
  energy: "energy",
  orientation: "orientation",
  conservation: "conservation",
  rented: "rented",
  hasTenant: "has_tenant",
  floorLabel: "floor_label",
  blockLabel: "block_label",
  lotLabel: "lot_label",
  doorLabel: "door_label",
  urbanizationName: "urbanization_name",
  bankOwned: "bank_owned",
  wheelchairAccess: "wheelchair_access",
  rampAccess: "ramp_access",
  heatingType: "heating_type",
  status: "status",
  cpcvAt: "cpcv_at",
  shortDescription: "short_description",
  description: "description",
  seoDescription: "seo_description",
  keywords: "keywords",
  slug: "slug",
  commissionType: "commission_type",
  commissionPct: "commission_pct",
  commissionFixed: "commission_fixed",
  commissionJustification: "commission_justification",
  sellerType: "seller_type",
  videoUrl: "video_url",
  tourUrl: "tour_url",
  constructionYear: "construction_year",
  elevator: "elevator",
  accessible: "accessible",
  garage: "garage",
  view: "view_type",
  neighborhoodNotes: "neighborhood_notes",
  isDevelopment: "is_development",
  developmentName: "development_name",
  unitLabel: "unit_label",
  developmentStage: "development_stage",
  developmentUnits: "development_units",
  cmiExclusive: "cmi_exclusive",
  cmiRenewable: "cmi_renewable",
  cmiStart: "cmi_start",
  cmiMonths: "cmi_months",
  energyCertExpiry: "energy_cert_expiry",
  developmentTypologies: "development_typologies",
  developmentPriceFrom: "development_price_from",
  developmentDelivery: "development_delivery",
  ownerName: "owner_name",
  ownerPhone: "owner_phone",
  ownerEmail: "owner_email",
  ownerNif: "owner_nif",
  hasPlaca: "has_placa",
  hasKeys: "has_keys",
  listingState: "listing_state",
  offMarket: "off_market",
  licenseEndorsed: "license_endorsed",
  legacyReference: "legacy_reference",
};

const NUMERIC = new Set([
  "price", "beds", "baths", "area", "areaUtil", "landArea", "commissionPct", "commissionFixed",
  "constructionYear", "developmentUnits", "cmiMonths", "developmentPriceFrom",
]);
const BOOLEAN = new Set([
  "elevator", "isDevelopment", "priceVisible", "cmiExclusive", "cmiRenewable",
  "hasPlaca", "hasKeys", "offMarket", "licenseEndorsed", "accessible", "garage",
  "rented", "hasTenant", "bankOwned", "wheelchairAccess", "rampAccess",
]);

function fmt(field: string, v: unknown): string {
  if (BOOLEAN.has(field)) return v ? "Sim" : "Não";
  if (v == null || v === "") return "—";
  if (field === "price" || field === "commissionFixed") return formatEuro(Number(v));
  return String(v);
}

/**
 * Edição de imóvel por quem tem permissão (dono, coordenação/direção, admin ou
 * super admin — que pode editar QUALQUER imóvel). Regista no histórico de
 * rastreio quem alterou o quê e quando.
 *
 * POST { id, patch: { campo: valor } }
 */
export async function POST(request: Request) {
  const session = await getSession();
  if (!session || session.viewingAs) return NextResponse.json({ error: "Sessão inválida ou supervisão sem escrita." }, { status: 401 });

  let body: { id?: string; patch?: Record<string, unknown> };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const id = String(body.id ?? "").trim();
  const patch = body.patch ?? {};
  if ("energy" in patch && !["A+","A","B","B-","C","D","E","F","G","NC"].includes(String(patch.energy))) return NextResponse.json({error:"Certificado energético inválido."},{status:422});
  if ("heatingType" in patch && patch.heatingType != null && !["individual","central","unavailable"].includes(String(patch.heatingType))) return NextResponse.json({error:"Tipo de aquecimento inválido."},{status:422});
  if ("orientation" in patch && (!Array.isArray(patch.orientation) || patch.orientation.some((x:unknown)=>!["Norte","Nordeste","Este","Sudeste","Sul","Sudoeste","Oeste","Noroeste"].includes(String(x))))) return NextResponse.json({error:"Orientação inválida."},{status:422});
  if ("acceptsExchange" in patch && typeof patch.acceptsExchange !== "boolean") return NextResponse.json({error:"Opção de permuta inválida."},{status:422});
  if (!id) return NextResponse.json({ error: "id_missing" }, { status: 400 });
  if ("unitLabel" in patch && (typeof patch.unitLabel!=="string" || patch.unitLabel.length>50)) return NextResponse.json({error:"Código de fração inválido."},{status:400});

  const current = await getPropertyById(id);
  if (!current) return NextResponse.json({ error: "not_found" }, { status: 404 });

  // Permissão: dono, co-angariador, ou staff (coordenação/direção/admin/superadmin).
  const a = session.agent;
  const owner = current.agentId === a.id || (current.coAgentIds ?? []).includes(a.id);
  if (session.demo ? !owner && !isStaff(a) : !await mayEditProperty(a,id)) {
    return NextResponse.json({ error: "sem_permissao" }, { status: 403 });
  }

  const nextPrivacy = typeof patch.locationPrivacy === "string" ? patch.locationPrivacy : current.locationPrivacy;
  const nextStreet = (typeof patch.streetName === "string" ? patch.streetName : current.streetName ?? "").trim().slice(0, 200);
  const nextStreetNumber = (typeof patch.streetNumber === "string" ? patch.streetNumber : current.streetNumber ?? "").trim().slice(0, 20);
  const nextPostalCode = (typeof patch.postalCode === "string" ? patch.postalCode : current.postalCode ?? "").trim().replace(/^(\d{4})(\d{3})$/, "$1-$2").slice(0, 8);
  if (nextPrivacy === "exact") {
    const lat = "lat" in patch ? (patch.lat == null ? undefined : Number(patch.lat)) : current.lat;
    const lng = "lng" in patch ? (patch.lng == null ? undefined : Number(patch.lng)) : current.lng;
    if (!nextStreet || !/^\d{4}-\d{3}$/.test(nextPostalCode) || !Number.isFinite(lat) || !Number.isFinite(lng) || Math.abs(lat!) > 90 || Math.abs(lng!) > 180) {
      return NextResponse.json({ error: "Para publicar a morada exata, indique rua, código postal português válido e confirme latitude/longitude." }, { status: 400 });
    }
  }

  // A morada fica numa tabela privada e só é gravada depois de validada.
  if (["streetName", "streetNumber", "postalCode"].some((field) => field in patch)) {
    if (!hasServiceRole()) return NextResponse.json({ error: "Serviço seguro de moradas indisponível." }, { status: 503 });
    const address = {
      property_id: id,
      street_name: nextStreet || null,
      street_number: nextStreetNumber || null,
      postal_code: nextPostalCode || null,
      updated_at: new Date().toISOString(),
    };
    const admin = createAdminClient();
    const addressResult = address.street_name || address.street_number || address.postal_code
      ? await admin.from("property_addresses").upsert(address, { onConflict: "property_id" })
      : await admin.from("property_addresses").delete().eq("property_id", id);
    if (addressResult.error) {
      console.error("[properties/update] private address persistence failed", addressResult.error);
      return NextResponse.json({ error: "Não foi possível guardar a morada." }, { status: 500 });
    }
  }

  // Diferenças (para o histórico).
  const changes: AuditChange[] = [];
  const dbPatch: Record<string, unknown> = {};
  for (const [field, col] of Object.entries(FIELDS)) {
    if (!(field in patch)) continue;
    let value: unknown = patch[field];
    if (NUMERIC.has(field)) value = value === "" || value == null ? null : Number(value);
    else if (BOOLEAN.has(field)) value = value == null && ["rented","hasTenant","bankOwned","wheelchairAccess","rampAccess"].includes(field) ? null : Boolean(value);
    else if (field === "cpcvAt" || field === "heatingType") value = value || null;
    else if (field === "orientation") value = (value as string[]).length ? value : null;
    const before = (current as unknown as Record<string, unknown>)[field];
    const same = JSON.stringify(before ?? null) === JSON.stringify(value ?? null) || (Array.isArray(before) && value == null && before.length === 0);
    if (same) continue;
    changes.push({ field: auditFieldLabel(field), from: fmt(field, before), to: fmt(field, value) });
    dbPatch[col] = value;
  }

  // Coordenadas — atualizadas em silêncio (sem linha de histórico ruidosa).
  if ("lat" in patch) dbPatch.latitude = patch.lat == null ? null : Number(patch.lat);
  if ("lng" in patch) dbPatch.longitude = patch.lng == null ? null : Number(patch.lng);

  // Media (arrays) — só regista alteração quando o conteúdo muda de facto.
  if ("gallery" in patch && Array.isArray(patch.gallery)) {
    const next = patch.gallery as string[];
    if (JSON.stringify(current.gallery ?? []) !== JSON.stringify(next)) {
      dbPatch.gallery = next.length ? next : null;
      changes.push({ field: "Fotografias", from: `${current.gallery?.length ?? 0}`, to: `${next.length}` });
    }
  }
  if ("galleryMeta" in patch && Array.isArray(patch.galleryMeta)) {
    dbPatch.gallery_meta = patch.galleryMeta.length ? patch.galleryMeta : null;
  }
  if ("expenses" in patch && Array.isArray(patch.expenses)) {
    if (JSON.stringify(current.expenses ?? []) !== JSON.stringify(patch.expenses)) {
      dbPatch.expenses = patch.expenses.length ? patch.expenses : null;
      changes.push({ field: "Encargos", from: `${current.expenses?.length ?? 0}`, to: `${patch.expenses.length}` });
    }
  }
  if ("plans" in patch && Array.isArray(patch.plans)) {
    const next = patch.plans as string[];
    if (JSON.stringify(current.plans ?? []) !== JSON.stringify(next)) {
      dbPatch.plans = next.length ? next : null;
      changes.push({ field: "Plantas", from: `${current.plans?.length ?? 0}`, to: `${next.length}` });
    }
  }
  if ("documentKinds" in patch && Array.isArray(patch.documentKinds)) {
    dbPatch.document_kinds = patch.documentKinds.length ? patch.documentKinds : null;
  }
  if ("documentsMeta" in patch && Array.isArray(patch.documentsMeta)) {
    const next = patch.documentsMeta;
    if (JSON.stringify(current.documentsMeta ?? []) !== JSON.stringify(next)) {
      dbPatch.documents_meta = next.length ? next : null;
      changes.push({ field: "Documentos", from: `${current.documentsMeta?.length ?? 0}`, to: `${next.length}` });
    }
  }
  if ("tags" in patch && Array.isArray(patch.tags)) {
    const next = patch.tags as string[];
    if (JSON.stringify(current.tags ?? []) !== JSON.stringify(next)) {
      dbPatch.tags = next.length ? next : null;
      changes.push({ field: "Etiquetas", from: (current.tags ?? []).join(", ") || "—", to: next.join(", ") || "—" });
    }
  }
  if ("amenities" in patch && Array.isArray(patch.amenities)) {
    const next = patch.amenities as string[];
    if (JSON.stringify(current.amenities ?? []) !== JSON.stringify(next)) {
      dbPatch.amenities = next.length ? next : null;
      changes.push({ field: "Equipamentos", from: (current.amenities ?? []).join(", ") || "—", to: next.join(", ") || "—" });
    }
  }
  if ("coverUrl" in patch) {
    const cover = patch.coverUrl ? String(patch.coverUrl) : "";
    if ((current.image ?? "") !== cover) dbPatch.cover_url = cover || null;
  }
  if ("beforeAfter" in patch && Array.isArray(patch.beforeAfter)) {
    const next = patch.beforeAfter;
    if (JSON.stringify(current.beforeAfter ?? []) !== JSON.stringify(next)) {
      dbPatch.before_after = next.length ? next : null;
      changes.push({ field: "Antes/depois", from: `${current.beforeAfter?.length ?? 0}`, to: `${next.length}` });
    }
  }

  // Candidatura à coleção Signature: o consultor só pode propor ou retirar a
  // sua proposta — nunca aprova nem revoga uma entrada já aprovada (isso é
  // exclusivo do admin/direção em /admin/signature). is_signature é o único
  // sinal fiável de candidatura ativa — signature_status tem default
  // "candidate" na base de dados para TODOS os imóveis (migração 0030),
  // por isso nunca pode ser usado sozinho para detetar "já candidato".
  if ("signatureCandidate" in patch && current.signatureStatus !== "approved") {
    const wants = Boolean(patch.signatureCandidate);
    const already = current.isSignature === true && current.signatureStatus !== "rejected";
    if (wants && !already) {
      dbPatch.is_signature = true;
      dbPatch.signature_status = "candidate";
      changes.push({ field: "Candidatura Signature", from: "—", to: "candidate" });
    } else if (!wants && already) {
      dbPatch.is_signature = false;
      // signature_status é "not null" na base de dados — nunca pode levar
      // null (já causou falha ao submeter imóveis sem candidatura).
      dbPatch.signature_status = "candidate";
      changes.push({ field: "Candidatura Signature", from: current.signatureStatus ?? "—", to: "retirada" });
    }
  }

  if (changes.length === 0 && Object.keys(dbPatch).length === 0) {
    return NextResponse.json({ ok: true, noop: true });
  }

  // Só se regista no histórico quando há alterações "visíveis" (as coordenadas
  // atualizam-se em silêncio).
  const entry: AuditEntry | null = changes.length
    ? {
        id: `au-${Date.now()}`,
        propertyId: id,
        propertyRef: current.reference,
        actorId: a.id,
        actorName: a.name,
        actorRole: a.role,
        action: "editou",
        changes,
        at: new Date().toISOString(),
      }
    : null;

  if (isSupabaseConfigured() && !session.demo) {
    try {
      const supabase = await createClient();
      if (Object.keys(dbPatch).length) {
        // IMPORTANTE: confirma mesmo que a linha foi alterada (.select()).
        // Sem isto, um bloqueio silencioso de RLS ou uma sessão expirada
        // devolve 0 linhas afetadas SEM erro — e a app dizia "Guardado"
        // quando nada tinha sido persistido.
        const { data: updated, error: updErr } = await supabase
          .from("properties")
          .update(dbPatch)
          .eq("id", id)
          .select("id");
        if (updErr) {
          console.error("[properties/update] falha ao gravar", updErr);
          return NextResponse.json({ error: `save_failed: ${updErr.message}` }, { status: 500 });
        }
        if (!updated || updated.length === 0) {
          console.error("[properties/update] 0 linhas afetadas (RLS ou sessão inválida)", { id, actor: a.id });
          return NextResponse.json(
            { error: "Não foi possível gravar — a sessão pode ter expirado. Recarregue a página e volte a tentar." },
            { status: 409 }
          );
        }
      }
      if (entry) {
        const { error: auditErr } = await supabase.from("property_audit").insert({
          property_id: id,
          property_ref: current.reference,
          actor_id: a.id,
          actor_name: a.name,
          actor_role: a.role,
          action: "editou",
          changes,
        });
        if (auditErr) console.error("[properties/update] falha a registar histórico", auditErr);
      }
    } catch (e) {
      console.error("[properties/update] exceção", e);
      return NextResponse.json({ error: "save_failed" }, { status: 500 });
    }
  }

  if (!session.demo) after(async () => { await runMatching({propertyId:id}); });
  // Devolve a entrada de histórico (o cliente mostra-a mesmo em demo).
  return NextResponse.json({ ok: true, entry, demo: session.demo });
}
