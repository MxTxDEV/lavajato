export const AGENDA_BLOCKS = { holiday: "Feriado", day_off: "Folga", commitment: "Compromisso", other: "Indisponível" } as const;
export type AgendaBlockKind = keyof typeof AGENDA_BLOCKS;
export const blockLabel = (kind: string) => Object.hasOwn(AGENDA_BLOCKS, kind) ? AGENDA_BLOCKS[kind as AgendaBlockKind] : AGENDA_BLOCKS.other;
