/** Interface comum entre a Cloud API da Meta e o simulador. */

export type Credentials = { phoneNumberId: string; accessToken: string };

export type ProviderTemplate = {
  name: string;
  language: string;
  status: string; // APPROVED, PENDING, REJECTED, PAUSED, DISABLED...
  category: string | null;
  bodyText: string | null;
  bodyParamCount: number;
};

export type SendTemplateInput = {
  to: string; // dígitos E.164 sem "+"
  templateName: string;
  language: string;
  bodyParams: string[];
};

export type SendResult =
  | { ok: true; messageId: string }
  | {
      ok: false;
      /** retryable: seguro tentar de novo; permanent: não tentar; ambiguous: pode ter sido enviado — não reenviar às cegas */
      kind: "retryable" | "permanent" | "ambiguous";
      code?: string;
      message: string;
    };

export interface WhatsAppProvider {
  readonly name: "meta" | "simulator";
  verifyPhoneNumber(
    creds: Credentials,
  ): Promise<{ ok: true; displayPhoneNumber: string; verifiedName: string } | { ok: false; message: string }>;
  listTemplates(
    creds: Credentials & { wabaId: string },
  ): Promise<{ ok: true; templates: ProviderTemplate[] } | { ok: false; message: string }>;
  sendTemplate(creds: Credentials, input: SendTemplateInput): Promise<SendResult>;
}

/** Conta parâmetros {{1}}, {{2}}... no corpo de um template da Meta. */
export function countBodyParams(text: string | null | undefined): number {
  if (!text) return 0;
  const nums = new Set<number>();
  for (const m of text.matchAll(/\{\{\s*(\d+)\s*\}\}/g)) nums.add(Number(m[1]));
  return nums.size;
}
