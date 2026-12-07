"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { cn } from "@/lib/utils";

const TABS = [
  { href: "/tax", label: "Overview" },
  { href: "/tax/obligations", label: "Deadlines" },
  { href: "/tax/checklist", label: "Checklist" },
  { href: "/tax/withholding", label: "Withholding" },
  { href: "/tax/report", label: "Year-end report" },
  { href: "/tax/rules", label: "Rules & sources" },
];

/** Section tabs shared by every tax page; keeps the selected year. */
export function TaxNav() {
  const path = usePathname();
  const year = useSearchParams().get("year");
  const isActive = (href: string) => (href === "/tax" ? path === "/tax" || path.startsWith("/tax/profile") : path.startsWith(href));
  return (
    <nav aria-label="Tax sections" className="-mx-3 mb-5 overflow-x-auto border-b px-3 sm:mx-0 sm:px-0">
      <ul className="flex min-w-max gap-1">
        {TABS.map((t) => (
          <li key={t.href}>
            <Link
              href={year ? `${t.href}?year=${year}` : t.href}
              aria-current={isActive(t.href) ? "page" : undefined}
              className={cn(
                "-mb-px inline-block border-b-2 px-3 py-2 text-sm whitespace-nowrap transition-colors",
                isActive(t.href) ? "border-primary font-semibold text-foreground" : "border-transparent text-muted-foreground hover:text-foreground",
              )}
            >
              {t.label}
            </Link>
          </li>
        ))}
      </ul>
    </nav>
  );
}
