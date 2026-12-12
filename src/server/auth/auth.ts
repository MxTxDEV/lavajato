import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { nextCookies } from "better-auth/next-js";
import { twoFactor } from "better-auth/plugins/two-factor";
import { db } from "@/server/db";
import * as schema from "@/server/db/schema";

function createAuth() {
  return betterAuth({
    appName: "LavaJato",
    secret: process.env.BETTER_AUTH_SECRET,
    baseURL: process.env.BETTER_AUTH_URL,
    database: drizzleAdapter(db, {
      provider: "pg",
      schema: {
        user: schema.user,
        session: schema.session,
        account: schema.account,
        verification: schema.verification,
        twoFactor: schema.twoFactor,
      },
    }),
    emailAndPassword: {
      enabled: true,
      // Sem cadastro público: contas nascem apenas de convites ou do script de Super Admin.
      disableSignUp: true,
      minPasswordLength: 10,
      maxPasswordLength: 128,
    },
    user: {
      additionalFields: {
        isSuperAdmin: { type: "boolean", required: false, defaultValue: false, input: false },
      },
    },
    session: {
      expiresIn: 60 * 60 * 24 * 14,
      updateAge: 60 * 60 * 24,
    },
    rateLimit: { enabled: process.env.NODE_ENV === "production", window: 60, max: 30 },
    advanced: {
      useSecureCookies: process.env.BETTER_AUTH_URL?.startsWith("https://") ?? false,
    },
    plugins: [twoFactor({ issuer: "LavaJato Admin" }), nextCookies()],
  });
}

type Auth = ReturnType<typeof createAuth>;
const g = globalThis as unknown as { __lavajatoAuth?: Auth };

export function getAuth(): Auth {
  if (!g.__lavajatoAuth) g.__lavajatoAuth = createAuth();
  return g.__lavajatoAuth;
}
