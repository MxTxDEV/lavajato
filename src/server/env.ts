import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL é obrigatório"),
  BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET precisa de 32+ caracteres"),
  BETTER_AUTH_URL: z.string().url().default("http://localhost:3000"),
  /** Exigir MFA (TOTP) para Super Admin. Padrão: true em produção. */
  SUPER_ADMIN_REQUIRE_MFA: z.enum(["true", "false"]).optional(),
  /** Chave AES-256 (32 bytes em base64) para cifrar tokens Meta. */
  WHATSAPP_TOKEN_ENCRYPTION_KEY: z.string().optional(),
  /** meta | simulator | disabled */
  WHATSAPP_PROVIDER: z.enum(["meta", "simulator", "disabled"]).default("disabled"),
  META_GRAPH_VERSION: z.string().default("v23.0"),
  META_APP_SECRET: z.string().optional(),
  META_WEBHOOK_VERIFY_TOKEN: z.string().optional(),
  CRON_SECRET: z.string().optional(),
  /** Habilita login de demonstração (apenas fora de produção). */
  DEMO_MODE: z.enum(["true", "false"]).default("false"),
});

export type Env = z.infer<typeof schema>;

let cached: Env | undefined;

export function env(): Env {
  if (cached) return cached;
  const parsed = schema.safeParse(process.env);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`).join("; ");
    throw new Error(`Configuração inválida: ${msg}`);
  }
  const e = parsed.data;
  if (e.NODE_ENV === "production") {
    if (e.WHATSAPP_PROVIDER === "simulator") {
      throw new Error("WHATSAPP_PROVIDER=simulator não é permitido em produção.");
    }
    if (e.DEMO_MODE === "true") {
      throw new Error("DEMO_MODE não é permitido em produção.");
    }
  }
  cached = e;
  return e;
}

export function isProduction() {
  return env().NODE_ENV === "production";
}

export function superAdminRequiresMfa() {
  const v = env().SUPER_ADMIN_REQUIRE_MFA;
  if (v) return v === "true";
  return isProduction();
}

export function demoEnabled() {
  return !isProduction() && env().DEMO_MODE === "true";
}
