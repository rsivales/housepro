import { formatEuro } from "@/lib/format";

export interface LadderBand {
  upTo: number | null;
  withCompany: number;
  withoutCompany: number;
}

function bandLabel(band: LadderBand, prevUpTo: number): string {
  if (band.upTo === null) return `A partir de ${formatEuro(prevUpTo)}`;
  if (prevUpTo === 0) return `Inferior a ${formatEuro(band.upTo)}`;
  return `De ${formatEuro(prevUpTo)} a ${formatEuro(band.upTo - 0.01)}`;
}

/** Tabela de patamares de faturação vs. % do agente — igual para broker e agente. */
export function CommissionLadderTable({ ladder, highlight }: { ladder: LadderBand[]; highlight?: "withCompany" | "withoutCompany" }) {
  let prevUpTo = 0;
  return (
    <div className="overflow-x-auto">
      <table className="w-full min-w-[480px] text-left text-sm">
        <thead>
          <tr>
            {["Faturação no ciclo de 12 meses", "Com empresa", "Sem empresa"].map((x) => (
              <th key={x} className="p-3">
                {x}
              </th>
            ))}
          </tr>
        </thead>
        <tbody>
          {ladder.map((band, i) => {
            const label = bandLabel(band, prevUpTo);
            prevUpTo = band.upTo ?? prevUpTo;
            return (
              <tr key={i} className="border-t">
                <td className="p-3">{label}</td>
                <td className={`p-3 ${highlight === "withCompany" ? "font-semibold text-primary" : ""}`}>{band.withCompany}%</td>
                <td className={`p-3 ${highlight === "withoutCompany" ? "font-semibold text-primary" : ""}`}>{band.withoutCompany}%</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}
