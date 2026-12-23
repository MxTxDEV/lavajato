import { z } from "zod";

const schema = z.object({
  NODE_ENV: z.enum(["development", "test", "production"]).default("development"),
  DATABASE_URL: z.string().min(1, "DATABASE_URL é obrigatório"),
  BETTER_AUTH_SECRET: z.string().min(32, "BETTER_AUTH_SECRET precisa de 32+ caracteres"),
  /** URL pública. Na Vercel, se vazia, usa o domínio de produção/deploy informado pela plataforma. */
  BETTER_AUTH_URL: z.string().url().optional(),
  /** Exigir MFA (TOTP) para Super Admin. Padrão: true em produção. */
  SUPER_ADMIN_REQUIRE_MFA: z.enum(["true", "false"]).optional(),
  /** Chave AES-256 (32 bytes em base64) para cifrar tokens Meta. */
  WHATSAPP_TOKEN_ENCRYPTION_KEY: z.string().optional(),
  /** evolution | meta | simulator | disabled */
  WHATSAPP_PROVIDER: z.enum(["evolution", "meta", "simulator", "disabled"]).default("disabled"),
  /** Servidor Evolution API da plataforma (WHATSAPP_PROVIDER=evolution). */
  EVOLUTION_API_URL: z.string().optional(),
  EVOLUTION_API_KEY: z.string().optional(),
  META_GRAPH_VERSION: z.string().default("v23.0"),
  META_APP_SECRET: z.string().optional(),
  META_WEBHOOK_VERIFY_TOKEN: z.string().optional(),
  CRON_SECRET: z.string().optional(),
  /**
   * Repositório "dono/nome" cujo GitHub Actions pode chamar o processador da
   * fila com um token OIDC do próprio GitHub (sem segredo compartilhado).
   */
  CRON_GITHUB_REPOSITORY: z
    .string()
    .regex(/^[A-Za-z0-9-]+\/[A-Za-z0-9._-]+$/, "CRON_GITHUB_REPOSITORY deve ser dono/repositorio")
    .optional(),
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

/**
 * URL pública do app (links de convite, cookies seguros, Better Auth).
 * Ordem: BETTER_AUTH_URL → domínio de produção da Vercel → URL do deploy da Vercel → localhost.
 */
export function appBaseUrl(): string {
  const explicit = process.env.BETTER_AUTH_URL?.trim();
  if (explicit) return explicit.replace(/\/+$/, "");
  const prod = process.env.VERCEL_PROJECT_PRODUCTION_URL;
  if (process.env.VERCEL_ENV === "production" && prod) return `https://${prod}`;
  if (process.env.VERCEL_URL) return `https://${process.env.VERCEL_URL}`;
  return "http://localhost:3000";
}

export function usesHttps(): boolean {
  return appBaseUrl().startsWith("https://");
}
