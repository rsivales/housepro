import type { ContactType } from "@/lib/data/contacts";
import type { BuyerProfile } from "@/lib/matching/profile";

export interface ImportRow {
  name: string;
  phone?: string;
  email?: string;
  type?: ContactType;
  zone?: string;
  budget?: string;
  buyerProfile?: Pick<BuyerProfile, "timeframeMonths" | "hasHomeToSell" | "dependsOnSale" | "financing" | "needs">;
}

const HEADER_ALIASES: Record<string, keyof ImportRow> = {
  nome: "name",
  name: "name",
  nome_completo: "name",
  "full name": "name",
  full_name: "name",
  telefone: "phone",
  phone: "phone",
  telemovel: "phone",
  numero_de_telefone: "phone",
  numero_de_telemovel: "phone",
  phone_number: "phone",
  email: "email",
  "e-mail": "email",
  tipo: "type",
  type: "type",
  zona: "zone",
  zone: "zone",
  orcamento: "budget",
  budget: "budget",
};

const TYPE_ALIASES: Record<string, ContactType> = {
  comprador: "comprador",
  buyer: "comprador",
  "proprietario": "vendedor",
  vendedor: "vendedor",
  seller: "vendedor",
  investidor: "investidor",
  investor: "investidor",
  recrutamento: "recrutamento",
  fornecedor: "fornecedor",
  outro: "outro",
  other: "outro",
};

function stripAccents(s: string): string {
  return s.normalize("NFD").replace(/[̀-ͯ]/g, "");
}

function normalizeWords(s: string): string {
  return stripAccents(s.toLowerCase()).replace(/[_?-]/g, " ").replace(/\s+/g, " ").trim();
}

type QualKind = "timeframe_sell" | "timeframe_buy" | "has_home_to_sell" | "depends_on_sale" | "financing" | "property_type" | "location";

/** Formulários de leads (Meta Ads e afins) trazem sempre perguntas de
 *  qualificação com texto próprio de cada campanha — em vez de exigir um
 *  nome de coluna exato, reconhece por palavras-chave. */
function classifyQualHeader(normalized: string): QualKind | undefined {
  if (normalized.includes("quando") && normalized.includes("vender")) return "timeframe_sell";
  if (normalized.includes("quando") && normalized.includes("comprar")) return "timeframe_buy";
  if (normalized.includes("depende") && normalized.includes("venda")) return "depends_on_sale";
  if (normalized.includes("casa") && normalized.includes("vender")) return "has_home_to_sell";
  if (normalized.includes("credito") || normalized.includes("financiamento")) return "financing";
  if (normalized.includes("tipo") && normalized.includes("imovel")) return "property_type";
  if (normalized.includes("onde") || normalized.includes("localiza")) return "location";
  return undefined;
}

/** Colunas técnicas do Meta Ads (IDs internos, plataforma…) sem interesse
 *  nenhum para o consultor — tudo o resto que sobrar vai para as notas, para
 *  nunca se perder informação de nenhum formulário, seja qual for a pergunta. */
const TECHNICAL_HEADERS = new Set([
  "id", "ad_id", "adset_id", "campaign_id", "form_id", "is_organic", "platform", "priority",
]);

/** Extrai uma estimativa em meses de respostas como "até 3 meses", "dentro de
 *  3 a 6 meses", "mais de 6 meses" — nunca falha, só devolve undefined se não
 *  houver nenhum número na resposta (ex.: "só quero saber quanto vale"). */
function parseTimeframeMonths(value: string): number | undefined {
  const v = normalizeWords(value);
  const nums = (v.match(/\d+/g) ?? []).map(Number);
  if (nums.length === 0) return undefined;
  if (nums.length >= 2) return Math.round((nums[0] + nums[1]) / 2);
  const n = nums[0];
  if (v.includes("mais de") || v.includes("more than")) return n + 3;
  if (v.includes("ate") || v.includes("menos de") || v.includes("less than") || v.includes("up to")) return Math.max(1, n - 1);
  return n;
}

function parseYesNo(value: string): boolean | undefined {
  const v = normalizeWords(value);
  if (v.includes("sim") || v === "yes" || v.includes("yes")) return true;
  if (v.includes("nao") || v === "no" || v.includes("no ")) return false;
  return undefined;
}

function parseFinancing(value: string): BuyerProfile["financing"] | undefined {
  const v = normalizeWords(value);
  if (v.includes("aprovado")) return "aprovado";
  if (v.includes("analise")) return "em_analise";
  if (v.includes("proprio") || v.includes("capita")) return "capitais_proprios";
  if (v.includes("credito") || v.includes("financiamento")) return "por_iniciar";
  return undefined;
}

