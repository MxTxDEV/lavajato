export function parseWhatsAppEmbeddedEvent(origin: string, data: unknown) {
  if (origin !== "https://www.facebook.com" && origin !== "https://web.facebook.com") return null;
  let payload: unknown = data;
  if (typeof data === "string") {
    if (data.length > 16_384) return null;
    try { payload = JSON.parse(data) as unknown; } catch { return null; }
  }
  if (!payload || typeof payload !== "object") return null;
  const event = payload as { type?: string; event?: string; data?: { waba_id?: unknown; phone_number_id?: unknown } };
  if (event.type !== "WA_EMBEDDED_SIGNUP") return null;
  if (event.event === "CANCEL" || event.event === "ERROR") return { status: "cancelled" } as const;
  if (event.event !== "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING") {
    return event.event?.startsWith("FINISH") ? { status: "unsupported" } as const : null;
  }
  const wabaId = event.data?.waba_id;
  const phoneNumberId = event.data?.phone_number_id;
  if (typeof wabaId !== "string" || !/^\d{5,25}$/.test(wabaId) || (phoneNumberId !== undefined && (typeof phoneNumberId !== "string" || !/^\d{5,25}$/.test(phoneNumberId)))) return null;
  return { status: "success", wabaId, phoneNumberId } as const;
}
