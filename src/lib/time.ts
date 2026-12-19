import { formatInTimeZone, fromZonedTime, toZonedTime } from "date-fns-tz";
import { ptBR } from "date-fns/locale";

export const DEFAULT_TZ = "America/Sao_Paulo";

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat("en-US", { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

/** "2026-12-12" no fuso da empresa. */
export function localDateKey(date: Date, tz: string): string {
  return formatInTimeZone(date, tz, "yyyy-MM-dd");
}

/** Converte data local ("2026-12-12") + "HH:mm" no fuso da empresa para instante UTC. */
export function zonedDateTimeToUtc(dateKey: string, hhmm: string, tz: string): Date {
  return fromZonedTime(`${dateKey}T${hhmm}:00`, tz);
}

/** Rejeita dias impossíveis sem depender do fuso do navegador. */
export function isDateKey(value: unknown): value is string {
  if (typeof value !== "string" || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return false;
  const date = new Date(`${value}T12:00:00Z`);
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value;
}

/** Início e fim (exclusivo) do dia local em UTC. */
export function dayRangeUtc(dateKey: string, tz: string): { start: Date; end: Date } {
  const start = fromZonedTime(`${dateKey}T00:00:00`, tz);
  const next = addDaysToKey(dateKey, 1);
  const end = fromZonedTime(`${next}T00:00:00`, tz);
  return { start, end };
}

export function addDaysToKey(dateKey: string, days: number): string {
  const [y, m, d] = dateKey.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + days));
  return dt.toISOString().slice(0, 10);
}

export function weekdayOfKey(dateKey: string): number {
  const [y, m, d] = dateKey.split("-").map(Number);
  return new Date(Date.UTC(y, m - 1, d)).getUTCDay();
}

/** Minutos desde 00:00 locais. */
export function minutesOfDay(date: Date, tz: string): number {
  const z = toZonedTime(date, tz);
  return z.getHours() * 60 + z.getMinutes();
}

export function fmtTime(date: Date, tz: string): string {
  return formatInTimeZone(date, tz, "HH:mm");
}

export function fmtDate(date: Date, tz: string): string {
  return formatInTimeZone(date, tz, "dd/MM/yyyy");
}

export function fmtDateTime(date: Date, tz: string): string {
  return formatInTimeZone(date, tz, "dd/MM/yyyy HH:mm");
}

export function fmtDateLong(dateKey: string, tz: string): string {
  const d = fromZonedTime(`${dateKey}T12:00:00`, tz);
  return formatInTimeZone(d, tz, "EEEE, d 'de' MMMM", { locale: ptBR });
}

export function minutesToHHMM(m: number): string {
  return `${String(Math.floor(m / 60)).padStart(2, "0")}:${String(m % 60).padStart(2, "0")}`;
}

export function hhmmToMinutes(s: string): number | null {
  const m = /^(\d{1,2}):(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const h = Number(m[1]);
  const mi = Number(m[2]);
  if (h > 24 || mi > 59 || (h === 24 && mi > 0)) return null;
  return h * 60 + mi;
}

/** Instante atual (isolado para uso em componentes de servidor). */
export function nowMs(): number {
  return Date.now();
}
