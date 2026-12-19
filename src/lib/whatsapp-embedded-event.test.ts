import { describe, expect, it } from "vitest";
import { parseWhatsAppEmbeddedEvent } from "./whatsapp-embedded-event";

const origin = "https://www.facebook.com";
const payload = { type: "WA_EMBEDDED_SIGNUP", event: "FINISH_WHATSAPP_BUSINESS_APP_ONBOARDING", data: { waba_id: "12345", phone_number_id: "67890" } };
describe("coexistência WhatsApp Business", () => {
  it("reconhece evento oficial de coexistência e extrai os IDs", () => {
    expect(parseWhatsAppEmbeddedEvent(origin, JSON.stringify(payload))).toEqual({ status: "success", wabaId: "12345", phoneNumberId: "67890" });
  });
  it("aceita a variante v5 que retorna só a conta", () => {
    expect(parseWhatsAppEmbeddedEvent(origin, { ...payload, data: { waba_id: "12345" } })).toMatchObject({ status: "success", wabaId: "12345" });
  });
  it("ignora origem parecida e conteúdo inválido", () => {
    expect(parseWhatsAppEmbeddedEvent("https://www.facebook.com.example.org", payload)).toBeNull();
    expect(parseWhatsAppEmbeddedEvent(origin, "{")).toBeNull();
    expect(parseWhatsAppEmbeddedEvent(origin, { ...payload, data: { waba_id: "../../../" } })).toBeNull();
  });
  it("não confunde migração comum com coexistência", () => {
    expect(parseWhatsAppEmbeddedEvent(origin, { ...payload, event: "FINISH" })).toEqual({ status: "unsupported" });
    expect(parseWhatsAppEmbeddedEvent(origin, { ...payload, event: "CANCEL" })).toEqual({ status: "cancelled" });
  });
});
