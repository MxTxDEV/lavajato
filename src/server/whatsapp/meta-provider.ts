import { countBodyParams, type Credentials, type SendResult, type WhatsAppProvider } from "./provider";

/**
 * WhatsApp Business Platform — Cloud API oficial da Meta.
 * Docs: https://developers.facebook.com/documentation/business-messaging/whatsapp/messages/send-messages
 * O token nunca é registrado em log nem devolvido ao navegador.
 */

const RETRYABLE_META_CODES = new Set(["4", "80007", "130429", "131048", "131056", "133016", "131000"]);

function graphBase() {
  const v = process.env.META_GRAPH_VERSION || "v23.0";
  return `https://graph.facebook.com/${v}`;
}

type GraphError = { error?: { message?: string; code?: number; error_subcode?: number; type?: string } };

async function graphFetch(url: string, token: string, init: RequestInit = {}) {
  return fetch(url, {
    ...init,
    headers: { Authorization: `Bearer ${token}`, "Content-Type": "application/json", ...(init.headers ?? {}) },
    signal: AbortSignal.timeout(15_000),
    cache: "no-store",
  });
}

function safeMessage(body: GraphError, fallback: string) {
  const m = body.error?.message ?? fallback;
  return m.slice(0, 300);
}

export class MetaCloudProvider implements WhatsAppProvider {
  readonly name = "meta" as const;

  async verifyPhoneNumber(creds: Credentials) {
    try {
      const res = await graphFetch(
        `${graphBase()}/${encodeURIComponent(creds.phoneNumberId)}?fields=display_phone_number,verified_name`,
        creds.accessToken,
      );
      const body = (await res.json().catch(() => ({}))) as GraphError & {
        display_phone_number?: string;
        verified_name?: string;
      };
      if (!res.ok) return { ok: false as const, message: safeMessage(body, `HTTP ${res.status}`) };
      return {
        ok: true as const,
        displayPhoneNumber: body.display_phone_number ?? "",
        verifiedName: body.verified_name ?? "",
      };
    } catch {
      return { ok: false as const, message: "Não foi possível contatar a Meta." };
    }
  }

  async listTemplates(creds: Credentials & { wabaId: string }) {
    try {
      const res = await graphFetch(
        `${graphBase()}/${encodeURIComponent(creds.wabaId)}/message_templates?fields=name,language,status,category,components&limit=200`,
        creds.accessToken,
      );
      const body = (await res.json().catch(() => ({}))) as GraphError & {
        data?: {
          name: string;
          language: string;
          status: string;
          category?: string;
          components?: { type: string; text?: string }[];
        }[];
      };
      if (!res.ok) return { ok: false as const, message: safeMessage(body, `HTTP ${res.status}`) };
      return {
        ok: true as const,
        templates: (body.data ?? []).map((t) => {
          const bodyText = t.components?.find((c) => c.type === "BODY")?.text ?? null;
          return {
            name: t.name,
            language: t.language,
            status: t.status,
            category: t.category ?? null,
            bodyText,
            bodyParamCount: countBodyParams(bodyText),
          };
        }),
      };
    } catch {
      return { ok: false as const, message: "Não foi possível contatar a Meta." };
    }
  }

  async sendTemplate(creds: Credentials, input: { to: string; templateName: string; language: string; bodyParams: string[] }): Promise<SendResult> {
    const payload = {
      messaging_product: "whatsapp",
      recipient_type: "individual",
      to: input.to,
      type: "template",
      template: {
        name: input.templateName,
        language: { code: input.language },
        components: input.bodyParams.length
          ? [{ type: "body", parameters: input.bodyParams.map((text) => ({ type: "text", text })) }]
          : [],
      },
    };
    let res: Response;
    try {
      res = await graphFetch(`${graphBase()}/${encodeURIComponent(creds.phoneNumberId)}/messages`, creds.accessToken, {
        method: "POST",
        body: JSON.stringify(payload),
      });
    } catch (err) {
      const code = (err as { cause?: { code?: string } })?.cause?.code;
      // Falha antes de conectar: a requisição não chegou à Meta → seguro tentar de novo.
      if (code === "ENOTFOUND" || code === "ECONNREFUSED" || code === "EAI_AGAIN") {
        return { ok: false, kind: "retryable", code, message: "Sem conexão com a Meta." };
      }
      // Timeout/conexão interrompida: a Meta pode ter recebido. Não reenviar às cegas.
      return { ok: false, kind: "ambiguous", code: code ?? "timeout", message: "Sem resposta da Meta (resultado incerto)." };
    }
    const body = (await res.json().catch(() => null)) as (GraphError & { messages?: { id: string }[] }) | null;
    if (res.ok && body?.messages?.[0]?.id) return { ok: true, messageId: body.messages[0].id };
    if (res.ok) return { ok: false, kind: "ambiguous", message: "Resposta da Meta sem ID da mensagem." };
    const code = body?.error?.code !== undefined ? String(body.error.code) : String(res.status);
    const message = safeMessage(body ?? {}, `HTTP ${res.status}`);
    if (res.status === 429 || RETRYABLE_META_CODES.has(code)) return { ok: false, kind: "retryable", code, message };
    if (res.status >= 500) return { ok: false, kind: "ambiguous", code, message };
    return { ok: false, kind: "permanent", code, message };
  }
}
