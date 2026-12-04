import { NextResponse } from "next/server";

import { getSession } from "@/lib/supabase/auth";
import { createAdminClient } from "@/lib/supabase/admin";
import { mapContact, getPropertyById } from "@/lib/db/repo";
import type { Contact, ContactType } from "@/lib/data/contacts";
import { validateBuyerProfile, type BuyerProfile } from "@/lib/matching/profile";

export const maxDuration = 120;

interface ImportRowBody {
  name?: string;
  phone?: string;
  email?: string;
  type?: ContactType;
  zone?: string;
  budget?: string;
  buyerProfile?: Partial<BuyerProfile>;
}

const MAX_ROWS = 500;

/**
 * Importação em massa de contactos (CSV/Excel) — reutiliza a mesma RPC
 * atómica usada na criação individual (dedupe por telefone/email), uma linha
 * de cada vez. Devolve um resumo (criados/ligados/duplicados/erros) em vez de
 * falhar tudo por causa de uma linha má.
 *  POST { rows: ImportRowBody[], propertyId?: string }
 *
 * `propertyId` liga TODAS as linhas ao mesmo imóvel (ex.: exportação de uma
 * campanha "PI" do Facebook sobre um imóvel específico) — preenche zona e
 * tipologia por omissão quando a linha não as traz e fica registado na
 * cronologia de cada contacto, para rastreabilidade e qualificação.
 */
export async function POST(request: Request) {
  const session = await getSession();
  if (!session || session.viewingAs || session.demo) return NextResponse.json({ error: "Sessão inválida." }, { status: 401 });

  let body: { rows?: ImportRowBody[]; propertyId?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  const rows = Array.isArray(body.rows) ? body.rows : [];
  if (rows.length === 0) return NextResponse.json({ error: "Sem linhas para importar." }, { status: 400 });
  if (rows.length > MAX_ROWS) return NextResponse.json({ error: `Máximo de ${MAX_ROWS} linhas por importação.` }, { status: 422 });

  const property = body.propertyId ? await getPropertyById(String(body.propertyId)) : null;

  const admin = createAdminClient();
  const created: Contact[] = [];
  const enriched: Contact[] = [];
  let duplicates = 0;
  let failed = 0;

  for (const row of rows) {
    const name = (row.name ?? "").trim();
    if (!name) { failed++; continue; }
    const zone = row.zone || property?.municipality;
    const profileInput: Partial<BuyerProfile> = { ...row.buyerProfile };
    if (property?.typology && !profileInput.typologies) profileInput.typologies = [property.typology];
    if (property?.price && property.price > 0 && !profileInput.budgetMax) profileInput.budgetMax = property.price;
    let buyerProfile: BuyerProfile | undefined;
    if (Object.keys(profileInput).length > 0) {
      try { buyerProfile = validateBuyerProfile(profileInput); } catch { /* qualificação inválida: ignora, cria o contacto na mesma */ }
    }
    try {
      const { data, error } = await admin.rpc("save_contact_identity", {
        p_actor: session.agent.id,
        p_data: {
          name, phone: row.phone, email: row.email, type: row.type, zone, budget: row.budget,
          source: "importacao",
          ...(buyerProfile ? { buyerProfile } : {}),
        },
        p_lead: null,
      });
      if (error || data?.conflict) { duplicates++; continue; }
      let contactId: string | null = null;
      if (data.exists) {
        duplicates++;
        // Já existia (reimportação do mesmo ficheiro) — a RPC não altera
        // fichas existentes; preenche só o que faltar (nunca substitui o que
        // já estava guardado) para aproveitar a qualificação desta vez.
        const existing = data.contact as { id: string; type: string; buyer_profile?: Record<string, unknown> };
        contactId = existing.id;
        const existingProfile = existing.buyer_profile ?? {};
        const mergedProfile = buyerProfile ? { ...buyerProfile, ...Object.fromEntries(Object.entries(existingProfile).filter(([, v]) => v != null)) } : null;
        const profileChanged = mergedProfile && JSON.stringify(mergedProfile) !== JSON.stringify(existingProfile);
        const typeChanged = row.type && existing.type === "comprador" && row.type !== "comprador";
        if (profileChanged || typeChanged) {
          const { data: updated, error: updateError } = await admin
            .from("contacts")
            .update({
              ...(profileChanged ? { buyer_profile: mergedProfile } : {}),
              ...(typeChanged ? { type: row.type } : {}),
              updated_at: new Date().toISOString(),
            })
            .eq("id", existing.id)
            .select("*")
            .single();
          if (!updateError && updated) enriched.push(mapContact(updated));
        }
      } else {
        contactId = String((data.contact as { id: string }).id);
        created.push(mapContact(data.contact));
      }
      if (property && contactId) {
        await admin.from("contact_activities").insert({
          contact_id: contactId,
          type: "lead",
          title: `Lead da campanha — imóvel ${property.reference}`,
          body: property.title || null,
          actor_id: session.agent.id,
          actor_name: session.agent.name,
          property_ref: property.reference,
        });
        // Etiqueta visível na lista/ficha do contacto — nunca substitui uma
        // associação já existente (ex.: reimportação do mesmo ficheiro).
        const { data: updatedOrigin } = await admin
          .from("contacts")
          .update({ origin_property_id: property.id, origin_property_ref: property.reference })
          .eq("id", contactId)
          .is("origin_property_id", null)
          .select("*")
          .maybeSingle();
        if (updatedOrigin) {
          const mapped = mapContact(updatedOrigin);
          const createdIdx = created.findIndex((c) => c.id === contactId);
          if (createdIdx >= 0) created[createdIdx] = mapped;
          else {
            const enrichedIdx = enriched.findIndex((c) => c.id === contactId);
            if (enrichedIdx >= 0) enriched[enrichedIdx] = mapped;
            else enriched.push(mapped);
          }
        }
      }
    } catch {
      failed++;
    }
  }

  return NextResponse.json({ created, enriched, duplicates, failed, total: rows.length });
}
