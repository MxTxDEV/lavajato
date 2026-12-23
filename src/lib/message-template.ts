import { e164Digits } from "./phone";

export const TEMPLATE_VARIABLES = ["cliente", "lava_jato", "data", "hora", "veiculo", "servico"] as const;
export type TemplateVariable = (typeof TEMPLATE_VARIABLES)[number];
export type TemplateValues = Record<TemplateVariable, string>;

const VAR_RE = /\{\{\s*([a-z_]+)\s*\}\}/g;

/** Retorna variáveis desconhecidas usadas no texto (para validar o editor). */
export function unknownVariables(body: string): string[] {
  const out = new Set<string>();
  for (const m of body.matchAll(VAR_RE)) {
    if (!(TEMPLATE_VARIABLES as readonly string[]).includes(m[1])) out.add(m[1]);
  }
  return [...out];
}

/** Substitui apenas variáveis permitidas. O resultado é texto puro (sem HTML). */
export function renderTemplate(body: string, values: TemplateValues): string {
  return body.replace(VAR_RE, (whole, name: string) =>
    (TEMPLATE_VARIABLES as readonly string[]).includes(name) ? values[name as TemplateVariable] : whole,
  );
}

/** Link wa.me com texto preenchido. O texto é escapado com encodeURIComponent. */
export function buildWaMeLink(phoneE164: string, text: string): string {
  return `https://wa.me/${e164Digits(phoneE164)}?text=${encodeURIComponent(text)}`;
}

export const DEFAULT_MANUAL_TEMPLATES = {
  confirmation:
    "Olá, {{cliente}}! Seu horário no {{lava_jato}} está confirmado para {{data}} às {{hora}} ({{servico}} – {{veiculo}}).",
  reminder: "Oi, {{cliente}}! Lembrete: {{servico}} do {{veiculo}} em {{data}} às {{hora}} no {{lava_jato}}. Até já!",
  rescheduled: "Olá, {{cliente}}! Seu horário no {{lava_jato}} foi remarcado para {{data}} às {{hora}}.",
  cancelled: "Olá, {{cliente}}. Seu horário de {{data}} às {{hora}} no {{lava_jato}} foi cancelado.",
  ready: "Oi, {{cliente}}! Seu {{veiculo}} está pronto para retirada no {{lava_jato}}. 🚗✨",
} as const;

export const SAMPLE_VALUES: TemplateValues = {
  cliente: "Maria",
  lava_jato: "Lava Rápido Exemplo",
  data: "15/12/2026",
  hora: "14:30",
  veiculo: "Onix (ABC1D23)",
  servico: "Lavagem completa",
};
