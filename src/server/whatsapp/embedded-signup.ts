import "server-only";
import { and, eq, isNull } from "drizzle-orm";
import { z } from "zod";
import { auditTenant } from "@/server/audit";
import { assertOwner, type TenantContext } from "@/server/context";
import { encryptSecret, hasEncryptionKey } from "@/server/crypto";
import { db } from "@/server/db";
import { automations, metaTemplates, whatsappConfigs } from "@/server/db/schema";
import { conflict, invalid, isUniqueViolation } from "@/server/errors";
import { providerMode } from "./index";
import { MetaCloudProvider } from "./meta-provider";

const digits = z.string().regex(/^\d{5,25}$/);
const inputSchema = z.object({
  code: z.string().min(8).max(2048),
  phoneNumberId: digits.optional(),
  wabaId: digits,
});

export function embeddedSignupConfiguration() {
  const appId = process.env.META_EMBEDDED_SIGNUP_APP_ID;
  const configId = process.env.META_EMBEDDED_SIGNUP_CONFIG_ID;
  const graphVersion = process.env.META_GRAPH_VERSION || "v23.0";
  if (
    providerMode() !== "meta" ||
    !hasEncryptionKey() ||
    !process.env.META_APP_SECRET ||
    !process.env.META_WEBHOOK_VERIFY_TOKEN ||
    !digits.safeParse(appId).success ||
    !digits.safeParse(configId).success ||
    !/^v\d{2}\.\d+$/.test(graphVersion)
  ) return null;
  return { appId: appId!, configId: configId!, graphVersion };
}

async function graphJson(url: URL, init: RequestInit, error: string) {
  try {
    const response = await fetch(url, { ...init, cache: "no-store", redirect: "error", signal: AbortSignal.timeout(15_000) });
    if (response.ok) return await response.json() as unknown;
  } catch {
    // Nunca divulgue OAuth code, token ou mensagens da resposta externa.
  }
  throw invalid(error);
}

