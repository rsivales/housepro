import { NextResponse } from "next/server";

import { getSession } from "@/lib/supabase/auth";
import { createAdminClient, hasServiceRole } from "@/lib/supabase/admin";
import { authorizedAgency } from "@/lib/db/agency-finance";

export async function GET(request: Request) {
  const session = await getSession();
  const id = new URL(request.url).searchParams.get("id") ?? "";
  if (!session || session.demo || !hasServiceRole() || !id) return new Response(null, { status: 403 });
  const db = createAdminClient();
  const { data: doc } = await db
    .from("agent_documents")
    .select("agent_id,agency_id,file_path,file_name")
    .eq("id", id)
    .maybeSingle();
  if (!doc) return new Response(null, { status: 404 });
  if (session.agent.id !== doc.agent_id) {
    try {
      await authorizedAgency(session.agent, doc.agency_id);
    } catch {
      return new Response(null, { status: 403 });
    }
  }
  const { data: signed } = await db.storage
    .from("agent-documents")
    .createSignedUrl(doc.file_path, 60, { download: doc.file_name });
  if (!signed) return new Response(null, { status: 503 });
  return NextResponse.redirect(signed.signedUrl, { headers: { "Cache-Control": "private, no-store" } });
}
