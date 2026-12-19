import Link from "next/link";
import type { AppointmentListItem } from "@/server/services/appointments";
import { ACTION_LABEL, NEXT_STATUS } from "@/server/services/appointments";
import { changeStatusAction } from "@/app/app/actions";
import { ActionForm } from "./action-form";
import { SubmitButton } from "./submit-button";
import { StatusBadge, buttonClass } from "./ui";
import { formatBRL } from "@/lib/money";
import { fmtTime } from "@/lib/time";
import { SIZE_LABEL } from "@/lib/labels";

/** Cartão do atendimento com a próxima ação em um toque. */
export function AppointmentCard({
  a,
  tz,
  showAction = true,
  showPay = false,
}: {
  a: AppointmentListItem;
  tz: string;
  showAction?: boolean;
  showPay?: boolean;
}) {
  const next = NEXT_STATUS[a.status];
  const balance = a.agreedTotalCents - a.paidCents;
  return (
    <article className="rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <Link href={`/app/atendimentos/${a.id}`} className="block">
        <div className="flex items-start justify-between gap-2">
          <div className="min-w-0">
            <p className="text-sm font-semibold text-slate-500">
              {fmtTime(a.startsAt, tz)}–{fmtTime(a.endsAt, tz)}
              {a.walkIn && " · sem agendamento"}
            </p>
            <h3 className="truncate text-lg font-bold">
              {a.vehicleModel}
              {a.vehiclePlate && <span className="ml-2 font-mono text-sm text-slate-500">{a.vehiclePlate}</span>}
            </h3>
            <p className="truncate text-sm text-slate-600">
              {a.customerName} · {SIZE_LABEL[a.vehicleSize]}
            </p>
            <p className="truncate text-sm text-slate-500">{a.services}</p>
          </div>
          <div className="flex shrink-0 flex-col items-end gap-1">
            <StatusBadge status={a.status} />
            {showPay && balance > 0 && <span className="text-xs font-semibold text-amber-700">Falta {formatBRL(balance)}</span>}
          </div>
        </div>
      </Link>
      {showAction && (next || a.status === "ready") && (
        <div className="mt-3 flex flex-wrap gap-2">
          {a.status === "ready" && (
            <a
              href={`/app/atendimentos/${a.id}/whatsapp?evento=ready`}
              target="_blank"
              rel="noopener noreferrer"
              className={buttonClass("whatsapp", "md") + " flex-1"}
            >
              Avisar cliente
            </a>
          )}
          {next && (
            <ActionForm action={changeStatusAction.bind(null, a.id, a.status, next)} className="min-w-[8rem] flex-1 [&_button]:w-full">
              <SubmitButton variant={next === "delivered" ? "secondary" : "primary"} pendingText="…">
                {ACTION_LABEL[next]}
              </SubmitButton>
            </ActionForm>
          )}
        </div>
      )}
    </article>
  );
}
