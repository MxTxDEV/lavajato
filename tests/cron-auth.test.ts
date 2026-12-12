import { beforeAll, describe, expect, it } from "vitest";
import { SignJWT, createLocalJWKSet, exportJWK, generateKeyPair, type JWTVerifyGetKey } from "jose";
import { CRON_OIDC_AUDIENCE, GITHUB_OIDC_ISSUER, isAuthorizedCronRequest } from "@/server/cron-auth";

describe("quem pode disparar o processador da fila", () => {
  let keys: JWTVerifyGetKey;
  let sign: (claims: Record<string, unknown>, opts?: { iss?: string; aud?: string }) => Promise<string>;
  const repo = "MxTxDEV/lavajato";

  beforeAll(async () => {
    const { publicKey, privateKey } = await generateKeyPair("RS256");
    const jwk = { ...(await exportJWK(publicKey)), kid: "k1", alg: "RS256" };
    keys = createLocalJWKSet({ keys: [jwk] });
    sign = (claims, opts = {}) =>
      new SignJWT(claims)
        .setProtectedHeader({ alg: "RS256", kid: "k1" })
        .setIssuer(opts.iss ?? GITHUB_OIDC_ISSUER)
        .setAudience(opts.aud ?? CRON_OIDC_AUDIENCE)
        .setIssuedAt()
        .setExpirationTime("5m")
        .sign(privateKey);
  });

  const check = (auth: string | null, extra: Partial<{ cronSecret: string; githubRepository: string }> = {}) =>
    isAuthorizedCronRequest(auth, { githubRepository: repo, keys, ...extra });

  it("aceita o token do GitHub Actions deste repositório (agendado ou manual)", async () => {
    expect(await check(`Bearer ${await sign({ repository: repo, event_name: "schedule" })}`)).toBe(true);
    expect(await check(`Bearer ${await sign({ repository: "mxtxdev/LAVAJATO", event_name: "workflow_dispatch" })}`)).toBe(true);
  });

  it("recusa outro repositório, outro evento, outro público e outro emissor", async () => {
    expect(await check(`Bearer ${await sign({ repository: "alguem/lavajato", event_name: "schedule" })}`)).toBe(false);
    expect(await check(`Bearer ${await sign({ repository: repo, event_name: "pull_request" })}`)).toBe(false);
    expect(await check(`Bearer ${await sign({ repository: repo, event_name: "schedule" }, { aud: "outro" })}`)).toBe(false);
    expect(await check(`Bearer ${await sign({ repository: repo, event_name: "schedule" }, { iss: "https://falso.exemplo" })}`)).toBe(false);
  });

  it("recusa token adulterado, vazio ou sem configuração", async () => {
    const t = await sign({ repository: repo, event_name: "schedule" });
    expect(await check(`Bearer ${t.slice(0, -4)}abcd`)).toBe(false);
    expect(await check(null)).toBe(false);
    expect(await check("Bearer qualquer-coisa")).toBe(false);
    expect(await isAuthorizedCronRequest(`Bearer ${t}`, { keys })).toBe(false);
  });

  it("continua aceitando o CRON_SECRET", async () => {
    expect(await check("Bearer segredo-123", { cronSecret: "segredo-123" })).toBe(true);
    expect(await check("Bearer errado", { cronSecret: "segredo-123" })).toBe(false);
  });
});
