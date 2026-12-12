import { createHmac } from "node:crypto";
import { and, eq } from "drizzle-orm";
import { db } from "../db";
import { consents, customers, messageLogs, webhookEvents, whatsappConfigs } from "../db/schema";
import { safeEqual } from "../crypto";
import { audit } from "../audit";

/**
 * Webhook da Meta. Referência: https://developers.facebook.com/docs/graph-api/webhooks/getting-started/
 * - GET: verificação (hub.challenge) com META_WEBHOOK_VERIFY_TOKEN.
 * - POST: assinatura X-Hub-Signature-256 = HMAC-SHA256(corpo bruto, META_APP_SECRET).
 */

export function verifySignature(rawBody: string, header: string | null, secret = process.env.META_APP_SECRET) {
  if (!secret || !header?.startsWith("sha256=")) return false;
  const expected = "sha256=" + createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
  return safeEqual(expected, header);
}

export function signForTests(rawBody: string, secret: string) {
  return "sha256=" + createHmac("sha256", secret).update(rawBody, "utf8").digest("hex");
}

const RANK = { accepted: 0, delivered: 1, read: 2, failed: 3 } as const;
type Delivery = keyof typeof RANK;

const OPT_OUT = new Set(["parar", "sair", "stop", "cancelar", "descadastrar", "nao quero mais mensagens"]);

type StatusEvent = {
  id: string;
  status: string;
  timestamp?: string;
  recipient_id?: string;
  errors?: { code?: number; title?: string; message?: string }[];
};
type InboundMessage = { id: string; from: string; timestamp?: string; type?: string; text?: { body?: string } };
type Payload = {
  object?: string;
  entry?: {
    id?: string;
    changes?: {
      field?: string;
      value?: {
        metadata?: { phone_number_id?: string };
        statuses?: StatusEvent[];
        messages?: InboundMessage[];
      };
    }[];
  }[];
};

async function firstTime(dedupeKey: string, companyId: string) {
  const ins = await db
    .insert(webhookEvents)
    .values({ dedupeKey, companyId })
    .onConflictDoNothing({ target: webhookEvents.dedupeKey })
    .returning({ id: webhookEvents.id });
  return ins.length > 0;
}

function mapStatus(s: string): Delivery | null {
  if (s === "sent") return "accepted";
  if (s === "delivered" || s === "read" || s === "failed") return s;
  return null;
}

/** Processa um payload já autenticado. Roteia pela empresa dona do phone_number_id. */
export async function processWebhookPayload(payload: Payload) {
  const result = { statuses: 0, inbound: 0, ignored: 0, duplicates: 0 };
  if (payload.object !== "whatsapp_business_account") return result;
  for (const entry of payload.entry ?? []) {
    for (const change of entry.changes ?? []) {
      if (change.field !== "messages") continue;
      const phoneNumberId = change.value?.metadata?.phone_number_id;
      if (!phoneNumberId) continue;
      const [cfg] = await db
        .select({ companyId: whatsappConfigs.companyId })
        .from(whatsappConfigs)
        .where(eq(whatsappConfigs.phoneNumberId, phoneNumberId));
      if (!cfg) {
        result.ignored++;
        continue;
      }
      const companyId = cfg.companyId;

      for (const st of change.value?.statuses ?? []) {
        const mapped = mapStatus(st.status);
        if (!mapped || !st.id) continue;
        if (!(await firstTime(`status:${phoneNumberId}:${st.id}:${st.status}`, companyId))) {
          result.duplicates++;
          continue;
        }
        const [log] = await db
          .select()
          .from(messageLogs)
          .where(
            and(
              eq(messageLogs.providerMessageId, st.id),
              eq(messageLogs.companyId, companyId),
              eq(messageLogs.phoneNumberId, phoneNumberId),
            ),
          );
        if (!log) {
          result.ignored++;
          continue;
        }
        // Status só avança (lida não volta para entregue). "failed" vale salvo se já lida.
        const cur = RANK[log.status];
        const next = RANK[mapped];
        const advance = mapped === "failed" ? log.status !== "read" : next > cur && log.status !== "failed";
        if (!advance) continue;
        await db
          .update(messageLogs)
          .set({
            status: mapped,
            errorCode: st.errors?.[0]?.code !== undefined ? String(st.errors[0].code) : log.errorCode,
            errorTitle: st.errors?.[0]?.title?.slice(0, 200) ?? log.errorTitle,
            updatedAt: new Date(),
          })
          .where(eq(messageLogs.id, log.id));
        result.statuses++;
      }

      for (const msg of change.value?.messages ?? []) {
        if (!msg.id || !msg.from) continue;
        if (!(await firstTime(`msg:${phoneNumberId}:${msg.id}`, companyId))) {
          result.duplicates++;
          continue;
        }
        const phone = "+" + msg.from.replace(/\D/g, "");
        const [cust] = await db
          .select({ id: customers.id })
          .from(customers)
          .where(and(eq(customers.companyId, companyId), eq(customers.phoneE164, phone)));
        if (!cust) {
          result.ignored++;
          continue;
        }
        const at = msg.timestamp ? new Date(Number(msg.timestamp) * 1000) : new Date();
        await db.update(customers).set({ lastInboundAt: at }).where(eq(customers.id, cust.id));
        const text = (msg.text?.body ?? "")
          .trim()
          .toLowerCase()
          .normalize("NFD")
          .replace(/[̀-ͯ]/g, "");
        if (OPT_OUT.has(text)) {
          await db.insert(consents).values({
            companyId,
            customerId: cust.id,
            status: "revoked",
            source: "cliente pediu pelo WhatsApp",
          });
          await audit(db, {
            scope: "system",
            action: "consent.revoked",
            companyId,
            targetType: "customer",
            targetId: cust.id,
            metadata: { via: "webhook" },
          });
        }
        result.inbound++;
      }
    }
  }
  return result;
}
