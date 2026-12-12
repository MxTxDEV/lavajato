import { Field } from "./ui";

export function VehicleFields({ d, prefix = "" }: { d?: { model?: string; size?: string; plate?: string | null }; prefix?: string }) {
  return (
    <div className="grid grid-cols-2 gap-x-3">
      <div className="col-span-2">
        <Field label="Modelo do veículo" htmlFor={`${prefix}model`}>
          <input id={`${prefix}model`} name="model" className="input" required placeholder="Ex.: Onix prata" defaultValue={d?.model} />
        </Field>
      </div>
      <Field label="Porte" htmlFor={`${prefix}size`}>
        <select id={`${prefix}size`} name="size" className="input" defaultValue={d?.size ?? "medium"}>
          <option value="small">Pequeno</option>
          <option value="medium">Médio</option>
          <option value="large">Grande</option>
        </select>
      </Field>
      <Field label="Placa (opcional)" htmlFor={`${prefix}plate`}>
        <input id={`${prefix}plate`} name="plate" className="input uppercase" maxLength={8} defaultValue={d?.plate ?? ""} autoCapitalize="characters" />
      </Field>
    </div>
  );
}

export function NewCustomerFields({ phone }: { phone?: string }) {
  return (
    <>
      <Field label="Nome" htmlFor="name">
        <input id="name" name="name" className="input" required autoComplete="off" />
      </Field>
      <Field label="WhatsApp" htmlFor="phone" hint="Com DDD. Ex.: (11) 98888-7777">
        <input id="phone" name="phone" type="tel" inputMode="tel" className="input" required defaultValue={phone} />
      </Field>
      <VehicleFields />
      <label className="mb-4 flex items-start gap-3 rounded-xl bg-slate-50 p-3 text-sm">
        <input type="checkbox" name="consent" className="mt-0.5 h-5 w-5 accent-brand-600" />
        <span>
          O cliente autorizou receber mensagens automáticas (confirmação, lembrete e carro pronto) neste WhatsApp.
        </span>
      </label>
    </>
  );
}
