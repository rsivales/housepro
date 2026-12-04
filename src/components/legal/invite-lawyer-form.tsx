"use client";

import * as React from "react";
import { Link2, Loader2 } from "lucide-react";

import { Button } from "@/components/ui/button";

const box =
  "w-full rounded-md border border-input bg-transparent px-2.5 py-2 text-sm outline-none focus-visible:border-ring focus-visible:ring-[3px] focus-visible:ring-ring/40";

export function InviteLawyerForm({ processId }: { processId: string }) {
  const [name, setName] = React.useState("");
  const [email, setEmail] = React.useState("");
  const [nrOrdem, setNrOrdem] = React.useState("");
  const [busy, setBusy] = React.useState(false);
  const [link, setLink] = React.useState<string | null>(null);
  const [error, setError] = React.useState<string | null>(null);

  async function submit() {
    setBusy(true);
    setError(null);
    try {
      const res = await fetch(`/api/legal/processes/${processId}/convidar-advogado`, {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ name, email: email || undefined, nrOrdem }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error ?? "Não foi possível convidar.");
      setLink(`${window.location.origin}${data.link}`);
    } catch (e) {
      setError(e instanceof Error ? e.message : "Erro ao convidar.");
    } finally {
      setBusy(false);
    }
  }

  if (link) {
    return (
      <div className="rounded-xl border bg-secondary/30 p-3 text-sm">
        <p className="flex items-center gap-1.5 font-medium"><Link2 className="size-4 text-primary" /> Link de acesso gerado</p>
        <p className="mt-1 break-all text-xs text-muted-foreground">{link}</p>
        <p className="mt-1 text-xs text-muted-foreground">Partilha este link com o advogado/solicitador — só dá acesso a este processo.</p>
      </div>
    );
  }

  return (
    <div className="space-y-2">
      <input className={box} placeholder="Nome do advogado/solicitador" value={name} onChange={(e) => setName(e.target.value)} />
      <input className={box} placeholder="Email (opcional)" value={email} onChange={(e) => setEmail(e.target.value)} />
      <input className={box} placeholder="Nº da Ordem / cédula profissional" value={nrOrdem} onChange={(e) => setNrOrdem(e.target.value)} />
      {error && <p className="text-xs text-destructive">{error}</p>}
      <Button size="sm" disabled={busy || !name.trim() || !nrOrdem.trim()} onClick={submit}>
        {busy && <Loader2 className="size-4 animate-spin" />} Gerar link de acesso
      </Button>
    </div>
  );
}