/** Linha de CSV/TSV em campos, respeitando aspas simples (",", "campo com, vírgula"). */
function splitLine(line: string, sep: string): string[] {
  const out: string[] = [];
  let cur = "";
  let inQuotes = false;
  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') { cur += '"'; i++; }
      else inQuotes = !inQuotes;
    } else if (ch === sep && !inQuotes) {
      out.push(cur);
      cur = "";
    } else {
      cur += ch;
    }
  }
  out.push(cur);
  return out.map((s) => s.trim());
}

/**
 * Parseia um ficheiro CSV (exportado do Excel/Google Sheets) para linhas de
 * contacto. Aceita cabeçalhos em PT ou EN, com ou sem acentos, em qualquer
 * ordem. Só "nome"/"name" é obrigatório — as restantes colunas são opcionais.
 * Função pura, testável.
 */
export function parseContactsCsv(rawText: string): { rows: ImportRow[]; errors: string[] } {
  // O Excel (sobretudo no Windows) grava sempre um BOM no início do CSV —
  // sem isto, a primeira coluna do cabeçalho (ex.: "nome") nunca é reconhecida.
  const text = rawText.replace(/^﻿/, "");
  const sep = text.includes(";") && !text.includes(",") ? ";" : text.split("\n")[0]?.includes("\t") ? "\t" : ",";
  const lines = text.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return { rows: [], errors: ["Ficheiro vazio."] };

  const rawHeaders = splitLine(lines[0], sep);
  const headerCells = rawHeaders.map((h) => stripAccents(h.toLowerCase().trim()));
  const columns = headerCells.map((h) => HEADER_ALIASES[h]);
  if (!columns.includes("name")) return { rows: [], errors: ["O ficheiro precisa de uma coluna \"nome\" (ou \"name\")."] };
  // Colunas que não batem com nenhum alias exato — tentar reconhecer como
  // pergunta de qualificação (timing, financiamento, casa para vender, etc.),
  // comuns em exportações de formulários de leads (Meta Ads e afins).
  const qualColumns = headerCells.map((h, idx) => (columns[idx] ? undefined : classifyQualHeader(normalizeWords(h))));
  // Tudo o resto (perguntas de campanha que não batem com nenhum padrão
  // conhecido) ainda vai para as notas do contacto — nunca descartado.
  const otherColumns = headerCells.map((h, idx) => (columns[idx] || qualColumns[idx] || TECHNICAL_HEADERS.has(h) ? undefined : rawHeaders[idx].trim()));

  const rows: ImportRow[] = [];
  const errors: string[] = [];
  for (let i = 1; i < lines.length; i++) {
    const cells = splitLine(lines[i], sep);
    const row: Partial<ImportRow> = {};
    const notes: string[] = [];
    columns.forEach((field, idx) => {
      if (!field) return;
      const value = (cells[idx] ?? "").trim();
      if (!value) return;
      if (field === "type") {
        const t = TYPE_ALIASES[stripAccents(value.toLowerCase())];
        if (t) row.type = t;
      } else if (field === "phone") {
        // Exportações do Meta Lead Ads vêm com prefixo "p:" no telefone.
        row.phone = value.replace(/^p:/i, "");
      } else {
        row[field] = value;
      }
    });
    qualColumns.forEach((kind, idx) => {
      if (!kind) return;
      const value = (cells[idx] ?? "").trim();
      if (!value) return;
      row.buyerProfile ??= {};
      switch (kind) {
        case "timeframe_sell":
          row.type ??= "vendedor";
          notes.push(`Quando pensa vender: ${value}`);
          { const m = parseTimeframeMonths(value); if (m) row.buyerProfile.timeframeMonths = m; }
          break;
        case "timeframe_buy":
          row.type ??= "comprador";
          notes.push(`Quando pensa comprar: ${value}`);
          { const m = parseTimeframeMonths(value); if (m) row.buyerProfile.timeframeMonths = m; }
          break;
        case "has_home_to_sell": {
          const b = parseYesNo(value);
          if (b != null) row.buyerProfile.hasHomeToSell = b;
          break;
        }
        case "depends_on_sale": {
          const b = parseYesNo(value);
          if (b != null) row.buyerProfile.dependsOnSale = b;
          break;
        }
        case "financing": {
          const f = parseFinancing(value);
          if (f) row.buyerProfile.financing = f;
          break;
        }
        case "property_type":
          notes.push(`Tipo de imóvel: ${value}`);
          break;
        case "location":
          row.zone ??= value;
          notes.push(`Localização: ${value}`);
          break;
      }
    });
    otherColumns.forEach((label, idx) => {
      if (!label) return;
      const value = (cells[idx] ?? "").trim();
      if (!value) return;
      notes.push(`${label}: ${value}`);
    });
    if (notes.length > 0) { row.buyerProfile ??= {}; row.buyerProfile.needs = notes.join("\n"); }
    if (!row.name) {
      errors.push(`Linha ${i + 1}: sem nome — ignorada.`);
      continue;
    }
    rows.push(row as ImportRow);
  }
  return { rows, errors };
}
