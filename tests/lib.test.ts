import { normalizeDatabaseUrl } from "@/server/db";
import { appBaseUrl } from "@/server/env";
import { describe, expect, it } from "vitest";
import { normalizePhoneE164 } from "@/lib/phone";
import { parseBRLToCents, formatBRL } from "@/lib/money";
import { buildWaMeLink, renderTemplate, unknownVariables } from "@/lib/message-template";
import { dayRangeUtc, isDateKey, zonedDateTimeToUtc } from "@/lib/time";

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

describe("appBaseUrl", () => {
  const keys = ["BETTER_AUTH_URL", "VERCEL_ENV", "VERCEL_URL", "VERCEL_PROJECT_PRODUCTION_URL"] as const;
  function withEnv(vars: Partial<Record<(typeof keys)[number], string>>, fn: () => void) {
    const saved = Object.fromEntries(keys.map((k) => [k, process.env[k]]));
    for (const k of keys) delete process.env[k];
    Object.assign(process.env, vars);
    try {
      fn();
    } finally {
      for (const k of keys) {
        if (saved[k] === undefined) delete process.env[k];
        else process.env[k] = saved[k];
      }
    }
  }

  it("prefere BETTER_AUTH_URL e remove a barra final", () => {
    withEnv({ BETTER_AUTH_URL: "https://app.exemplo/", VERCEL_URL: "x.vercel.app" }, () => {
      expect(appBaseUrl()).toBe("https://app.exemplo");
    });
  });

  it("na Vercel usa o domínio de produção em produção e a URL do deploy em prévias", () => {
    withEnv({ VERCEL_ENV: "production", VERCEL_PROJECT_PRODUCTION_URL: "lj.vercel.app", VERCEL_URL: "lj-abc.vercel.app" }, () => {
      expect(appBaseUrl()).toBe("https://lj.vercel.app");
    });
    withEnv({ VERCEL_ENV: "preview", VERCEL_PROJECT_PRODUCTION_URL: "lj.vercel.app", VERCEL_URL: "lj-abc.vercel.app" }, () => {
      expect(appBaseUrl()).toBe("https://lj-abc.vercel.app");
    });
  });

  it("cai para localhost sem configuração", () => {
    withEnv({}, () => expect(appBaseUrl()).toBe("http://localhost:3000"));
  });
});

describe("normalizeDatabaseUrl", () => {
  it("fixa verify-full no lugar de require/prefer/verify-ca", () => {
    expect(normalizeDatabaseUrl("postgres://u:p@h/db?sslmode=require")).toBe("postgres://u:p@h/db?sslmode=verify-full");
    expect(normalizeDatabaseUrl("postgres://u:p@h/db?sslmode=require&channel_binding=require")).toBe(
      "postgres://u:p@h/db?sslmode=verify-full&channel_binding=require",
    );
    expect(normalizeDatabaseUrl("postgres://u:p@h/db?a=1&sslmode=prefer")).toBe("postgres://u:p@h/db?a=1&sslmode=verify-full");
  });

  it("não mexe em URLs sem sslmode ou com outro modo", () => {
    expect(normalizeDatabaseUrl("postgres://u:p@localhost:5432/db")).toBe("postgres://u:p@localhost:5432/db");
    expect(normalizeDatabaseUrl("postgres://u:p@h/db?sslmode=disable")).toBe("postgres://u:p@h/db?sslmode=disable");
  });
});


it("não aceita datas inválidas que seriam normalizadas para outro dia", () => {
  expect(isDateKey("2028-02-29")).toBe(true);
  for (const date of ["2027-02-29", "2026-04-31", "2026-13-01", "0000-01-01", "01/01/2026", undefined]) {
    expect(isDateKey(date)).toBe(false);
  }
});
