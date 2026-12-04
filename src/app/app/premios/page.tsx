"use client";

import * as React from "react";
import Link from "next/link";
import {
  ArrowLeft, Lock, Quote, Trophy, Star, TrendingUp, BadgeCheck,

} from "lucide-react";

import { GoalsManager } from "@/components/goals/goals-manager";
import { PrizeEmblem } from "@/components/premios/prize-emblem";
import { cn } from "@/lib/utils";
import { formatEuro } from "@/lib/format";
import {
  prizesFor, earnedPrizes, currentPrize, nextPrize, quoteForLevel,
  type Prize, type PrizeTrack,
} from "@/lib/data/prizes";
import { readPrizeArt, type PrizeArtMap } from "@/lib/data/prize-art";

export default function PremiosPage() {
  const [totals,setTotals] = React.useState({faturacao:0,angariacao:0});
  const [track, setTrack] = React.useState<PrizeTrack>("faturacao");
  const [art, setArt] = React.useState<PrizeArtMap>({});
  React.useEffect(() => {
    setArt(readPrizeArt());
    // Artes globais (Supabase) têm prioridade — as que todos veem.
    fetch("/api/brand/prize-art")
      .then((r) => r.json())
      .then((d) => { if (d?.art) setArt((prev) => ({ ...prev, ...d.art })); })
      .catch(() => {});
  }, []);

  const value = track === "faturacao" ? totals.faturacao : totals.angariacao;
  const fmt = (n: number) => (track === "faturacao" ? formatEuro(n) : `${n}`);

  const list = prizesFor(track);
  const earned = earnedPrizes(value, track);
  const cur = currentPrize(value, track);
  const { next, progressPct, remaining } = nextPrize(value, track);
  const quote = quoteForLevel(earned.length);

  return (
    <div className="min-h-dvh bg-background">
      <div className="mx-auto max-w-4xl px-4 py-8 sm:px-6">
        <Link href="/app" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground transition-colors hover:text-foreground">
          <ArrowLeft className="size-4" /> Área do consultor
        </Link>

        <h1 className="mt-4 flex items-center gap-2 font-display text-3xl">
          <Trophy className="size-7 text-gold" /> Objetivos &amp; Prémios
        </h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Metas pessoais, desafios da equipa e conquistas com resultados reais.
        </p>

        <GoalsManager onProgress={setTotals}/>

        {/* Alternador de trilha */}
        <div className="mt-8 inline-flex rounded-lg border p-1">
          {(["faturacao", "angariacao"] as const).map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => setTrack(t)}
              className={cn(
                "rounded-md px-4 py-1.5 text-sm font-medium transition-colors",
                track === t ? "bg-primary text-primary-foreground" : "text-muted-foreground hover:text-foreground"
              )}
            >
              {t === "faturacao" ? "Faturação" : "Angariação"}
            </button>
          ))}
        </div>

        {/* ── PRÉMIO ATUAL (hero premium, escuro) ────────────── */}
        <div className="mt-4 overflow-hidden rounded-3xl border border-white/10 shadow-xl">
          <div className="relative p-6 text-[#f3ead2] sm:p-8"
               style={{ background: "radial-gradient(120% 120% at 70% -10%, #2a2620 0%, #14120e 55%, #0c0b09 100%)" }}>
            <div className="flex flex-col items-center gap-6 sm:flex-row">
              <PrizeMedal prize={cur} art={cur ? art[cur.artKey ?? cur.name] : undefined} earned big />
              <div className="min-w-0 text-center sm:text-left">
                <p className="text-xs uppercase tracking-[0.18em] text-[#c9a13b]">
                  {cur ? "Patamar atual" : "A caminho do primeiro prémio"}
                </p>
                <p className="font-display text-4xl leading-tight" style={{ color: "#e9d9a8" }}>{cur?.name ?? "Arranque"}</p>
                <p className="mt-1.5 text-sm text-[#c8bfa6]">{cur?.tagline ?? "A tua primeira conquista está ao virar da esquina."}</p>
              </div>
            </div>

            {next && (
              <div className="mt-7">
                <div className="flex items-center justify-between text-sm text-[#c8bfa6]">
                  <span>Próximo: <strong className="text-[#e9d9a8]">{next.name}</strong></span>
                  <span>faltam {fmt(remaining)}</span>
                </div>
                <div className="mt-2 h-2.5 overflow-hidden rounded-full bg-white/10">
                  <div className="h-full rounded-full transition-all"
                       style={{ width: `${progressPct}%`, background: "linear-gradient(90deg,#c9a13b,#f0d67e)" }} />
                </div>
              </div>
            )}
          </div>
          <div className="flex items-start gap-3 bg-card p-5">
            <Quote className="size-5 shrink-0 text-gold" />
            <p className="font-display text-lg italic leading-snug">{quote}</p>
          </div>
        </div>

        {/* ── ESCADA DE PRÉMIOS ──────────────────────────────── */}
        <h2 className="mt-8 font-display text-xl">Escada de prémios</h2>
        <div className="mt-4 grid gap-3 sm:grid-cols-2">
          {list.map((p) => {
            const isEarned = value >= p.threshold;
            const isNext = next?.threshold === p.threshold;
            return (
              <div
                key={p.threshold}
                className={cn(
                  "flex items-center gap-3 rounded-2xl border p-3.5 shadow-sm transition-colors",
                  isEarned ? "bg-card" : "bg-secondary/30",
                  isNext && "ring-2 ring-gold"
                )}
              >
                <PrizeMedal prize={p} art={art[p.artKey ?? p.name]} earned={isEarned} />
                <div className="min-w-0 flex-1">
                  <div className="flex items-center gap-2">
                    <p className={cn("font-medium", !isEarned && "text-muted-foreground")}>{p.name}</p>
                    {isNext && <span className="rounded-full bg-gold/15 px-2 py-0.5 text-[11px] font-medium text-gold">a seguir</span>}
                  </div>
                  <p className="text-xs text-muted-foreground">{fmt(p.threshold)}</p>
                </div>
                {isEarned ? <BadgeCheck className="size-5 shrink-0 text-primary" /> : <Lock className="size-4 shrink-0 text-muted-foreground" />}
              </div>
            );
          })}
        </div>

        {/* ── HALL DA FAMA ───────────────────────────────────── */}
        <h2 className="mt-10 flex items-center gap-2 font-display text-xl">
          <Star className="size-5 text-gold" /> Hall da fama
        </h2>
        <p className="mt-1 text-sm text-muted-foreground">
          A cronologia das tuas conquistas. Fica para sempre — o reset anual não a apaga.
        </p>
        {earned.length > 0 ? (
          <ol className="mt-5 space-y-0">
            {[...earned].reverse().map((p, i) => {
              const last = i === earned.length - 1;
              return (
                <li key={p.threshold} className="flex gap-4">
                  <div className="flex flex-col items-center">
                    <PrizeMedal prize={p} art={art[p.artKey ?? p.name]} earned small />
                    {!last && <span className="my-1 w-0.5 flex-1 bg-border" />}
                  </div>
                  <div className={cn("pb-6", last && "pb-0")}>
                    <p className="font-medium">{p.name}</p>
                    <p className="text-sm text-muted-foreground">{p.tagline}</p>
                    <p className="mt-0.5 text-xs text-muted-foreground">Conquistado ao atingir {fmt(p.threshold)}</p>
                  </div>
                </li>
              );
            })}
          </ol>
        ) : (
          <p className="mt-4 rounded-xl border border-dashed p-6 text-center text-muted-foreground">
            Ainda sem conquistas neste ciclo. A primeira está quase!
          </p>
        )}

        <p className="mt-6 rounded-xl border bg-secondary/40 p-4 text-xs text-muted-foreground">
          As artes dos prémios são carregáveis pela marca em{" "}
          <Link href="/admin/premios" className="text-primary hover:underline">/admin/premios</Link>{" "}
          — carrega os teus troféus dedicados e aparecem aqui e na montra pública.
        </p>
      </div>
    </div>
  );
}

/** Medalha do prémio — arte carregada (render) ou medalha dourada premium. */
function PrizeMedal({ prize, art, earned, big, small }: { prize?: Prize; art?: string; earned?: boolean; big?: boolean; small?: boolean }) {
  const dim = big ? 96 : small ? 40 : 52;
  const src = art ?? prize?.image;

  if (src) {
    return (
      <span
        className={cn("block shrink-0 overflow-hidden rounded-2xl border", !earned && "opacity-40 grayscale")}
        style={{ width: dim, height: dim, borderColor: "#c9a13b55", background: "#111" }}
      >
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src={src} alt={prize?.name ?? ""} className="size-full object-cover" />
      </span>
    );
  }

  return <PrizeEmblem prize={prize} size={dim} earned={earned} />;
}
