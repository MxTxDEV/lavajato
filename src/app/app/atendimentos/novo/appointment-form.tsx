"use client";

import { useActionState, useEffect, useMemo, useState, useTransition } from "react";
import { createAppointmentAction, slotsAction } from "@/app/app/actions";
import { Button, cx } from "@/components/ui";
import { formatBRL } from "@/lib/money";
import { SIZE_LABEL, type VehicleSize } from "@/lib/labels";

type Service = {
  id: string;
  name: string;
  kind: "main" | "extra";
  durationMinutes: number;
  prices: Record<VehicleSize, number>;
};
type Vehicle = { id: string; model: string; plate: string | null; size: VehicleSize };

export function AppointmentForm({
  customerId,
  vehicles,
  services,
  defaultDate,
  today,
}: {
  customerId: string;
  vehicles: Vehicle[];
  services: Service[];
  defaultDate: string;
  today: string;
}) {
  const [state, formAction, pending] = useActionState(createAppointmentAction, null);
  const [key] = useState(() => crypto.randomUUID());
  const [vehicleId, setVehicleId] = useState(vehicles[0]?.id ?? "");
  const [selected, setSelected] = useState<string[]>([]);
  const [mode, setMode] = useState<"schedule" | "walkin">(defaultDate === today ? "walkin" : "schedule");
  const [date, setDate] = useState(defaultDate);
  const [time, setTime] = useState("");
  const [slots, setSlots] = useState<string[] | null>(null);
  const [loadingSlots, startSlots] = useTransition();

  const vehicle = vehicles.find((v) => v.id === vehicleId);
  const chosen = services.filter((s) => selected.includes(s.id));
  const total = vehicle ? chosen.reduce((a, s) => a + s.prices[vehicle.size], 0) : 0;
  const duration = Math.max(15, chosen.reduce((a, s) => a + s.durationMinutes, 0));
  const hasMain = chosen.some((s) => s.kind === "main");

  useEffect(() => {
    if (mode !== "schedule" || !date) return;
    startSlots(async () => {
      const s = await slotsAction(date, duration);
      setSlots(s);
      setTime((t) => (s.includes(t) ? t : ""));
    });
  }, [date, duration, mode]);

  const mains = useMemo(() => services.filter((s) => s.kind === "main"), [services]);
  const extras = useMemo(() => services.filter((s) => s.kind === "extra"), [services]);

  const toggle = (id: string) => setSelected((cur) => (cur.includes(id) ? cur.filter((x) => x !== id) : [...cur, id]));

  const serviceRow = (s: Service) => (
    <label
      key={s.id}
      className={cx(
        "flex min-h-14 cursor-pointer items-center justify-between gap-3 rounded-xl border px-3 py-2",
        selected.includes(s.id) ? "border-brand-500 bg-brand-50" : "border-slate-200 bg-white",
      )}
    >
      <span className="flex items-center gap-3">
        <input
          type="checkbox"
          name={s.kind === "main" ? "serviceIds" : "extraIds"}
          value={s.id}
          checked={selected.includes(s.id)}
          onChange={() => toggle(s.id)}
          className="h-5 w-5 accent-brand-600"
        />
        <span>
          <span className="font-medium">{s.name}</span>
          <span className="block text-xs text-slate-500">{s.durationMinutes} min</span>
        </span>
      </span>
      <span className="font-semibold">{vehicle ? formatBRL(s.prices[vehicle.size]) : "—"}</span>
    </label>
  );

  return (
    <form action={formAction} className="space-y-6">
      <input type="hidden" name="idempotencyKey" value={key} />
      <input type="hidden" name="customerId" value={customerId} />

      <fieldset>
        <legend className="mb-2 font-semibold">Veículo</legend>
        <div className="space-y-2">
          {vehicles.map((v) => (
            <label
              key={v.id}
              className={cx(
                "flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border px-3",
                vehicleId === v.id ? "border-brand-500 bg-brand-50" : "border-slate-200 bg-white",
              )}
            >
              <input type="radio" name="vehicleId" value={v.id} checked={vehicleId === v.id} onChange={() => setVehicleId(v.id)} className="h-5 w-5 accent-brand-600" />
              <span>
                <span className="font-medium">{v.model}</span>
                <span className="block text-xs text-slate-500">
                  {SIZE_LABEL[v.size]}
                  {v.plate && ` · ${v.plate}`}
                </span>
              </span>
            </label>
          ))}
        </div>
      </fieldset>

      <fieldset>
        <legend className="mb-2 font-semibold">Serviço</legend>
        {mains.length === 0 ? (
          <p className="text-sm text-slate-500">Nenhum serviço ativo. Cadastre em Mais › Serviços.</p>
        ) : (
          <div className="space-y-2">{mains.map(serviceRow)}</div>
        )}
      </fieldset>

      {extras.length > 0 && (
        <fieldset>
          <legend className="mb-2 font-semibold">Extras</legend>
          <div className="space-y-2">{extras.map(serviceRow)}</div>
        </fieldset>
      )}

      <fieldset>
        <legend className="mb-2 font-semibold">Quando</legend>
        <div className="mb-3 grid grid-cols-2 gap-2" role="radiogroup">
          {(
            [
              ["walkin", "Chegou agora"],
              ["schedule", "Agendar horário"],
            ] as const
          ).map(([v, l]) => (
            <label
              key={v}
              className={cx(
                "flex min-h-12 cursor-pointer items-center justify-center rounded-xl border text-sm font-semibold",
                mode === v ? "border-brand-500 bg-brand-50 text-brand-700" : "border-slate-200 bg-white",
              )}
            >
              <input type="radio" name="mode" value={v} checked={mode === v} onChange={() => setMode(v)} className="sr-only" />
              {l}
            </label>
          ))}
        </div>
        {mode === "schedule" && (
          <div className="space-y-3">
            <div>
              <label htmlFor="date" className="label">
                Data
              </label>
              <input id="date" name="date" type="date" min={today} className="input" value={date} onChange={(e) => setDate(e.target.value)} required />
            </div>
            <div>
              <p className="label" id="time-label">
                Horário {loadingSlots && <span className="text-slate-400">(carregando…)</span>}
              </p>
              <input type="hidden" name="time" value={time} />
              {slots && slots.length === 0 && !loadingSlots && (
                <p className="text-sm text-amber-700">Sem horários livres nesse dia para essa duração.</p>
              )}
              <div className="grid grid-cols-4 gap-2" role="radiogroup" aria-labelledby="time-label">
                {slots?.map((s) => (
                  <button
                    key={s}
                    type="button"
                    role="radio"
                    aria-checked={time === s}
                    onClick={() => setTime(s)}
                    className={cx(
                      "min-h-11 rounded-lg border text-sm font-semibold",
                      time === s ? "border-brand-600 bg-brand-600 text-white" : "border-slate-200 bg-white",
                    )}
                  >
                    {s}
                  </button>
                ))}
              </div>
            </div>
          </div>
        )}
      </fieldset>

      <div>
        <label htmlFor="notes" className="label">
          Observação (opcional)
        </label>
        <textarea id="notes" name="notes" rows={2} maxLength={500} className="input" />
      </div>

      <div className="sticky bottom-20 z-10 rounded-2xl bg-white p-3 shadow-lg ring-1 ring-slate-200 md:bottom-4">
        <div className="mb-2 flex justify-between text-sm">
          <span>Duração: {duration} min</span>
          <span className="text-base font-bold">Total: {formatBRL(total)}</span>
        </div>
        {state && !state.ok && (
          <p role="alert" className="mb-2 rounded-lg bg-red-50 px-3 py-2 text-sm text-red-700">
            {state.error}
          </p>
        )}
        <Button type="submit" size="lg" full disabled={pending || !hasMain || !vehicleId || (mode === "schedule" && !time)}>
          {pending ? "Salvando…" : mode === "walkin" ? "Registrar chegada" : "Agendar"}
        </Button>
      </div>
    </form>
  );
}
