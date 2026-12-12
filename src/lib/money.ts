/** Valores sempre em centavos inteiros (BRL). */

const fmt = new Intl.NumberFormat("pt-BR", { style: "currency", currency: "BRL" });

export function formatBRL(cents: number): string {
  return fmt.format(cents / 100);
}

/**
 * Converte texto digitado ("25", "25,50", "1.234,56", "R$ 30") em centavos.
 * Retorna null se inválido.
 */
export function parseBRLToCents(input: string): number | null {
  const s = input.replace(/R\$|\s/g, "").trim();
  if (!s) return null;
  let normalized: string;
  if (s.includes(",")) {
    normalized = s.replace(/\./g, "").replace(",", ".");
  } else {
    // "1.234" com 3 dígitos após o ponto = milhar; "12.5" = decimal
    normalized = /^\d{1,3}(\.\d{3})+$/.test(s) ? s.replace(/\./g, "") : s;
  }
  if (!/^\d+(\.\d{1,2})?$/.test(normalized)) return null;
  const [int, dec = ""] = normalized.split(".");
  const cents = Number(int) * 100 + Number((dec + "00").slice(0, 2));
  return Number.isSafeInteger(cents) ? cents : null;
}

export function centsToInput(cents: number): string {
  return (cents / 100).toFixed(2).replace(".", ",");
}
