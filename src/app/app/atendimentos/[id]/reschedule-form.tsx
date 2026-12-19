"use client";

import { useEffect, useState } from "react";
import { slotsAction, rescheduleAction } from "@/app/app/actions";
import { ActionForm } from "@/components/action-form";
import { SubmitButton } from "@/components/submit-button";
import { cx } from "@/components/ui";

export function RescheduleForm({ id, initialDate, initialTime, today, duration }: {
  id: string; initialDate: string; initialTime: string; today: string; duration: number;
}) {
  const [date,setDate]=useState(initialDate<today?today:initialDate);
  const [time,setTime]=useState("");
  const [attempt,setAttempt]=useState(0);
  const [result,setResult]=useState<{key:string; slots:string[]; failure?:boolean}>();
  const key=`${date}/${attempt}`;
  const data=result?.key===key ? result : undefined;
  const available=data?.slots.filter(slot=>date!==initialDate||slot!==initialTime) ?? [];
  const selected=available.includes(time)?time:"";
  useEffect(()=>{
    if(!date||date<today)return;
    let current=true;
    slotsAction(date,duration,id).then(slots=>{if(current)setResult({key,slots});})
      .catch(()=>{if(current)setResult({key,slots:[],failure:true});});
    return ()=>{current=false;};
  },[date,duration,id,key,today]);
  return <ActionForm action={rescheduleAction.bind(null,id)} className="space-y-3">
    <div><p className="font-semibold">Remarcar horário</p><p className="mt-1 text-sm text-slate-600">Os serviços e o preço permanecem iguais. A vaga atual só muda quando você confirma a nova.</p></div>
    <div>
      <label htmlFor="rs-date" className="label">Nova data</label>
      <input id="rs-date" type="date" name="date" className="input" min={today} value={date} required
        onChange={e=>{setDate(e.target.value);setTime("");setResult(undefined);}}/>
    </div>
    <div aria-live="polite">
      <p className="label" id="rs-time">Novo horário</p>
      {!date||date<today ? <p className="text-sm text-slate-600">Escolha hoje ou uma data futura.</p>
        : !data ? <p className="text-sm text-slate-500">Consultando horários disponíveis…</p>
        : data.failure ? <p className="text-sm text-amber-700">Falha ao consultar a agenda. <button type="button" className="underline" onClick={()=>setAttempt(n=>n+1)}>Tentar novamente</button></p>
        : available.length===0 ? <p className="text-sm text-amber-700">Sem outro horário livre para {duration} min. Tente outro dia.</p>
        : <div className="grid grid-cols-3 gap-2 sm:grid-cols-4" role="group" aria-labelledby="rs-time">{available.map(slot=>
          <button key={slot} type="button" aria-pressed={selected===slot} onClick={()=>setTime(slot)}
            className={cx("min-h-11 rounded-lg border text-sm font-semibold",selected===slot?"border-brand-600 bg-brand-600 text-white":"border-slate-200 bg-white hover:bg-brand-50")}>{slot}</button>
        )}</div>}
    </div>
    <input type="hidden" name="time" value={selected}/>
    <SubmitButton variant="secondary" disabled={!selected}>Confirmar remarcação</SubmitButton>
  </ActionForm>;
}
