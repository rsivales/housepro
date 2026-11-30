import {commissionCycles} from "@/lib/db/commission-management";
import {cycleProgress} from "@/lib/data/commission-cycle";
import { DEMO_DATA_ENABLED } from "@/lib/demo-data";
import type { Metadata } from "next";
import Link from "next/link";
import { redirect } from "next/navigation";
import { ArrowLeft, Coins, Network, TrendingUp } from "lucide-react";

import { getSession } from "@/lib/supabase/auth";
import { getAfilhadosTree, getAgentCompanyValidated } from "@/lib/db/repo";
import { agentPrefixOf } from "@/lib/data/mock";
import { affiliateCode } from "@/lib/codes";
import { computeLeg, currentTierLabel } from "@/lib/commission/tiers";
import { readCommissionRegime } from "@/lib/db/commission-regime";
import { DEFAULT_REGIME, regimeForCalculator } from "@/lib/data/commission-regime";
import { formatEuro } from "@/lib/format";
import type { AfilhadoNode } from "@/lib/data/afilhados";
import { CommissionLadderTable } from "@/components/commission/ladder-table";

export const metadata: Metadata = { title: "Comissões" };

interface Linha {
  code: string;
  name: string;
  generation: number;
  position: number;
  monthlyGross: number;
  pct: number;
  override: number;
}

/** Percorre a árvore por gerações e produz uma linha por afilhado, com código. */
function linhas(root: AfilhadoNode, prefix: string, tiers: number[]): Linha[] {
  const out: Linha[] = [];
  let frontier = root.children;
  let level = 1;
  while (frontier.length && level <= tiers.length) {
    frontier.forEach((node, i) => {
      const pct = tiers[level - 1] ?? 0;
      const override = node.active && !node.inactive ? (node.monthlyGross * pct) / 100 : 0;
      out.push({
        code: affiliateCode(prefix, level, i + 1),
        name: node.inactive ? `${node.name} (saiu)` : node.name,
        generation: level,
        position: i + 1,
        monthlyGross: node.monthlyGross,
        pct,
        override,
      });
    });
    frontier = frontier.flatMap((n) => n.children);
    level += 1;
  }
  return out;
}

// Fallback de exemplo quando ainda não há faturação real acumulada.
const DEMO_FATURACAO = 72000;

