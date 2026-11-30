"use client";
import { useEffect, useState } from "react";

interface AgentDocument {
  id: string;
  kind: string;
  file_name: string;
  created_at: string;
}

const KIND_LABEL: Record<string, string> = {
  contrato_angariador: "Contrato de angariador",
  dados_agente: "Dados do agente",
  outro: "Outro documento",
};
const day = (d: string) => new Date(d).toLocaleDateString("pt-PT");

export function AgentDocuments({ agencyId, agentId, readOnly }: { agencyId: string; agentId: string; readOnly: boolean }) {
  const [docs, setDocs] = useState<AgentDocument[] | null>(null);
  const [kind, setKind] = useState<keyof typeof KIND_LABEL>("contrato_angariador");
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");

  const load = async () => {
    try {
      const r = await fetch(`/api/agencies/agent-documents?agentId=${agentId}`);
      if (!r.ok) return;
      const j = await r.json();
      setDocs(j.documents ?? []);
    } catch {
      /* mantém o estado anterior */
    }
  };
  useEffect(() => {
    load();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [agentId]);

  async function upload() {
    if (!file) return;
    setBusy(true);
    setMessage("");
    try {
      const fd = new FormData();
      fd.append("agencyId", agencyId);
      fd.append("agentId", agentId);
      fd.append("kind", kind);
      fd.append("file", file);
      const r = await fetch("/api/agencies/agent-documents", { method: "POST", body: fd });
      const j = await r.json();
      if (!r.ok) throw new Error(j.error);
      setFile(null);
      setMessage("Documento carregado.");
      await load();
    } catch (e) {
      setMessage(e instanceof Error ? e.message : "Não foi possível carregar o documento.");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    if (!confirm("Remover este documento?")) return;
    const r = await fetch(`/api/agencies/agent-documents?id=${id}`, { method: "DELETE" });
    if (r.ok) await load();
  }

  return (
    <div className="border-t p-5">
      <h4 className="text-sm font-semibold">Documentos do agente</h4>
      <p className="mt-1 text-xs text-muted-foreground">Contrato de angariador e outros dados do agente, guardados em acesso privado.</p>
      <ul className="mt-3 space-y-2">
        {(docs ?? []).map((d) => (
          <li key={d.id} className="flex flex-wrap items-center justify-between gap-2 rounded-xl border p-3 text-sm">
            <span>
              <strong>{KIND_LABEL[d.kind] ?? d.kind}</strong> · {d.file_name} <span className="text-xs text-muted-foreground">({day(d.created_at)})</span>
            </span>
            <span className="flex gap-3">
              <a className="font-semibold text-primary" href={`/api/agencies/agent-documents/download?id=${d.id}`} target="_blank" rel="noreferrer">
                Abrir
              </a>
              {!readOnly && (
                <button type="button" onClick={() => remove(d.id)} className="font-semibold text-destructive">
                  Remover
                </button>
              )}
            </span>
          </li>
        ))}
        {docs && !docs.length && <li className="text-sm text-muted-foreground">Sem documentos carregados.</li>}
        {!docs && <li className="text-sm text-muted-foreground">A carregar…</li>}
      </ul>
      {!readOnly && (
        <div className="mt-4 flex flex-wrap items-end gap-3">
          <label className="text-sm">
            Tipo
            <select
              value={kind}
              onChange={(e) => setKind(e.target.value as keyof typeof KIND_LABEL)}
              className="mt-1 block min-h-11 rounded-xl border bg-background px-3"
            >
              {Object.entries(KIND_LABEL).map(([k, v]) => (
                <option key={k} value={k}>
                  {v}
                </option>
              ))}
            </select>
          </label>
          <input
            type="file"
            accept=".pdf,.jpg,.jpeg,.png,.webp"
            onChange={(e) => setFile(e.target.files?.[0] ?? null)}
            className="text-sm"
          />
          <button
            type="button"
            onClick={upload}
            disabled={busy || !file}
            className="min-h-11 rounded-xl bg-primary px-4 text-sm font-semibold text-primary-foreground disabled:opacity-50"
          >
            {busy ? "A carregar…" : "Carregar"}
          </button>
        </div>
      )}
      {message && (
        <p role="status" className="mt-2 text-sm">
          {message}
        </p>
      )}
    </div>
  );
}
