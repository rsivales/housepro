import { createHash, randomUUID } from "node:crypto";
import { NextResponse } from "next/server";

import { getSession } from "@/lib/supabase/auth";
import { createAdminClient, hasServiceRole } from "@/lib/supabase/admin";
import { authorizedAgency } from "@/lib/db/agency-finance";

export const runtime = "nodejs";
export const dynamic = "force-dynamic";

const KINDS = ["contrato_angariador", "dados_agente", "outro"];
const MIME_EXT: Record<string, string> = {
  "application/pdf": "pdf",
  "image/jpeg": "jpg",
  "image/png": "png",
  "image/webp": "webp",
};

function detectedMime(bytes: Uint8Array) {
  if (Buffer.from(bytes.slice(0, 5)).toString() === "%PDF-") return "application/pdf";
  if (bytes[0] === 0xff && bytes[1] === 0xd8 && bytes[2] === 0xff) return "image/jpeg";
  if (Buffer.from(bytes.slice(0, 8)).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10])))
    return "image/png";
  if (
    Buffer.from(bytes.slice(0, 4)).toString() === "RIFF" &&
    Buffer.from(bytes.slice(8, 12)).toString() === "WEBP"
  )
    return "image/webp";
  return null;
}

export async function GET(request: Request) {
  const session = await getSession();
  if (!session || session.demo) return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  const agentId = new URL(request.url).searchParams.get("agentId") ?? "";
  if (!agentId) return NextResponse.json({ error: "missing_agent" }, { status: 400 });
  if (!hasServiceRole()) return NextResponse.json({ documents: [] });
  const db = createAdminClient();
  const { data: profile } = await db.from("profiles").select("id,agency_id").eq("id", agentId).maybeSingle();
  if (!profile) return NextResponse.json({ error: "not_found" }, { status: 404 });
  if (session.agent.id !== agentId) {
    try {
      await authorizedAgency(session.agent, profile.agency_id);
    } catch {
      return NextResponse.json({ error: "forbidden" }, { status: 403 });
    }
  }
  const { data, error } = await db
    .from("agent_documents")
    .select("id,kind,file_name,created_at")
    .eq("agent_id", agentId)
    .order("created_at", { ascending: false });
  if (error) return NextResponse.json({ error: "unavailable" }, { status: 500 });
  return NextResponse.json({ documents: data ?? [] });
}

export async function POST(request: Request) {
  if (!hasServiceRole())
    return NextResponse.json({ error: "Serviço indisponível." }, { status: 503 });
  const session = await getSession();
  if (!session || session.demo || session.viewingAs)
    return NextResponse.json({ error: "Sessão inválida." }, { status: 401 });

  const length = Number(request.headers.get("content-length") ?? 0);
  if (length > 8_500_000)
    return NextResponse.json({ error: "Use um documento até 8 MB." }, { status: 413 });
  const form = await request.formData().catch(() => null);
  const agencyId = String(form?.get("agencyId") ?? "");
  const agentId = String(form?.get("agentId") ?? "");
  const kind = String(form?.get("kind") ?? "");
  const file = form?.get("file");
  if (!agencyId || !agentId || !KINDS.includes(kind))
    return NextResponse.json({ error: "Pedido inválido." }, { status: 422 });

  try {
    await authorizedAgency(session.agent, agencyId);
  } catch {
    return NextResponse.json({ error: "Sem acesso ao comissionamento desta agência." }, { status: 403 });
  }
  const db = createAdminClient();
  const { data: profile } = await db
    .from("profiles")
    .select("id")
    .eq("id", agentId)
    .eq("agency_id", agencyId)
    .maybeSingle();
  if (!profile) return NextResponse.json({ error: "Agente não pertence a esta agência." }, { status: 404 });

  if (!(file instanceof File) || file.size === 0 || file.size > 8 * 1024 * 1024)
    return NextResponse.json(
      { error: "Carregue o documento em PDF, JPG, PNG ou WebP, até 8 MB." },
      { status: 422 },
    );
  const bytes = new Uint8Array(await file.arrayBuffer());
  const mime = detectedMime(bytes);
  if (!mime)
    return NextResponse.json({ error: "Formato não reconhecido. Use PDF, JPG, PNG ou WebP." }, { status: 422 });
  const hash = createHash("sha256").update(bytes).digest("hex").slice(0, 12);
  const path = `${agencyId}/${agentId}/${randomUUID()}-${hash}.${MIME_EXT[mime]}`;

  const { error: uploadError } = await db.storage
    .from("agent-documents")
    .upload(path, bytes, { contentType: mime, upsert: false });
  if (uploadError)
    return NextResponse.json({ error: "Não foi possível guardar o documento." }, { status: 503 });

  const { data: inserted, error } = await db
    .from("agent_documents")
    .insert({
      agent_id: agentId,
      agency_id: agencyId,
      kind,
      file_path: path,
      file_name: file.name.slice(0, 200) || "documento",
      uploaded_by: session.agent.id,
    })
    .select("id")
    .single();
  if (error || !inserted) {
    await db.storage.from("agent-documents").remove([path]);
    return NextResponse.json({ error: "Não foi possível registar o documento." }, { status: 500 });
  }
  return NextResponse.json({ ok: true, id: inserted.id });
}

export async function DELETE(request: Request) {
  if (!hasServiceRole())
    return NextResponse.json({ error: "Serviço indisponível." }, { status: 503 });
  const session = await getSession();
  if (!session || session.demo || session.viewingAs)
    return NextResponse.json({ error: "Sessão inválida." }, { status: 401 });
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!id) return NextResponse.json({ error: "missing_id" }, { status: 400 });
  const db = createAdminClient();
  const { data: doc } = await db
    .from("agent_documents")
    .select("id,agency_id,file_path")
    .eq("id", id)
    .maybeSingle();
  if (!doc) return NextResponse.json({ error: "not_found" }, { status: 404 });
  try {
    await authorizedAgency(session.agent, doc.agency_id);
  } catch {
    return NextResponse.json({ error: "forbidden" }, { status: 403 });
  }
  await db.storage.from("agent-documents").remove([doc.file_path]);
  const { error } = await db.from("agent_documents").delete().eq("id", id);
  if (error) return NextResponse.json({ error: "Não foi possível remover o documento." }, { status: 500 });
  return NextResponse.json({ ok: true });
}