export default async function ComissoesPage() {
  const session = await getSession();
  if (!session) redirect("/entrar");
  const { agent } = session;
  const regime = !session.demo && agent.agencyId ? (await readCommissionRegime(agent.agencyId)).plan : DEFAULT_REGIME;
  const cycle=!session.demo?(await commissionCycles([agent.id]))[0]:undefined;
  const progress=cycle?cycleProgress(cycle):null;
  const calculatorPlan = regimeForCalculator(regime);

  const prefix = agentPrefixOf(agent.id);
  const root = await getAfilhadosTree(agent.id, agent.name);
  const rows = linhas(root, prefix, regime.overrideTiers);
  const overrideTotal = rows.reduce((s, r) => s + r.override, 0);

  // Faturação REAL do ciclo = monthly_gross do próprio agente (creditado pelo
  // fecho de negócios). Cai no exemplo só enquanto não houver dados reais.
  const faturacaoReal = root.monthlyGross;
  const dadosReais = faturacaoReal > 0;
  const faturacao = dadosReais ? faturacaoReal : DEMO_DATA_ENABLED ? DEMO_FATURACAO : 0;

  // Repartição pessoal (com empresa validada, para o exemplo).
  const hasValidatedCompany = await getAgentCompanyValidated(agent.id);
  const leg = computeLeg({
    legCommission: faturacao,
    priorFaturacao: 0,
    priorAgencyTake: 0,
    hasValidatedCompany,
  }, calculatorPlan);

  const byGen = Array.from({ length: regime.overrideTiers.length }, (_, i) => {
    const gen = i + 1;
    const gr = rows.filter((r) => r.generation === gen);
    return { gen, pct: regime.overrideTiers[i] ?? 0, count: gr.length, total: gr.reduce((s, r) => s + r.override, 0) };
  });

  return (
    <div className="min-h-dvh bg-background">
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        <Link href="/app" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground">
          <ArrowLeft className="size-4" /> Área do consultor
        </Link>

        <h1 className="mt-4 flex items-center gap-2 font-display text-3xl">
          <Coins className="size-7 text-primary" /> Comissões
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Faturação registada e simulação de override segundo o regime atual da agência.
          O teu código: <span className="font-mono text-foreground">{prefix}</span>
        </p>
        <span
          className={
            "mt-2 inline-flex items-center gap-1.5 rounded-full px-2.5 py-1 text-xs font-medium " +
            (dadosReais ? "bg-primary/10 text-primary" : "bg-secondary text-muted-foreground")
          }
        >
          {dadosReais ? "Dados reais (fecho de negócios)" : DEMO_DATA_ENABLED ? "Exemplo — sem faturação real ainda" : "Sem faturação registada"}
        </span>

        {cycle&&<section className="mt-4 rounded-xl border bg-card p-4 text-sm"><p><strong>Ciclo de 12 meses:</strong> {cycle.cycleStart} a {cycle.cycleEnd} · reinicia em {progress?.daysLeft} dias.</p><p className="mt-2">Entrada {cycle.joinedOn} · {cycle.dateConfirmed?"confirmada pela Marca":"provisória (data de registo), a confirmar pelo broker"}. {cycle.proProducer?"Pro Producer aprovado · 80%.":`Comissão atual para nova faturação: ${progress?.rate}%.`}</p><p className="mt-2 text-muted-foreground">O acumulado reinicia no aniversário. Os fechos anteriores mantêm os valores registados. Qualquer exceção carece de autorização da Marca.</p></section>}
        {/* Resumo pessoal */}
        <div className="mt-6 grid gap-4 sm:grid-cols-3">
          <div className="rounded-2xl border bg-card p-5 shadow-sm">
            <p className="flex items-center gap-1.5 text-xs uppercase tracking-wide text-muted-foreground">
              <TrendingUp className="size-3.5" /> Faturação (ciclo)
            </p>
            <p className="mt-1 font-display text-2xl tabular-nums">{formatEuro(faturacao)}</p>
            <p className="text-xs text-muted-foreground">Patamar {cycle?`${progress?.rate}%${cycle.proProducer?" · Pro Producer":""}`:currentTierLabel(faturacao, calculatorPlan)}</p>
          </div>
          <div className="rounded-2xl border bg-card p-5 shadow-sm">
            <p className="text-xs uppercase tracking-wide text-muted-foreground">Líquido pessoal (est.)</p>
            <p className="mt-1 font-display text-2xl tabular-nums">{formatEuro(leg.agentNet)}</p>
            <p className="text-xs text-muted-foreground">{leg.agentSplitPct.toFixed(0)}% após deduções</p>
          </div>
          <div className="rounded-2xl border bg-primary p-5 text-primary-foreground shadow-sm">
            <p className="flex items-center gap-1.5 text-xs uppercase tracking-wide text-primary-foreground/80">
              <Network className="size-3.5" /> Override estimado (regime atual)
            </p>
            <p className="mt-1 font-display text-2xl tabular-nums">{formatEuro(overrideTotal)}</p>
            <p className="text-xs text-primary-foreground/80">{rows.length} afilhados</p>
          </div>
        </div>

        {/* Patamares de faturação */}
        <h2 className="mt-8 font-display text-xl">Patamares de comissão da agência</h2>
        <p className="mt-1 text-sm text-muted-foreground">
          Regime em vigor, aprovado pela Marca. A tua coluna em destaque é {hasValidatedCompany ? "«Com empresa»" : "«Sem empresa»"}, segundo a validação registada.
        </p>
        <div className="mt-3 rounded-2xl border bg-card p-1">
          <CommissionLadderTable ladder={regime.ladder} highlight={hasValidatedCompany ? "withCompany" : "withoutCompany"} />
        </div>

        {/* Por geração */}
        <h2 className="mt-8 font-display text-xl">Simulação por geração</h2>
        <div className="mt-3 grid gap-3 sm:grid-cols-4">
          {byGen.map((g) => (
            <div key={g.gen} className="rounded-2xl border bg-card p-4 shadow-sm">
              <p className="text-xs text-muted-foreground">Geração {g.gen} · {g.pct}%</p>
              <p className="mt-1 font-display text-xl tabular-nums">{formatEuro(g.total)}</p>
              <p className="text-xs text-muted-foreground">{g.count} pessoa(s)</p>
            </div>
          ))}
        </div>

        {/* Detalhe por código */}
        <h2 className="mt-8 font-display text-xl">Detalhe por código</h2>
        <div className="mt-3 overflow-x-auto rounded-2xl border bg-card shadow-sm">
          <table className="w-full min-w-[560px] text-sm">
            <thead>
              <tr className="border-b text-left text-xs uppercase tracking-wide text-muted-foreground">
                <th className="px-4 py-3 font-medium">Código</th>
                <th className="px-4 py-3 font-medium">Afilhado</th>
                <th className="px-4 py-3 font-medium">Ger.</th>
                <th className="px-4 py-3 text-right font-medium">Faturação</th>
                <th className="px-4 py-3 text-right font-medium">%</th>
                <th className="px-4 py-3 text-right font-medium">Override</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.code} className="border-b last:border-none">
                  <td className="px-4 py-3 font-mono text-xs">{r.code}</td>
                  <td className="px-4 py-3">{r.name}</td>
                  <td className="px-4 py-3 tabular-nums">{r.generation}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{formatEuro(r.monthlyGross)}</td>
                  <td className="px-4 py-3 text-right tabular-nums">{r.pct}%</td>
                  <td className="px-4 py-3 text-right font-medium tabular-nums">{r.override > 0 ? formatEuro(r.override) : "—"}</td>
                </tr>
              ))}
              <tr className="bg-secondary/40 font-medium">
                <td className="px-4 py-3" colSpan={5}>Total estimado</td>
                <td className="px-4 py-3 text-right font-display tabular-nums">{formatEuro(overrideTotal)}</td>
              </tr>
            </tbody>
          </table>
        </div>

        <p className="mt-6 rounded-xl border bg-secondary/40 p-4 text-xs text-muted-foreground">
          Cada linha é identificável pelo código (<span className="font-mono">{prefix}A1G1</span> = 1.º afilhado
          direto…), o que permite auditar e detetar atribuições erradas de forma simples. Os afilhados que saíram
          mantêm a posição mas não geram override.
        </p>
      </div>
    </div>
  );
}
