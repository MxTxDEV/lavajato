import { timingSafeEqual } from "node:crypto";
import { asc, sql } from "drizzle-orm";
import { db } from "@/server/db";
import { appointments, companies, invitations, memberships } from "@/server/db/schema";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";
const headers = { "Cache-Control": "private, no-store, max-age=0" };

export function GET(request: Request) {
  const key = process.env.FINANCEIRO_CEREBRO_TOKEN;
  const auth = request.headers.get("Authorization") ?? "";
  if (!key || key.length < 40) return Response.json({ error: "not_found" }, { status:404, headers });
  const expected = Buffer.from(`Bearer ${key}`);
  const received = Buffer.from(auth);
  if (received.length !== expected.length || !timingSafeEqual(received, expected)) {
    return Response.json({ error: "unauthorized" }, { status:401, headers });
  }
  return consultar();
}

async function consultar() {
  try {
    const rows = await db.select({
      id: companies.id,
      nome: companies.name,
      empresaAtiva: sql<boolean>`${companies.status} = 'active'`,
      aceita: sql<boolean>`exists (select 1 from ${invitations} i where i.company_id = ${companies}.id and i.role = 'owner' and i.accepted_at is not null)`,
      membro: sql<boolean>`exists (select 1 from ${memberships} m where m.company_id = ${companies}.id and m.role = 'owner' and m.active)`,
      emUso: sql<boolean>`exists (select 1 from ${appointments} a where a.company_id = ${companies}.id)`,
    }).from(companies).orderBy(asc(companies.id)).limit(1001);
    if (rows.length > 1000) return Response.json({ error: "limit" }, { status:503, headers });
    return Response.json({empresas: rows.map(r=>({
      id:r.id,
      nome:r.nome,
      status:!r.empresaAtiva ? "suspenso" : r.membro || (r.emUso && !r.aceita) ? "ativo" : r.aceita ? "suspenso" : "pendente",
    }))},{headers});
  } catch {
    return Response.json({error:"unavailable"},{status:503,headers});
  }
}