export async function completeEmbeddedSignup(ctx: TenantContext, raw: z.input<typeof inputSchema>) {
  assertOwner(ctx);
  if (ctx.supportSessionId) throw invalid("Apenas o titular pode autorizar a conexão com a Meta.");
  const config = embeddedSignupConfiguration();
  if (!config) throw invalid("A conexão oficial pela Meta ainda não foi habilitada no servidor.");
  const input = inputSchema.parse(raw);
  const [current] = await db.select({ hasToken: whatsappConfigs.tokenCiphertext, status: whatsappConfigs.status })
    .from(whatsappConfigs).where(eq(whatsappConfigs.companyId, ctx.companyId));
  if (current?.hasToken || (current && current.status !== "not_configured")) {
    throw conflict("Já existe uma integração. Desconecte-a antes de conectar outro número.");
  }

  const graph = "https://graph.facebook.com/" + config.graphVersion;
  const tokenUrl = new URL(graph + "/oauth/access_token");
  tokenUrl.search = new URLSearchParams({
    client_id: config.appId,
    client_secret: process.env.META_APP_SECRET!,
    code: input.code,
  }).toString();
  const tokenPayload = await graphJson(tokenUrl, {}, "A Meta não autorizou esta conexão. Reinicie o cadastro.");
  const token = z.object({ access_token: z.string().min(10).max(2000) }).safeParse(tokenPayload);
  if (!token.success) throw invalid("A Meta não retornou um token válido.");
  const accessToken = token.data.access_token;
  const headers = { Authorization: "Bearer " + accessToken };

  // IDs recebidos pelo navegador são apenas sugestões. A Meta confirma que
  // o token tem acesso à conta e o telefone cadastrado pertence a essa conta.
  const phonesUrl = new URL(graph + "/" + input.wabaId + "/phone_numbers");
  phonesUrl.searchParams.set("fields", "id");
  phonesUrl.searchParams.set("limit", "100");
  const phones = z.object({ data: z.array(z.object({ id: digits })), paging: z.object({ next: z.string().optional() }).optional() })
    .safeParse(await graphJson(phonesUrl, { headers }, "Não foi possível consultar os números desta conta na Meta."));
  if (!phones.success) throw invalid("A Meta não retornou números válidos.");
  const phoneId = input.phoneNumberId ??
    (phones.data.data.length === 1 && !phones.data.paging?.next ? phones.data.data[0].id : undefined);
  if (!phoneId || !phones.data.data.some((p) => p.id === phoneId)) {
    throw invalid("Não foi possível identificar um único número. Confira a conta na Meta ou use a configuração manual.");
  }
  const [claimed] = await db.select({ companyId: whatsappConfigs.companyId })
    .from(whatsappConfigs).where(eq(whatsappConfigs.phoneNumberId, phoneId));
  if (claimed && claimed.companyId !== ctx.companyId) throw conflict("Este número já está vinculado a outro lava-jato.");

  const phoneUrl = new URL(graph + "/" + phoneId);
  phoneUrl.searchParams.set("fields", "is_on_biz_app,platform_type");
  const check = z.object({ is_on_biz_app: z.literal(true), platform_type: z.literal("CLOUD_API") })
    .safeParse(await graphJson(phoneUrl, { headers }, "Não foi possível verificar a coexistência na Meta."));
  if (!check.success) throw invalid("A Meta não confirmou a coexistência para esse número. Selecione seu WhatsApp Business já existente.");

  const provider = new MetaCloudProvider();
  const creds = { accessToken, phoneNumberId: phoneId };
  const verified = await provider.verifyPhoneNumber(creds);
  if (!verified.ok || !verified.displayPhoneNumber) throw invalid("A Meta não confirmou o número conectado.");
  const templates = await provider.listTemplates({ ...creds, wabaId: input.wabaId });
  if (!templates.ok) throw invalid("A Meta não liberou a leitura de modelos desta conta.");

  const subscribed = await graphJson(
    new URL(graph + "/" + input.wabaId + "/subscribed_apps"),
    { method: "POST", headers },
    "A Meta não habilitou o recebimento de eventos. Confira a configuração do webhook.",
  );
  if (!z.object({ success: z.literal(true) }).safeParse(subscribed).success) {
    throw invalid("A Meta não confirmou o recebimento de eventos.");
  }

  try {
    await db.transaction(async (tx) => {
      const fields = {
        phoneNumberId: phoneId, wabaId: input.wabaId,
        tokenCiphertext: encryptSecret(accessToken), tokenLast4: accessToken.slice(-4),
        displayPhoneNumber: verified.displayPhoneNumber, verifiedName: verified.verifiedName,
        status: "connected" as const, verifiedAt: new Date(), lastError: null, updatedAt: new Date(),
      };
      const updated = await tx.insert(whatsappConfigs).values({ companyId: ctx.companyId, ...fields })
        .onConflictDoUpdate({
          target: whatsappConfigs.companyId, set: fields,
          setWhere: and(isNull(whatsappConfigs.tokenCiphertext), eq(whatsappConfigs.status, "not_configured")),
        }).returning({ id: whatsappConfigs.companyId });
      if (!updated.length) throw conflict("Outra conexão já foi cadastrada. Abra a tela para conferir.");
      await tx.update(automations).set({ enabled: false }).where(eq(automations.companyId, ctx.companyId));
      await tx.delete(metaTemplates).where(eq(metaTemplates.companyId, ctx.companyId));
      if (templates.templates.length) {
        await tx.insert(metaTemplates).values(templates.templates.map((t) => ({ companyId: ctx.companyId, ...t })));
      }
      await auditTenant(tx, ctx, {
        action: "whatsapp.connected",
        metadata: { provider: "meta", flow: "embedded-signup-coexistence" },
      });
    });
  } catch (err) {
    if (isUniqueViolation(err)) throw conflict("Este número já está vinculado a outro lava-jato.");
    throw err;
  }
  return { phone: verified.displayPhoneNumber };
}
