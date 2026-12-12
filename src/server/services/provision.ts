import type { DbOrTx } from "../db";
import { automations, businessHours, manualTemplates, whatsappConfigs } from "../db/schema";
import { DEFAULT_MANUAL_TEMPLATES } from "@/lib/message-template";
import type { MessageEvent } from "@/lib/labels";

/** Cria a configuração inicial de uma empresa nova (horários, modelos, automações desligadas). */
export async function provisionCompanyDefaults(tx: DbOrTx, companyId: string) {
  await tx.insert(businessHours).values(
    [0, 1, 2, 3, 4, 5, 6].map((weekday) => ({
      companyId,
      weekday,
      isOpen: weekday !== 0,
      openMinute: 8 * 60,
      closeMinute: weekday === 6 ? 13 * 60 : 18 * 60,
    })),
  );
  await tx.insert(manualTemplates).values(
    (Object.keys(DEFAULT_MANUAL_TEMPLATES) as MessageEvent[]).map((event) => ({
      companyId,
      event,
      body: DEFAULT_MANUAL_TEMPLATES[event],
    })),
  );
  await tx.insert(automations).values(
    (Object.keys(DEFAULT_MANUAL_TEMPLATES) as MessageEvent[]).map((event) => ({ companyId, event, enabled: false })),
  );
  await tx.insert(whatsappConfigs).values({ companyId });
}
