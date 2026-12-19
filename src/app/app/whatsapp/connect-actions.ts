"use server";

import { revalidatePath } from "next/cache";
import { runAction } from "@/server/action";
import { invalid } from "@/server/errors";
import { requireTenantAction } from "@/server/session";
import { completeEmbeddedSignup } from "@/server/whatsapp/embedded-signup";

export async function connectBusinessWhatsApp(
  companyId: string,
  input: { code: string; phoneNumberId?: string; wabaId: string },
) {
  return runAction(async () => {
    const ctx = await requireTenantAction();
    if (companyId !== ctx.companyId) throw invalid("A empresa mudou. Reabra a configuração do WhatsApp.");
    const result = await completeEmbeddedSignup(ctx, input);
    revalidatePath("/app/whatsapp");
    return result;
  });
}
