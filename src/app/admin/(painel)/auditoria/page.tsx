import type { Metadata } from "next";
import { requirePlatformPage } from "@/server/session";
import { listPlatformAudit } from "@/server/services/platform";
import { EmptyState, PageHeader } from "@/components/ui";
import { fmtDateTime } from "@/lib/time";

export const metadata: Metadata = { title: "Auditoria" };

export default async function AuditPage() {
  const ctx = await requirePlatformPage();
  const rows = await listPlatformAudit(ctx);
  return (
    <>
      <PageHeader title="Auditoria da plataforma" subtitle="Ações administrativas do Super Admin (últimas 200)." />
      {rows.length === 0 ? (
        <EmptyState title="Nenhuma ação registrada." />
      ) : (
        <div className="overflow-x-auto rounded-2xl border border-slate-200 bg-white">
          <table className="w-full min-w-[640px] text-left text-sm">
            <thead className="bg-slate-50 text-xs uppercase text-slate-500">
              <tr>
                <th className="p-3">Quando</th>
                <th className="p-3">Ação</th>
                <th className="p-3">Empresa</th>
                <th className="p-3">Quem</th>
                <th className="p-3">Detalhes</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-slate-100 align-top">
                  <td className="p-3 whitespace-nowrap">{fmtDateTime(r.createdAt, "America/Sao_Paulo")}</td>
                  <td className="p-3 font-mono text-xs">{r.action}</td>
                  <td className="p-3">{r.companyName ?? "—"}</td>
                  <td className="p-3">{r.actorEmail ?? "sistema"}</td>
                  <td className="p-3 font-mono text-xs text-slate-500">{r.metadata ? JSON.stringify(r.metadata) : ""}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </>
  );
}
