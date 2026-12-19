"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { cx } from "./ui";

const MAIN = [
  { href: "/app/hoje", label: "Hoje", icon: "☀️" },
  { href: "/app/agenda", label: "Agenda", icon: "📅" },
  { href: "/app/clientes", label: "Clientes", icon: "👥" },
  { href: "/app/caixa", label: "Caixa", icon: "💰" },
];

const MORE_OWNER = [
  { href: "/app/servicos", label: "Serviços e preços" },
  { href: "/app/equipe", label: "Equipe" },
  { href: "/app/whatsapp", label: "WhatsApp" },
  { href: "/app/configuracoes", label: "Configurações" },
];

function isActive(path: string, href: string) {
  return path === href || path.startsWith(href + "/");
}

/** Menu inferior no celular: Hoje · Agenda · Clientes · Caixa · Mais */
export function BottomNav({ canCash }: { canCash: boolean }) {
  const path = usePathname();
  const items = [...MAIN.filter(i=>canCash||i.href!=="/app/caixa"), { href: "/app/mais", label: "Mais", icon: "☰" }];
  return (
    <nav
      aria-label="Menu principal"
      className="fixed inset-x-0 bottom-0 z-30 border-t border-slate-200 bg-white pb-[env(safe-area-inset-bottom)] md:hidden"
    >
      <ul className={cx("grid",canCash?"grid-cols-5":"grid-cols-4")}>
        {items.map((i) => {
          const active = isActive(path, i.href) || (i.href === "/app/mais" && MORE_OWNER.some((m) => isActive(path, m.href)));
          return (
            <li key={i.href}>
              <Link
                href={i.href}
                aria-current={active ? "page" : undefined}
                className={cx(
                  "flex min-h-16 flex-col items-center justify-center gap-0.5 text-xs font-medium",
                  active ? "text-brand-700" : "text-slate-500",
                )}
              >
                <span aria-hidden className="text-xl leading-none">
                  {i.icon}
                </span>
                {i.label}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}

/** Menu lateral no desktop. */
export function SideNav({ isOwner, canCash }: { isOwner: boolean; canCash: boolean }) {
  const path = usePathname();
  const link = (href: string, label: string, icon?: string) => (
    <Link
      key={href}
      href={href}
      aria-current={isActive(path, href) ? "page" : undefined}
      className={cx(
        "flex min-h-11 items-center gap-3 rounded-xl px-3 text-sm font-medium",
        isActive(path, href) ? "bg-brand-50 text-brand-700" : "text-slate-700 hover:bg-slate-100",
      )}
    >
      {icon && <span aria-hidden>{icon}</span>}
      {label}
    </Link>
  );
  return (
    <nav aria-label="Menu principal" className="space-y-1">
      {MAIN.filter(i=>canCash||i.href!=="/app/caixa").map((i) => link(i.href, i.label, i.icon))}
      {isOwner && (
        <>
          <p className="px-3 pt-4 text-xs font-semibold uppercase text-slate-400">Gestão</p>
          {MORE_OWNER.map((i) => link(i.href, i.label))}
        </>
      )}
    </nav>
  );
}
