"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useState } from "react";
import {
  ArrowLeftRight, Banknote, BriefcaseBusiness, ChartLine, CheckSquare, FileText, Home, Landmark, LogOut, Menu, Plus, Receipt, Repeat, Settings, Users, X, Coins,
} from "lucide-react";
import { cn } from "@/lib/utils";

const NAV = [
  { group: "Work", items: [
    { href: "/", label: "Home", icon: Home },
    { href: "/work", label: "My Work", icon: CheckSquare },
    { href: "/clients", label: "Clients & boards", icon: Users },
    { href: "/recurring", label: "Recurring", icon: Repeat },
  ] },
  { group: "Money", items: [
    { href: "/invoices", label: "Invoices", icon: FileText },
    { href: "/payments", label: "Payments", icon: Banknote },
    { href: "/expenses", label: "Expenses", icon: Receipt },
    { href: "/salary", label: "Salary", icon: BriefcaseBusiness },
    { href: "/income", label: "Other income", icon: Coins },
    { href: "/transfers", label: "Transfers & draws", icon: ArrowLeftRight },
    { href: "/cashflow", label: "Cash flow", icon: ChartLine },
  ] },
  { group: "Tax", items: [
    { href: "/tax", label: "Tax", icon: Landmark },
  ] },
  { group: "", items: [{ href: "/settings", label: "Settings & export", icon: Settings }] },
];

function isActive(path: string, href: string) {
  if (href === "/") return path === "/";
  if (href === "/tax") return path === "/tax" || path.startsWith("/tax/");
  return path === href || path.startsWith(href + "/");
}

function NavLinks({ onNavigate }: { onNavigate?: () => void }) {
  const path = usePathname();
  return (
    <nav className="flex flex-col gap-4" aria-label="Main">
      {NAV.map((g, i) => (
        <div key={i}>
          {g.group ? <div className="mb-1 px-3 text-[11px] font-semibold uppercase tracking-wider text-sidebar-foreground/50">{g.group}</div> : null}
          <ul className="space-y-0.5">
            {g.items.map((it) => {
              const active = isActive(path, it.href);
              return (
                <li key={it.href}>
                  <Link
                    href={it.href}
                    onClick={onNavigate}
                    aria-current={active ? "page" : undefined}
                    className={cn(
                      "flex items-center gap-2.5 rounded-md px-3 py-1.5 text-sm text-sidebar-foreground/85 hover:bg-sidebar-accent hover:text-sidebar-accent-foreground",
                      active && "bg-sidebar-accent font-medium text-sidebar-accent-foreground shadow-[inset_3px_0_0_var(--sidebar-primary)]",
                    )}
                  >
                    <it.icon className="size-4 opacity-80" />
                    {it.label}
                  </Link>
                </li>
              );
            })}
          </ul>
        </div>
      ))}
    </nav>
  );
}

function Brand() {
  return (
    <Link href="/" className="flex items-center gap-2 px-3 text-sidebar-foreground">
      <span className="grid size-7 place-items-center rounded-md bg-sidebar-primary text-sm font-bold text-sidebar-primary-foreground">CD</span>
      <span className="font-semibold tracking-tight">Client Desk</span>
    </Link>
  );
}

export function Sidebar({ ownerName, signOut }: { ownerName: string; signOut: () => Promise<void> }) {
  return (
    <aside className="sticky top-0 hidden h-dvh w-60 shrink-0 flex-col justify-between overflow-y-auto bg-sidebar py-4 lg:flex">
      <div className="space-y-6">
        <Brand />
        <NavLinks />
      </div>
      <form action={signOut} className="px-3">
        <div className="mb-2 truncate text-xs text-sidebar-foreground/60">{ownerName}</div>
        <button className="flex items-center gap-2 text-xs text-sidebar-foreground/70 hover:text-sidebar-foreground"><LogOut className="size-3.5" /> Sign out</button>
      </form>
    </aside>
  );
}

const QUICK = [
  { href: "/tasks/new", label: "New task", icon: CheckSquare },
  { href: "/expenses/new", label: "Add expense / receipt", icon: Receipt },
  { href: "/payments/received", label: "Money received", icon: Banknote },
  { href: "/payments/new", label: "Payment for an invoice", icon: Banknote },
  { href: "/invoices/new", label: "New invoice", icon: FileText },
];

export function MobileBar({ signOut }: { signOut: () => Promise<void> }) {
  const [open, setOpen] = useState<null | "menu" | "add">(null);
  const path = usePathname();
  const tab = (href: string, label: string, Icon: typeof Home) => (
    <Link href={href} className={cn("flex flex-1 flex-col items-center gap-0.5 py-2 text-[11px]", isActive(path, href) ? "text-primary" : "text-muted-foreground")}>
      <Icon className="size-5" />
      {label}
    </Link>
  );
  return (
    <>
      <header className="sticky top-0 z-30 flex h-12 items-center justify-between border-b bg-sidebar px-3 lg:hidden">
        <Brand />
        <button aria-label="Open menu" onClick={() => setOpen("menu")} className="rounded p-2 text-sidebar-foreground"><Menu className="size-5" /></button>
      </header>
      <nav aria-label="Quick" className="safe-bottom fixed inset-x-0 bottom-0 z-30 flex border-t bg-card/95 backdrop-blur lg:hidden">
        {tab("/", "Home", Home)}
        {tab("/work", "Work", CheckSquare)}
        <button aria-label="Quick add" onClick={() => setOpen("add")} className="-mt-4 mx-2 grid size-12 place-items-center self-start rounded-full bg-primary text-primary-foreground shadow-lg">
          <Plus className="size-6" />
        </button>
        {tab("/invoices", "Invoices", FileText)}
        {tab("/expenses", "Expenses", Receipt)}
      </nav>
      {open ? (
        <div className="fixed inset-0 z-40 lg:hidden" role="dialog" aria-modal="true" aria-label={open === "menu" ? "Menu" : "Quick add"}>
          <button aria-label="Close" className="absolute inset-0 bg-black/40" onClick={() => setOpen(null)} />
          {open === "menu" ? (
            <div className="absolute inset-y-0 right-0 w-72 overflow-y-auto bg-sidebar p-4">
              <button aria-label="Close menu" className="mb-4 ml-auto block text-sidebar-foreground" onClick={() => setOpen(null)}><X className="size-5" /></button>
              <NavLinks onNavigate={() => setOpen(null)} />
              <form action={signOut} className="mt-6 px-3"><button className="flex items-center gap-2 text-sm text-sidebar-foreground/80"><LogOut className="size-4" /> Sign out</button></form>
            </div>
          ) : (
            <div className="safe-bottom absolute inset-x-0 bottom-0 rounded-t-2xl bg-card p-4">
              <div className="mx-auto mb-3 h-1 w-10 rounded-full bg-muted" />
              <ul className="grid gap-1">
                {QUICK.map((q) => (
                  <li key={q.href}>
                    <Link href={q.href} onClick={() => setOpen(null)} className="flex items-center gap-3 rounded-lg px-3 py-3 text-base hover:bg-muted">
                      <q.icon className="size-5 text-primary" /> {q.label}
                    </Link>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      ) : null}
    </>
  );
}
