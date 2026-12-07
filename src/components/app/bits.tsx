import Link from "next/link";
import { cn } from "@/lib/utils";
import { formatMoney } from "@/lib/money";
import { Badge } from "@/components/ui/badge";

export function PageHeader({ title, description, actions }: { title: string; description?: React.ReactNode; actions?: React.ReactNode }) {
  return (
    <div className="mb-5 flex flex-col gap-3 md:flex-row md:items-end md:justify-between">
      <div className="min-w-0">
        <h1 className="text-xl font-semibold tracking-tight sm:text-2xl">{title}</h1>
        {description ? <p className="mt-1 max-w-3xl text-sm text-muted-foreground">{description}</p> : null}
      </div>
      {actions ? (
        // Phones: equal-width 2-column grid of actions; larger screens: a compact row.
        <div className="grid grid-cols-2 gap-2 *:justify-center *:last:odd:col-span-2 max-sm:*:min-h-10 sm:flex sm:flex-wrap sm:items-center sm:*:last:odd:col-span-1 md:shrink-0 md:justify-end">
          {actions}
        </div>
      ) : null}
    </div>
  );
}

export function Money({ minor, currency = "KES", className }: { minor: number | null | undefined; currency?: string; className?: string }) {
  if (minor === null || minor === undefined) return <span className={cn("text-muted-foreground", className)}>—</span>;
  return <span className={cn("tabular whitespace-nowrap", minor < 0 && "text-destructive", className)}>{formatMoney(minor, currency)}</span>;
}

/** A dashboard figure that links to the records behind it. */
export function StatCard({ label, value, href, hint, tone = "default" }: { label: string; value: React.ReactNode; href?: string; hint?: React.ReactNode; tone?: "default" | "warn" | "good" | "muted" }) {
  const Tag = (href ? Link : "div") as React.ElementType;
  return (
    <Tag
      {...(href ? { href } : {})}
      className={cn(
        "group block rounded-xl border bg-card p-3.5 shadow-xs transition hover:border-primary/40 hover:shadow-sm focus-visible:outline-2 focus-visible:outline-ring",
        tone === "warn" && "border-warning/40 bg-warning/5",
        tone === "good" && "border-success/30",
      )}
    >
      <div className="text-xs font-medium text-muted-foreground">{label}</div>
      <div className="mt-1 text-lg font-semibold tracking-tight sm:text-xl">{value}</div>
      {hint ? <div className="mt-1 text-xs text-muted-foreground group-hover:text-foreground">{hint}</div> : null}
    </Tag>
  );
}

export function EmptyState({ title, children, action }: { title: string; children?: React.ReactNode; action?: React.ReactNode }) {
  return (
    <div className="rounded-xl border border-dashed bg-card/50 px-4 py-10 text-center">
      <p className="font-medium">{title}</p>
      {children ? <div className="mx-auto mt-1 max-w-md text-sm text-muted-foreground">{children}</div> : null}
      {action ? <div className="mt-4 flex justify-center">{action}</div> : null}
    </div>
  );
}

