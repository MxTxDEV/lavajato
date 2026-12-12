import { isAuthorizedCronRequest } from "@/server/cron-auth";
import { processDueJobs } from "@/server/whatsapp/processor";

export const dynamic = "force-dynamic";

/**
 * Processador da fila para quem não roda o worker contínuo (npm run worker).
 * Aceita "Authorization: Bearer $CRON_SECRET" (agendador externo ou Vercel
 * Cron, que chama com GET) ou o token OIDC do GitHub Actions do repositório
 * configurado em CRON_GITHUB_REPOSITORY (.github/workflows/fila-whatsapp.yml).
 */
async function handle(req: Request) {
  if (!(await isAuthorizedCronRequest(req.headers.get("authorization")))) {
    return new Response("Unauthorized", { status: 401 });
  }
  const summary = await processDueJobs();
  return Response.json(summary);
}

export const POST = handle;
export const GET = handle;
