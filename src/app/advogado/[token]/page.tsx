import type { Metadata } from "next";
import { notFound } from "next/navigation";
import { Scale, User } from "lucide-react";

import { getLegalProcessPortalByToken } from "@/lib/db/legal-flow";
import { PARTY_ROLE_LABEL, STATUS_LABEL } from "@/lib/data/legalflow";
import { cn } from "@/lib/utils";

export const metadata: Metadata = { title: "Área do advogado — HousePro", robots: { index: false, follow: false } };

export default async function AdvogadoPortalPage({ params }: { params: Promise<{ token: string }> }) {
  const { token } = await params;
  const data = await getLegalProcessPortalByToken(token);
  if (!data) notFound();
  const { party, process } = data;

  return (
    <div className="hp min-h-dvh bg-[var(--card)] text-[var(--hp-navy)]">
      <header className="border-b bg-[var(--hp-navy)] text-white">
        <div className="mx-auto max-w-3xl px-4 py-5 sm:px-6">
          <p className="text-xs font-semibold uppercase tracking-wider text-white/70">Área profissional · HousePro</p>
          <h1 className="mt-1 flex items-center gap-2 font-display text-2xl sm:text-3xl"><Scale className="size-6" /> {process.ref}</h1>
          <p className="mt-1 text-sm text-white/85">{process.title || "Imóvel sem título"} {process.address && `— ${process.address}`}</p>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-8 px-4 py-8 sm:px-6">
        <section>
          <p className="text-sm text-[var(--hp-text-2)]">
            Bem-vindo(a), {party.name}{party.nrOrdem && ` (Ordem ${party.nrOrdem})`}. Este acesso é só para este
            processo.
          </p>
          <span className={cn("mt-2 inline-flex items-center rounded-full px-2.5 py-1 text-xs font-medium", STATUS_LABEL[process.status].badge)}>
            {STATUS_LABEL[process.status].label}
          </span>
        </section>

        <section>
          <h2 className="font-display text-xl text-[var(--hp-navy)]">Participantes</h2>
          <div className="mt-2 h-0.5 w-12 rounded bg-[var(--hp-red)]" />
          <div className="mt-4 space-y-2">
            {process.parties.map((p) => (
              <div key={p.id} className="flex items-center gap-3 rounded-xl border bg-white px-4 py-3">
                <User className="size-4 text-[var(--hp-text-2)]" />
                <div>
                  <p className="text-sm font-medium">{p.name}</p>
                  <p className="text-xs text-[var(--hp-text-2)]">{PARTY_ROLE_LABEL[p.role]}</p>
                </div>
              </div>
            ))}
          </div>
        </section>

        <p className="text-xs text-[var(--hp-text-2)]">
          Este acesso é privado e só de leitura por agora — não partilhe o link. A entrega de documentos,
          versões do CPCV e honorários chegam numa fase seguinte.
        </p>
      </main>
    </div>
  );
}
