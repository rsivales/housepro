import { describe, it, expect } from "vitest";
import { parseContactsCsv } from "./contacts-import";

describe("parseContactsCsv", () => {
  it("parses a basic CSV with PT headers", () => {
    const csv = "nome,telefone,email,tipo,zona\nAna Silva,912345678,ana@email.pt,comprador,Faro";
    const { rows, errors } = parseContactsCsv(csv);
    expect(errors).toEqual([]);
    expect(rows).toEqual([{ name: "Ana Silva", phone: "912345678", email: "ana@email.pt", type: "comprador", zone: "Faro" }]);
  });

  it("accepts EN headers in any order", () => {
    const csv = "email,name\nb@x.com,Bruno";
    const { rows } = parseContactsCsv(csv);
    expect(rows).toEqual([{ name: "Bruno", email: "b@x.com" }]);
  });

  it("requires a name column", () => {
    const csv = "telefone,email\n912345678,a@x.com";
    const { rows, errors } = parseContactsCsv(csv);
    expect(rows).toEqual([]);
    expect(errors.length).toBeGreaterThan(0);
  });

  it("skips rows without a name but keeps the rest", () => {
    const csv = "nome,email\n,a@x.com\nCarla,c@x.com";
    const { rows, errors } = parseContactsCsv(csv);
    expect(rows).toEqual([{ name: "Carla", email: "c@x.com" }]);
    expect(errors.length).toBe(1);
  });

  it("handles quoted fields with commas", () => {
    const csv = 'nome,zona\n"Silva, Ana","Faro, Algarve"';
    const { rows } = parseContactsCsv(csv);
    expect(rows).toEqual([{ name: "Silva, Ana", zone: "Faro, Algarve" }]);
  });

  it("uses semicolon separator when there's no comma", () => {
    const csv = "nome;telefone\nAna;912345678";
    const { rows } = parseContactsCsv(csv);
    expect(rows).toEqual([{ name: "Ana", phone: "912345678" }]);
  });

  it("recognizes Meta Lead Ads columns (nome_completo, p: phone prefix)", () => {
    const csv = "nome_completo\tnúmero_de_telefone\te-mail\nAntónio Ruivo\tp:+351918470456\tantonio@x.com";
    const { rows } = parseContactsCsv(csv);
    expect(rows).toEqual([{ name: "António Ruivo", phone: "+351918470456", email: "antonio@x.com" }]);
  });

  it("infers vendedor + timeframe from a seller qualification question", () => {
    const csv = "nome_completo\tquando_pensa_vender?\nMaria\tdentro_de_3_a_6_meses";
    const { rows } = parseContactsCsv(csv);
    expect(rows[0].type).toBe("vendedor");
    expect(rows[0].buyerProfile?.timeframeMonths).toBe(5);
    expect(rows[0].buyerProfile?.needs).toContain("Quando pensa vender");
  });

  it("does not set a timeframe for a vague seller answer", () => {
    const csv = "nome_completo\tquando_pensa_vender?\nMaria\tsó_quero_saber_quanto_vale";
    const { rows } = parseContactsCsv(csv);
    expect(rows[0].buyerProfile?.timeframeMonths).toBeUndefined();
    expect(rows[0].buyerProfile?.needs).toContain("só_quero_saber_quanto_vale");
  });

  it("infers comprador + timeframe from a buyer qualification question", () => {
    const csv = "nome,quando_pensa_comprar\nJoão,até_3_meses";
    const { rows } = parseContactsCsv(csv);
    expect(rows[0].type).toBe("comprador");
    expect(rows[0].buyerProfile?.timeframeMonths).toBe(2);
  });

  it("parses depends-on-sale, has-home-to-sell and financing qualification columns", () => {
    const csv = "nome,a_compra_depende_da_venda_da_casa_atual?,tem_casa_para_vender?,situação_de_crédito\nAna,Sim,Não,Crédito aprovado";
    const { rows } = parseContactsCsv(csv);
    expect(rows[0].buyerProfile?.dependsOnSale).toBe(true);
    expect(rows[0].buyerProfile?.hasHomeToSell).toBe(false);
    expect(rows[0].buyerProfile?.financing).toBe("aprovado");
  });

  it("keeps the property-type answer as a note instead of discarding it", () => {
    const csv = "nome,que_tipo_de_imóvel_tem?\nAntónio,moradia";
    const { rows } = parseContactsCsv(csv);
    expect(rows[0].buyerProfile?.needs).toContain("moradia");
  });

  it("recognizes a free-text location question as the zone", () => {
    const csv = "nome_completo\tonde_fica_o_seu_imóvel?\nAntónio\tconceição";
    const { rows } = parseContactsCsv(csv);
    expect(rows[0].zone).toBe("conceição");
  });

  it("keeps every other campaign column as a note instead of dropping it, but skips technical Meta IDs", () => {
    const csv = "id\tad_id\tad_name\tcampaign_name\tlead_status\tnome_completo\nl:123\tag:456\tCampanha X\tLeads Faro\tcomplete\tAntónio";
    const { rows } = parseContactsCsv(csv);
    expect(rows[0].buyerProfile?.needs).toContain("ad_name: Campanha X");
    expect(rows[0].buyerProfile?.needs).toContain("campaign_name: Leads Faro");
    expect(rows[0].buyerProfile?.needs).toContain("lead_status: complete");
    expect(rows[0].buyerProfile?.needs).not.toContain("ag:456");
    expect(rows[0].buyerProfile?.needs).not.toContain("l:123");
  });
});
