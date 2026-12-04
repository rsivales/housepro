import { NextResponse } from "next/server";

import { getSession } from "@/lib/supabase/auth";
import { isStaff } from "@/lib/data/roles";
import { inviteLawyerToProcess } from "@/lib/db/legal-flow";

/**
 * Convida um advogado/solicitador para UM processo jurídico — acesso externo
 * por token, nunca pelo login interno da equipa (decisão de 30/11: um
 * profissional sem contrato não deve ver negócios que não são seus).
 *  POST { name, email?, nrOrdem }
 */
export async function POST(
  request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  const session = await getSession();
  if (!session || session.demo || session.viewingAs) {
    return NextResponse.json({ error: "Sessão inválida." }, { status: 401 });
  }
  if (!isStaff(session.agent)) {
    return NextResponse.json({ error: "sem_permissao" }, { status: 403 });
  }

  const { id } = await params;
  let body: { name?: string; email?: string; nrOrdem?: string };
  try {
    body = await request.json();
  } catch {
    return NextResponse.json({ error: "invalid_json" }, { status: 400 });
  }
  if (!body.name?.trim() || !body.nrOrdem?.trim()) {
    return NextResponse.json({ error: "Falta o nome ou o nº da Ordem." }, { status: 400 });
  }

  const result = await inviteLawyerToProcess(id, {
    name: body.name,
    email: body.email,
    nrOrdem: body.nrOrdem,
  });
  if ("error" in result) {
    return NextResponse.json(result, { status: result.error === "not_found" ? 404 : 400 });
  }
  return NextResponse.json({ ok: true, link: `/advogado/${result.token}` });
}
