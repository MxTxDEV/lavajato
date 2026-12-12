/**
 * Normaliza telefone para E.164. Números sem DDI são tratados como Brasil (+55).
 * Aceita "(11) 98888-7777", "11988887777", "+55 11 98888-7777", "+1 415 555 0100".
 */
export function normalizePhoneE164(input: string): string | null {
  const trimmed = input.trim();
  if (!trimmed) return null;
  const hasPlus = trimmed.startsWith("+") || trimmed.startsWith("00");
  let digits = trimmed.replace(/\D/g, "");
  if (trimmed.startsWith("00")) digits = digits.slice(2);
  if (!hasPlus) {
    if (digits.length === 10 || digits.length === 11) {
      digits = "55" + digits;
    } else if ((digits.length === 12 || digits.length === 13) && digits.startsWith("55")) {
      // já veio com 55
    } else {
      return null;
    }
  }
  if (digits.length < 8 || digits.length > 15 || digits.startsWith("0")) return null;
  if (digits.startsWith("55")) {
    const national = digits.slice(2);
    if (national.length !== 10 && national.length !== 11) return null;
    if (national.length === 11 && national[2] !== "9") return null;
  }
  return "+" + digits;
}

export function formatPhoneBR(e164: string): string {
  if (e164.startsWith("+55")) {
    const n = e164.slice(3);
    if (n.length === 11) return `(${n.slice(0, 2)}) ${n.slice(2, 7)}-${n.slice(7)}`;
    if (n.length === 10) return `(${n.slice(0, 2)}) ${n.slice(2, 6)}-${n.slice(6)}`;
  }
  return e164;
}

/** Dígitos usados pelo wa.me e pela Cloud API (sem "+"). */
export function e164Digits(e164: string): string {
  return e164.replace(/\D/g, "");
}
