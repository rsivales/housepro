import { describe, it, expect } from "vitest";

import {
  validateStep, validateSubmission, toEngineInput, buildLead, buildEmailReport, buildConsultantEmailReport, renderMvReportEmail,
  summarizeForLead, runSimulation, dedupeKey, type MvSubmission,
} from "./mais-valias-funnel";
import { ENGINE_VERSION, FISCAL_YEAR } from "./mais-valias-fiscal";

const full: MvSubmission = {
  valorAquisicao: "180000", anoAquisicao: "2016", valorVenda: "320000", anoVenda: "2026",
  quota: "100", aquisicao: "compra",
  imt: "8000", comissao: "12000",
  residencia: "residente",
  name: "Maria", email: "maria@example.com", phone:"912345678", consent: true,
};

describe("funil — validação", () => {
  it("etapa 1 exige valores e datas", () => {
    const e = validateStep(0, {});
    expect(Object.keys(e)).toEqual(expect.arrayContaining(["valorAquisicao", "valorVenda", "anoAquisicao", "anoVenda", "aquisicao"]));
  });
  it("etapa 4 exige nome, e-mail válido e consentimento", () => {
    const e = validateStep(3, { name: "", email: "x", consent: false });
    expect(e.name).toBeTruthy(); expect(e.email).toBeTruthy(); expect(e.consent).toBeTruthy();
  });
  it("e-mail é obrigatório (resultado vai por e-mail)", () => {
    expect(validateStep(3, { name: "A", phone: "912345678", consent: true }).email).toBeTruthy();
    expect(validateStep(3, { name: "A", email: "a@b.pt", phone:"912345678", consent: true })).toEqual({});
  });
  it("submissão completa válida", () => { expect(validateSubmission(full)).toEqual({}); });
});

describe("funil — motor e input", () => {
  it("assembla despesas > 0 e ignora vazias", () => {
    const inp = toEngineInput(full);
    expect(inp.despesas.map((d) => d.label)).toEqual(["IMT", "Comissão de mediação"]);
    expect(inp.valorAquisicao).toBe(180000);
  });
  it("aceita números com vírgula e símbolos", () => {
    expect(toEngineInput({ ...full, valorVenda: "320.000,50 €" }).valorVenda).toBeCloseTo(320000.5, 1);
  });
  it("corre a simulação", () => {
    const r = runSimulation(full);
    expect(r.menosValia).toBe(false);
    expect(r.fiscalYear).toBe(FISCAL_YEAR);
  });
});

describe("funil — lead (dados mínimos, sem financeiros)", () => {
  it("mapeia origem/suborigem/pipeline e NÃO inclui euros no resumo", () => {
    const r = runSimulation(full);
    const lead = buildLead({ ...full, utm: { utm_source: "facebook" } }, r, "pendente");
    expect(lead.source).toBe("site");
    expect(lead.subSource).toBe("Calculadora de mais-valias");
    expect(lead.pipeline).toBe("proprietarios");
    expect(lead.formVersion).toBe(ENGINE_VERSION);
    expect(lead.emailStatus).toBe("pendente");
    expect(lead.utm).toEqual({ utm_source: "facebook" });
    // Sem valores financeiros na lead (sem euros nem montantes):
    expect(lead.message ?? "").not.toMatch(/€/);
    expect(lead.message ?? "").not.toContain("180000");
    expect(lead.message ?? "").not.toContain("320000");
  });
  it("resumo indica mais-valia vs menos-valia", () => {
    const r = runSimulation({ ...full, valorVenda: "150000" });
    expect(summarizeForLead({ ...full, valorVenda: "150000" }, r)).toMatch(/menos-valia/i);
  });
});

describe("funil — relatório por e-mail (valores só aqui)", () => {
  it("assunto correto e inclui base tributável e nota legal", () => {
    const r = runSimulation(full);
    const { subject, text } = buildEmailReport(full, r);
    expect(subject).toBe("A sua simulação de mais-valias imobiliárias");
    expect(text).toMatch(/Base potencialmente sujeita a tributação/);
    expect(text).toMatch(/não substitui aconselhamento fiscal/i);
    expect(text).toMatch(new RegExp(String(FISCAL_YEAR)));
  });
});

describe("funil — dedupe", () => {
  it("mesma chave para reenvio equivalente", () => {
    expect(dedupeKey(full)).toBe(dedupeKey({ ...full, name: "outro" }));
  });
});


describe("consultant copy — complete submitted data",()=>{
 it("includes contact details, every expense, fiscal flags and source alongside the calculation",()=>{
  const data:MvSubmission={...full,phone:"+351912345678",hpp:true,reinvestimento:true,valorReinvestido:"97000",divida:"12000",selo:"1440",escritura:"650",registos:"300",certificado:"218,94",obras:"4500",outras:"40",temComprovativos:false,advanced:true,rendimentoColetavel:"31000",rendimentoConjuge:"17000",tributacaoConjunta:true,dependentes:"2",consentRecorded:true,dataSource:"telefone",domicilioFiscal12Meses:false,reinvestimentoNoPrazo:true,reinvestimentoFundosProprios:true,apoioPublicoRelevante:false,outroGanhoMesmoAno:true,situacaoEspecial:false,contactPreference:"whatsapp",bestTime:"Depois das 18h",quota:"75",vptRealizacao:"305000",dataAquisicao:"2016-04-15",dataVenda:"2026-12-10",pageUrl:"https://housepro.pt/ferramentas/calculadora-mais-valias",utm:{utm_source:"facebook"}};
  const report=buildConsultantEmailReport(data,runSimulation(data),"lead-id");
  for(const key of ["+351912345678","maria@example.com","218,94","97000","31000","17000","305000","2016-04-15","2026-12-10","Depois das 18h","utm_source=facebook","https://housepro.pt/app/leads/lead-id","ESTIMATIVA","Base potencialmente sujeita a tributação"])expect(report.text).toContain(key);
  expect(report.text).toContain("Tem comprovativos: Não");expect(report.text).toContain("Dependentes: 2");expect(report.text).toContain("Domicílio fiscal há 12 meses: Não");
 });
 it("distinguishes unanswered fields from explicit false and escapes submitted HTML",()=>{
  const report=buildConsultantEmailReport({...full,name:'<img src=x onerror=alert(1)>',hpp:false},runSimulation(full),"id");
  expect(report.text).toContain("Habitação própria e permanente: Não");expect(report.text).toContain("Melhor horário: Não indicado");
  const html=renderMvReportEmail(report);expect(html).not.toContain('<img src=x');expect(html).toContain('&lt;img');
 });
 it("requires a telephone, including when a valid email is supplied",()=>{
  for(const phone of [undefined,"","12","abc",123456789])expect(validateSubmission({...full,phone:phone as string}).phone).toBeTruthy();
  expect(validateSubmission({...full,phone:"+351 912 345 678"})).toEqual({});
 });
});
