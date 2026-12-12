import { safeEqual } from "@/server/crypto";
import { processWebhookPayload, verifySignature } from "@/server/whatsapp/webhook";

export const dynamic = "force-dynamic";

/** Verificação do endpoint pela Meta (hub.challenge). */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const mode = url.searchParams.get("hub.mode");
  const token = url.searchParams.get("hub.verify_token") ?? "";
  const challenge = url.searchParams.get("hub.challenge") ?? "";
  const expected = process.env.META_WEBHOOK_VERIFY_TOKEN;
  if (mode === "subscribe" && expected && safeEqual(token, expected)) {
    return new Response(challenge, { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return new Response("Forbidden", { status: 403 });
}

/** Eventos: assinatura validada sobre o corpo BRUTO antes de qualquer parse. */
export async function POST(req: Request) {
  const raw = await req.text();
  if (!verifySignature(raw, req.headers.get("x-hub-signature-256"))) {
    return new Response("Invalid signature", { status: 401 });
  }
  let payload: unknown;
  try {
    payload = JSON.parse(raw);
  } catch {
    return new Response("Bad request", { status: 400 });
  }
  try {
    await processWebhookPayload(payload as Parameters<typeof processWebhookPayload>[0]);
  } catch (err) {
    console.error("[webhook] falha ao processar:", err instanceof Error ? err.message : "erro");
    return new Response("Error", { status: 500 }); // Meta reenviará; eventos são deduplicados
  }
  return new Response("OK", { status: 200 });
}
