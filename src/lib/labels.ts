export const STATUS_LABEL = {
  scheduled: "Agendado",
  arrived: "Chegou",
  washing: "Em lavagem",
  ready: "Pronto",
  delivered: "Entregue",
  cancelled: "Cancelado",
  no_show: "Não compareceu",
} as const;

export type AppointmentStatus = keyof typeof STATUS_LABEL;

export const SIZE_LABEL = { small: "Pequeno", medium: "Médio", large: "Grande" } as const;
export type VehicleSize = keyof typeof SIZE_LABEL;

export const METHOD_LABEL = { pix: "Pix", cash: "Dinheiro", card: "Cartão" } as const;
export type PaymentMethod = keyof typeof METHOD_LABEL;

export const ROLE_LABEL = { owner: "Dono", attendant: "Atendente" } as const;

export const EVENT_LABEL = {
  confirmation: "Confirmação do agendamento",
  reminder: "Lembrete antes do horário",
  rescheduled: "Remarcação",
  cancelled: "Cancelamento",
  ready: "Carro pronto",
} as const;
export type MessageEvent = keyof typeof EVENT_LABEL;

export const JOB_STATUS_LABEL = {
  scheduled: "Agendada",
  processing: "Enviando",
  sent: "Aceita pela Meta",
  failed: "Falhou",
  unknown: "Resultado incerto",
  cancelled: "Cancelada",
  skipped: "Não enviada",
} as const;

export const DELIVERY_STATUS_LABEL = {
  accepted: "Aceita pela Meta",
  delivered: "Entregue",
  read: "Lida",
  failed: "Falhou",
} as const;
