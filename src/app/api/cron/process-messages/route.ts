import { safeEqual } from "@/server/crypto";
import { processDueJobs } from "@/server/whatsapp/processor";

export const dynamic = "force-dynamic";

/**
 * Alternativa ao worker contínuo (npm run worker): um agendador externo
 * chama este endpoint a cada minuto com "Authorization: Bearer $CRON_SECRET".
 * Aceita POST e GET (o Vercel Cron chama com GET e envia esse mesmo cabeçalho).
 */
async function handle(req: Request) {
  const secret = process.env.CRON_SECRET;
  const auth = req.headers.get("authorization") ?? "";
  if (!secret || !safeEqual(auth, `Bearer ${secret}`)) return new Response("Unauthorized", { status: 401 });
  const summary = await processDueJobs();
  return Response.json(summary);
}

export const POST = handle;
export const GET = handle;
