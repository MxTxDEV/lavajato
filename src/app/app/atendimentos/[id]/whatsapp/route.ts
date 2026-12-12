import { requireTenantPage } from "@/server/session";
import { manualMessage } from "@/server/services/whatsapp";
import { EVENT_LABEL, type MessageEvent } from "@/lib/labels";

export const dynamic = "force-dynamic";

/**
 * "Abrir WhatsApp": monta o link wa.me com o texto preenchido e redireciona.
 * Não registra a mensagem como enviada — quem envia é o lavador, no WhatsApp.
 */
export async function GET(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const ctx = await requireTenantPage();
  const { id } = await params;
  const ev = new URL(req.url).searchParams.get("evento") ?? "ready";
  if (!(ev in EVENT_LABEL)) return new Response("Evento inválido", { status: 400 });
  try {
    const m = await manualMessage(ctx, id, ev as MessageEvent);
    return new Response(null, { status: 302, headers: { Location: m.link, "Cache-Control": "no-store" } });
  } catch {
    return new Response("Atendimento não encontrado", { status: 404 });
  }
}
