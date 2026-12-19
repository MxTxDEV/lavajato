"use client";

import Link from "next/link";
import { useActionState, useEffect, useMemo, useState } from "react";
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
  quickPhone,
  quickName,
  initialServiceId,
  initialTime,
  vehicles,
  services,
  defaultDate,
  today,
  startScheduled,
  canManageServices,
}: {
  customerId?: string;
  quickPhone?: string;
  quickName?: string;
  initialServiceId?: string;
  initialTime?: string;
  vehicles: Vehicle[];
  services: Service[];
  defaultDate: string;
  today: string;
  startScheduled: boolean;
  canManageServices: boolean;
}) {
  const quick = !customerId;
  const [name, setName] = useState(quickName ?? "");
  const [phone, setPhone] = useState(quickPhone ?? "");
  const [address, setAddress] = useState("");
  const [model, setModel] = useState("");
  const [size, setSize] = useState<VehicleSize>("medium");
  const [consent, setConsent] = useState(false);
  const [state, formAction, pending] = useActionState(createAppointmentAction, null);
  const [key] = useState(() => crypto.randomUUID());
  const [vehicleId, setVehicleId] = useState(vehicles[0]?.id ?? "");
  const [selected, setSelected] = useState<string[]>(initialServiceId && services.some(s=>s.id===initialServiceId) ? [initialServiceId] : []);
  const [mode, setMode] = useState<"schedule" | "walkin">(startScheduled ? "schedule" : "walkin");
  const [date, setDate] = useState(defaultDate);
  const [time, setTime] = useState(initialTime ?? "");
  const [slotResult, setSlotResult] = useState<{ key: string; times: string[]; failed?: boolean } | null>(null);
  const [attempt, setAttempt] = useState(0);

  const vehicle = vehicles.find((v) => v.id === vehicleId);
  const pricingSize = quick ? size : vehicle?.size;
  const chosen = services.filter((s) => selected.includes(s.id));
  const total = pricingSize ? chosen.reduce((a, s) => a + s.prices[pricingSize], 0) : 0;
  const duration = Math.max(15, chosen.reduce((a, s) => a + s.durationMinutes, 0));
  const hasMain = chosen.some((s) => s.kind === "main");

  const requestKey = `${date}/${duration}/${attempt}`;
  const slots = slotResult?.key === requestKey ? slotResult.times : null;
  const loadingSlots = mode === "schedule" && !!date && hasMain && !slots;
  const slotFailed = slotResult?.key === requestKey && slotResult.failed;
  const validTime = slots?.includes(time) ? time : "";

  useEffect(() => {
    if (mode !== "schedule" || !date || !hasMain) return;
    let current = true;
    slotsAction(date, duration).then((times) => {
      if (!current) return;
      setSlotResult({key:requestKey,times});
      setTime((t) => times.includes(t) ? t : "");
    }).catch(() => { if (current) setSlotResult({key:requestKey,times:[],failed:true}); });
    return () => { current = false; };
  }, [date, duration, mode, hasMain, requestKey]);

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
      <span className="font-semibold">{pricingSize ? formatBRL(s.prices[pricingSize]) : "—"}</span>
    </label>
  );

  return (
    <form action={formAction} className="space-y-6">
      <input type="hidden" name="idempotencyKey" value={key} />
      {quick ? (
        <fieldset className="space-y-3 rounded-2xl border border-slate-200 bg-white p-4">
          <legend className="px-1 font-semibold">Cliente novo, direto no atendimento</legend>
          <p className="text-sm text-slate-600">Preencha nome e telefone. O cadastro é criado junto com o atendimento; você pode completar a ficha depois.</p>
          <input type="hidden" name="clientMode" value="quick" />
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="space-y-1"><span className="label">Nome do cliente</span><input name="quickName" required minLength={2} maxLength={100} className="input" value={name} onChange={(e)=>setName(e.target.value)} /></label>
            <label className="space-y-1"><span className="label">Telefone ou WhatsApp</span><input name="quickPhone" type="tel" inputMode="tel" required minLength={8} maxLength={30} placeholder="(11) 98888-7777" className="input" value={phone} onChange={(e)=>setPhone(e.target.value)} /></label>
          </div>
          <label className="space-y-1"><span className="label">Endereço (opcional)</span><input name="quickAddress" maxLength={250} className="input" value={address} onChange={(e)=>setAddress(e.target.value)} /></label>
          <label className="space-y-1"><span className="label">Porte usado para calcular o preço</span>
            <select name="quickVehicleSize" className="input" value={size} onChange={(e)=>setSize(e.target.value as VehicleSize)}>
              <option value="small">Pequeno</option><option value="medium">Médio</option><option value="large">Grande</option>
            </select>
          </label>
          <p className="text-xs text-slate-500">O preço começa no porte médio. Confira antes de salvar.</p>
          <details>
            <summary className="cursor-pointer text-sm font-semibold text-brand-700">Modelo do veículo e autorização de mensagens (opcionais)</summary>
            <div className="mt-2 space-y-3">
              <label className="space-y-1"><span className="label">Modelo do veículo</span><input name="quickVehicleModel" maxLength={60} className="input" value={model} onChange={(e)=>setModel(e.target.value)} /></label>
              <label className="flex gap-2 text-sm"><input type="checkbox" name="quickConsent" className="size-5 shrink-0 accent-brand-600" checked={consent} onChange={(e)=>setConsent(e.target.checked)} /> O cliente autorizou mensagens automáticas neste WhatsApp.</label>
            </div>
          </details>
        </fieldset>
      ) : (
        <fieldset>
          <legend className="mb-2 font-semibold">1. Veículo</legend>
          <input type="hidden" name="customerId" value={customerId} />
          <div className="space-y-2">
            {vehicles.map((v) => (
              <label key={v.id} className={cx("flex min-h-14 cursor-pointer items-center gap-3 rounded-xl border px-3",
                vehicleId === v.id ? "border-brand-500 bg-brand-50" : "border-slate-200 bg-white")}>
                <input type="radio" name="vehicleId" value={v.id} checked={vehicleId === v.id} onChange={() => setVehicleId(v.id)} className="h-5 w-5 accent-brand-600" />
                <span><span className="font-medium">{v.model}</span>
                  <span className="block text-xs text-slate-500">{SIZE_LABEL[v.size]}{v.plate && ` · ${v.plate}`}</span>
                </span>
              </label>
            ))}
          </div>
        </fieldset>
      )}

      <fieldset>
        <legend className="mb-2 font-semibold">2. Serviços</legend>
        {mains.length === 0 ? (
          <p className="text-sm text-slate-500">Nenhum serviço ativo. {canManageServices ? "Cadastre em Mais › Serviços." : "Peça ao dono para cadastrar um serviço."}</p>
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
        <legend className="mb-2 font-semibold">3. Quando</legend>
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
              <input type="radio" name="mode" value={v} checked={mode === v} onChange={() => { setMode(v); setTime(""); setSlotResult(null); }} className="sr-only" />
              {l}
            </label>
          ))}
        </div>
        <p className="mb-3 text-sm text-slate-600">{mode === "walkin" ? "O carro entra agora na fila como Chegou, sem reservar outro horário." : "Escolha um horário livre para reservar o atendimento."}</p>
        {mode === "schedule" && (
          <div className="space-y-3">
            <div>
              <label htmlFor="date" className="label">
                Data
              </label>
              <input id="date" name="date" type="date" min={today} className="input" value={date} onChange={(e) => { setDate(e.target.value); setTime(""); setSlotResult(null); }} required />
            </div>
            <div>
              <p className="label" id="time-label">
                Horário {loadingSlots && <span className="text-slate-400">(carregando…)</span>}
              </p>
              <input type="hidden" name="time" value={validTime} />
              {!hasMain && <p className="text-sm text-slate-600">Escolha um serviço para ver os horários que comportam a duração.</p>}
              {slotFailed && <p role="status" className="text-sm text-amber-700">Não foi possível consultar os horários. <button type="button" className="underline" onClick={() => setAttempt((n) => n + 1)}>Tentar novamente</button></p>}
              {hasMain && slots && slots.length === 0 && !loadingSlots && !slotFailed && (
                <p className="text-sm text-amber-700">Sem horários livres nesse dia para essa duração.</p>
              )}
              <div className="grid grid-cols-4 gap-2" role="group" aria-labelledby="time-label">
                {slots?.map((s) => (
                  <button
                    key={s}
                    type="button"
                    aria-pressed={validTime === s}
                    onClick={() => setTime(s)}
                    className={cx(
                      "min-h-11 rounded-lg border text-sm font-semibold",
                      validTime === s ? "border-brand-600 bg-brand-600 text-white" : "border-slate-200 bg-white",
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
            {quick && state.error.includes("Já existe um cliente") && (
              <>{" "}<Link className="underline" href={`/app/atendimentos/novo?${new URLSearchParams({q:phone,dia:date,modo:mode==="schedule"?"agenda":""})}`}>Procurar este telefone</Link></>
            )}
          </p>
        )}
        <Button type="submit" size="lg" full disabled={pending || !hasMain || (!quick && !vehicleId) || (mode === "schedule" && (!validTime || !date || date < today))}>
          {pending ? "Salvando…" : mode === "walkin" ? "Registrar chegada" : "Agendar"}
        </Button>
      </div>
    </form>
  );
}
