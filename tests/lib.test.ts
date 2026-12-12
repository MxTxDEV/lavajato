import { describe, expect, it } from "vitest";
import { normalizePhoneE164 } from "@/lib/phone";
import { parseBRLToCents, formatBRL } from "@/lib/money";
import { buildWaMeLink, renderTemplate, unknownVariables } from "@/lib/message-template";
import { dayRangeUtc, zonedDateTimeToUtc } from "@/lib/time";

describe("telefone E.164", () => {
  it("normaliza números brasileiros", () => {
    expect(normalizePhoneE164("(11) 98888-7777")).toBe("+5511988887777");
    expect(normalizePhoneE164("11 3333-4444")).toBe("+551133334444");
    expect(normalizePhoneE164("+55 21 99999-0000")).toBe("+5521999990000");
    expect(normalizePhoneE164("+1 415 555 0100")).toBe("+14155550100");
  });
  it("rejeita inválidos", () => {
    expect(normalizePhoneE164("123")).toBeNull();
    expect(normalizePhoneE164("(11) 88888-7777")).toBeNull();
    expect(normalizePhoneE164("")).toBeNull();
  });
});

describe("dinheiro em centavos", () => {
  it("converte entradas", () => {
    expect(parseBRLToCents("25")).toBe(2500);
    expect(parseBRLToCents("25,5")).toBe(2550);
    expect(parseBRLToCents("1.234,56")).toBe(123456);
    expect(parseBRLToCents("R$ 30,00")).toBe(3000);
    expect(parseBRLToCents("abc")).toBeNull();
    expect(parseBRLToCents("1,234")).toBeNull();
  });
  it("formata BRL", () => {
    expect(formatBRL(123456).replace(/\s/g, " ")).toBe("R$ 1.234,56");
  });
});

describe("modelos de mensagem", () => {
  const values = { cliente: "Ana", lava_jato: "Lava & Brilho", data: "15/12/2026", hora: "09:00", veiculo: "HB20", servico: "Lavagem" };
  it("substitui só variáveis permitidas", () => {
    expect(renderTemplate("Oi {{cliente}}, {{hora}} {{senha}}", values)).toBe("Oi Ana, 09:00 {{senha}}");
    expect(unknownVariables("{{cliente}} {{senha}}")).toEqual(["senha"]);
  });
  it("monta link wa.me escapado", () => {
    const link = buildWaMeLink("+5511988887777", "Oi Ana & cia? 100% #ok");
    expect(link).toBe("https://wa.me/5511988887777?text=Oi%20Ana%20%26%20cia%3F%20100%25%20%23ok");
  });
});

describe("fuso horário", () => {
  it("converte horário local de São Paulo para UTC", () => {
    expect(zonedDateTimeToUtc("2026-12-15", "09:00", "America/Sao_Paulo").toISOString()).toBe("2026-12-15T12:00:00.000Z");
    const r = dayRangeUtc("2026-12-15", "America/Sao_Paulo");
    expect(r.start.toISOString()).toBe("2026-12-15T03:00:00.000Z");
    expect(r.end.toISOString()).toBe("2026-12-16T03:00:00.000Z");
  });
});
