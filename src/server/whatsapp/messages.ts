import { and, asc, eq } from "drizzle-orm";
import type { DbOrTx } from "../db";
import { appointmentItems, appointments, companies, customers, vehicles } from "../db/schema";
import { fmtDate, fmtTime } from "@/lib/time";
import type { TemplateValues } from "@/lib/message-template";

/** Valores das variáveis para um atendimento. Sempre filtra pela empresa. */
export async function templateValuesFor(
  conn: DbOrTx,
  companyId: string,
  appointmentId: string,
): Promise<{ values: TemplateValues; phoneE164: string; customerId: string } | null> {
  const [row] = await conn
    .select({
      startsAt: appointments.startsAt,
      customerId: customers.id,
      customerName: customers.name,
      phone: customers.phoneE164,
      model: vehicles.model,
      plate: vehicles.plate,
      companyName: companies.name,
      tz: companies.timezone,
    })
    .from(appointments)
    .innerJoin(customers, eq(customers.id, appointments.customerId))
    .innerJoin(vehicles, eq(vehicles.id, appointments.vehicleId))
    .innerJoin(companies, eq(companies.id, appointments.companyId))
    .where(and(eq(appointments.id, appointmentId), eq(appointments.companyId, companyId)));
  if (!row) return null;
  const items = await conn
    .select({ name: appointmentItems.name })
    .from(appointmentItems)
    .where(and(eq(appointmentItems.appointmentId, appointmentId), eq(appointmentItems.companyId, companyId)))
    .orderBy(asc(appointmentItems.kind), asc(appointmentItems.name));
  return {
    customerId: row.customerId,
    phoneE164: row.phone,
    values: {
      cliente: row.customerName.split(" ")[0] ?? row.customerName,
      lava_jato: row.companyName,
      data: fmtDate(row.startsAt, row.tz),
      hora: fmtTime(row.startsAt, row.tz),
      veiculo: row.plate ? `${row.model} (${row.plate})` : row.model,
      servico: items.map((i) => i.name).join(", "),
    },
  };
}
