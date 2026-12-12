import { Field } from "./ui";

export const TIMEZONES = [
  "America/Sao_Paulo",
  "America/Manaus",
  "America/Cuiaba",
  "America/Belem",
  "America/Fortaleza",
  "America/Recife",
  "America/Bahia",
  "America/Porto_Velho",
  "America/Rio_Branco",
  "America/Noronha",
];

export function CompanyFields({
  d,
}: {
  d?: { name?: string; slug?: string; timezone?: string; contactName?: string | null; contactEmail?: string | null; contactPhone?: string | null };
}) {
  return (
    <div className="grid gap-x-4 md:grid-cols-2">
      <Field label="Nome do lava-jato" htmlFor="name">
        <input id="name" name="name" className="input" required defaultValue={d?.name} />
      </Field>
      <Field label="Slug (identificador)" htmlFor="slug" hint="Letras minúsculas, números e hífens. Ex.: brilho-total">
        <input id="slug" name="slug" className="input" required pattern="[a-z0-9][a-z0-9\-]{1,48}[a-z0-9]" defaultValue={d?.slug} />
      </Field>
      <Field label="Fuso horário" htmlFor="timezone">
        <select id="timezone" name="timezone" className="input" defaultValue={d?.timezone ?? "America/Sao_Paulo"}>
          {TIMEZONES.map((t) => (
            <option key={t}>{t}</option>
          ))}
        </select>
      </Field>
      <Field label="Contato (nome)" htmlFor="contactName">
        <input id="contactName" name="contactName" className="input" defaultValue={d?.contactName ?? ""} />
      </Field>
      <Field label="Contato (e-mail)" htmlFor="contactEmail">
        <input id="contactEmail" name="contactEmail" type="email" className="input" defaultValue={d?.contactEmail ?? ""} />
      </Field>
      <Field label="Contato (telefone)" htmlFor="contactPhone">
        <input id="contactPhone" name="contactPhone" type="tel" className="input" defaultValue={d?.contactPhone ?? ""} />
      </Field>
    </div>
  );
}
