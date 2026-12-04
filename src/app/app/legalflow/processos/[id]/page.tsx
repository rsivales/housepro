import type { Metadata } from "next";
import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import { ArrowLeft, Scale, User } from "lucide-react";

import { getSession } from "@/lib/supabase/auth";
import { isStaff } from "@/lib/data/roles";
import { getLegalProcessById } from "@/lib/db/legal-flow";
import { PARTY_ROLE_LABEL, STATUS_LABEL } from "@/lib/data/legalflow";
import { InviteLawyerForm } from "@/components/legal/invite-lawyer-form";
import { cn } from "@/lib/utils";

export async function generateMetadata({ params }: { params: Promise<{ id: string }> }): Promise<Metadata> {
  const { id } = await params;
  const p = await getLegalProcessById(id);
  return { title: p ? `${p.ref} — LegalFlow` : "LegalFlow" };
}

export default async function LegalProcessoRealPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const session = await getSession();
  if (!session) redirect("/entrar");
  const proc = await getLegalProcessById(id);
  if (!proc) notFound();

  const canInvite = isStaff(session.agent) || session.agent.roleKey === "coordenador";
  const hasLawyer = proc.parties.some((p) => p.role === "advogado");

  return (
    <div className="min-h-dvh bg-background">
      <div className="mx-auto max-w-3xl px-4 py-8 sm:px-6">
        <Link href="/app/legalflow" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground">
          <ArrowLeft className="size-4" /> LegalFlow
        </Link>

        <div className="mt-4 flex flex-wrap items-center justify-between gap-3">
          <div>
            <h1 className="flex items-center gap-2 font-display text-2xl"><Scale className="size-6 text-primary" /> {proc.ref}</h1>
            <p className="text-sm text-muted-foreground">{proc.title || "Imóvel sem título"} {proc.address && `— ${proc.address}`}</p>
          </div>
          <span className={cn("inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium", STATUS_LABEL[proc.status].badge)}>
            {STATUS_LABEL[proc.status].label}
          </span>
        </div>

        <p className="mt-4 rounded-lg bg-secondary/40 px-3 py-2 text-xs text-muted-foreground">
          Processo real, criado automaticamente quando o negócio entrou em CPCV. A construção do CPCV
          (versões, revisão, assinatura) ainda não está ligada a este processo — chega numa fase seguinte.
        </p>

        <section className="mt-6">
          <h2 className="font-display text-lg">Participantes</h2>
          <div className="mt-2 space-y-2">
            {proc.parties.length === 0 && <p className="text-sm text-muted-foreground">Ainda sem participantes.</p>}
            {proc.parties.map((party) => (
              <div key={party.id} className="flex items-center justify-between gap-3 rounded-xl border bg-card px-3 py-2">
                <div className="flex items-center gap-2">
                  <User className="size-4 text-muted-foreground" />
                  <div>
                    <p className="text-sm font-medium">{party.name}</p>
                    <p className="text-xs text-muted-foreground">
                      {PARTY_ROLE_LABEL[party.role]}
                      {party.nrOrdem && ` · Ordem ${party.nrOrdem}`}
                    </p>
                  </div>
                </div>
                {party.hasAccessLink && <span className="text-xs text-primary">Acesso externo ativo</span>}
              </div>
            ))}
          </div>
        </section>

        {canInvite && (
          <section className="mt-6">
            <h2 className="font-display text-lg">{hasLawyer ? "Convidar outro advogado" : "Associar advogado/solicitador"}</h2>
            <p className="text-sm text-muted-foreground">Gera um link de acesso só para este processo — nunca dá acesso aos restantes negócios da agência.</p>
            <div className="mt-3 max-w-sm">
              <InviteLawyerForm processId={proc.id} />
            </div>
          </section>
        )}
      </div>
    </div>
  );
}
