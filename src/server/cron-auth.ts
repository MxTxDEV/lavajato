import { createRemoteJWKSet, jwtVerify, type JWTVerifyGetKey } from "jose";
import { safeEqual } from "./crypto";

export const GITHUB_OIDC_ISSUER = "https://token.actions.githubusercontent.com";
/** Público (aud) que o workflow pede ao GitHub. Precisa ser igual em .github/workflows/fila-whatsapp.yml. */
export const CRON_OIDC_AUDIENCE = "lavajato-fila";
const ALLOWED_EVENTS = new Set(["schedule", "workflow_dispatch"]);

let jwks: JWTVerifyGetKey | undefined;
function githubKeys() {
  jwks ??= createRemoteJWKSet(new URL(`${GITHUB_OIDC_ISSUER}/.well-known/jwks`));
  return jwks;
}

/**
 * Quem pode disparar o processador da fila:
 * - quem tiver o CRON_SECRET (Bearer), por exemplo um agendador externo; ou
 * - o GitHub Actions do repositório em CRON_GITHUB_REPOSITORY, com o token
 *   OIDC que o próprio GitHub assina a cada execução (agendada ou manual).
 *   Nenhum segredo precisa ser copiado para o GitHub.
 */
export async function isAuthorizedCronRequest(
  authorization: string | null,
  opts: { cronSecret?: string; githubRepository?: string; keys?: JWTVerifyGetKey } = {
    cronSecret: process.env.CRON_SECRET,
    githubRepository: process.env.CRON_GITHUB_REPOSITORY,
  },
): Promise<boolean> {
  const auth = authorization ?? "";
  if (opts.cronSecret && safeEqual(auth, `Bearer ${opts.cronSecret}`)) return true;
  if (!opts.githubRepository || !auth.startsWith("Bearer ")) return false;
  try {
    const { payload } = await jwtVerify(auth.slice(7), opts.keys ?? githubKeys(), {
      issuer: GITHUB_OIDC_ISSUER,
      audience: CRON_OIDC_AUDIENCE,
      algorithms: ["RS256"],
    });
    const repo = typeof payload.repository === "string" ? payload.repository : "";
    const event = typeof payload.event_name === "string" ? payload.event_name : "";
    return repo.toLowerCase() === opts.githubRepository.toLowerCase() && ALLOWED_EVENTS.has(event);
  } catch {
    return false;
  }
}
