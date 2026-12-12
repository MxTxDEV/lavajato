import { redirect } from "next/navigation";
import { eq } from "drizzle-orm";
import { getSession } from "@/server/session";
import { db } from "@/server/db";
import { user } from "@/server/db/schema";

export const dynamic = "force-dynamic";

export default async function Home() {
  const s = await getSession();
  if (!s) redirect("/entrar");
  const [u] = await db.select({ isSuperAdmin: user.isSuperAdmin }).from(user).where(eq(user.id, s.user.id));
  redirect(u?.isSuperAdmin ? "/admin" : "/app/hoje");
}
