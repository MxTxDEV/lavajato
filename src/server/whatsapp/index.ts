import { MetaCloudProvider } from "./meta-provider";
import type { WhatsAppProvider } from "./provider";
import { SimulatorProvider } from "./simulator-provider";

export type ProviderMode = "meta" | "simulator" | "disabled";

export function providerMode(): ProviderMode {
  const m = process.env.WHATSAPP_PROVIDER;
  if (m === "simulator") {
    if (process.env.NODE_ENV === "production") return "disabled";
    return "simulator";
  }
  if (m === "meta") return "meta";
  return "disabled";
}

let override: WhatsAppProvider | null = null;
/** Apenas para testes. */
export function setProviderForTests(p: WhatsAppProvider | null) {
  override = p;
}

export function getProvider(): WhatsAppProvider | null {
  if (override) return override;
  const mode = providerMode();
  if (mode === "meta") return new MetaCloudProvider();
  if (mode === "simulator") return new SimulatorProvider();
  return null;
}