const STATE_STYLES: Record<string, string> = {
  draft: "bg-muted text-muted-foreground",
  unpaid: "bg-secondary text-secondary-foreground",
  partially_paid: "bg-accent text-accent-foreground",
  paid: "bg-success/15 text-success",
  overpaid: "bg-warning/15 text-warning",
  void: "bg-destructive/10 text-destructive line-through",
  overdue: "bg-destructive/10 text-destructive",
  needs_review: "bg-accent text-accent-foreground",
  confirmed_allowable: "bg-success/15 text-success",
  excluded: "bg-muted text-muted-foreground",
  verified: "bg-success/15 text-success",
  received: "bg-secondary text-secondary-foreground",
  pending_certificate: "bg-warning/15 text-warning",
  certificate_received: "bg-secondary text-secondary-foreground",
  conflicting: "bg-destructive/10 text-destructive",
  unverified: "bg-warning/15 text-warning",
  complete: "bg-success/15 text-success",
  incomplete: "bg-warning/15 text-warning",
  disabled: "bg-muted text-muted-foreground",
  pending: "bg-warning/15 text-warning",
  applies: "bg-primary/10 text-primary",
  does_not_apply: "bg-muted text-muted-foreground",
  upcoming: "bg-secondary text-secondary-foreground",
  filed: "bg-success/15 text-success",
  needs_confirmation: "bg-warning/15 text-warning",
  not_applicable: "bg-muted text-muted-foreground",
  missing: "bg-warning/15 text-warning",
  attached: "bg-success/15 text-success",
  reference_only: "bg-secondary text-secondary-foreground",
  active: "bg-success/15 text-success",
  reversed: "bg-destructive/10 text-destructive line-through",
  outstanding: "bg-warning/15 text-warning",
  invoiced: "bg-secondary text-secondary-foreground",
  reimbursed: "bg-success/15 text-success",
  todo: "bg-muted text-foreground",
  in_progress: "bg-primary/10 text-primary",
  waiting: "bg-accent text-accent-foreground",
  done: "bg-success/15 text-success",
  low: "bg-muted text-muted-foreground",
  medium: "bg-secondary text-secondary-foreground",
  high: "bg-warning/15 text-warning",
  urgent: "bg-destructive/10 text-destructive",
};

export const LABELS: Record<string, string> = {
  partially_paid: "Partially paid",
  needs_review: "Needs review",
  confirmed_allowable: "Allowable (confirmed)",
  pending_certificate: "No certificate",
  certificate_received: "Certificate received",
  does_not_apply: "Does not apply",
  needs_confirmation: "Needs confirmation",
  not_applicable: "Not applicable",
  reference_only: "Reference only",
  in_progress: "In Progress",
  waiting: "Waiting on Client",
  todo: "To Do",
  one_off: "One-off",
  ke_resident_individual: "Kenya-resident individual",
  ke_resident_individual_turnover_tax: "Resident individual on Turnover Tax",
  ke_company: "Company",
  non_resident: "Non-resident",
  own_accounts: "Between my accounts",
  owner_draw: "Owner draw",
  owner_contribution: "Owner contribution",
  tax_set_aside: "Tax set-aside",
  tax_set_aside_release: "Release from tax set-aside",
  every_n_days: "Every N days",
};

export function label(v: string | null | undefined) {
  if (!v) return "—";
  return LABELS[v] ?? v.charAt(0).toUpperCase() + v.slice(1).replace(/_/g, " ");
}

export function StatusBadge({ value, className, text }: { value: string; className?: string; text?: string }) {
  return (
    <Badge variant="secondary" className={cn("rounded-md border-0 font-medium", STATE_STYLES[value], className)}>
      {text ?? label(value)}
    </Badge>
  );
}

export function Section({ title, children, actions, className }: { title: string; children: React.ReactNode; actions?: React.ReactNode; className?: string }) {
  return (
    <section className={cn("rounded-xl border bg-card p-4 shadow-xs", className)}>
      <div className="mb-3 flex items-center justify-between gap-2">
        <h2 className="text-sm font-semibold">{title}</h2>
        {actions}
      </div>
      {children}
    </section>
  );
}

export function Pagination({ page, pages, href }: { page: number; pages: number; href: (p: number) => string }) {
  if (pages <= 1) return null;
  return (
    <nav className="mt-3 flex items-center justify-between text-sm" aria-label="Pagination">
      {page > 1 ? <Link className="underline" href={href(page - 1)}>← Previous</Link> : <span />}
      <span className="text-muted-foreground">Page {page} of {pages}</span>
      {page < pages ? <Link className="underline" href={href(page + 1)}>Next →</Link> : <span />}
    </nav>
  );
}

/** Plain anchor for authenticated file downloads (API routes, not pages). */
export function DownloadLink({ href, className, children }: { href: string; className?: string; children: React.ReactNode }) {
  return (
    <a href={href} className={className}>
      {children}
    </a>
  );
}
