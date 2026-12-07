import Link from "next/link";
import { requireOwner } from "@/lib/session";
import { listClients, listProjects } from "@/services/clients";
import { Task } from "@/models/work";
import { EmptyState, PageHeader, StatusBadge } from "@/components/app/bits";
import { buttonVariants } from "@/components/ui/button";

export const metadata = { title: "Clients" };

export default async function ClientsPage({ searchParams }: { searchParams: Promise<{ archived?: string }> }) {
  const owner = await requireOwner();
  const { archived } = await searchParams;
  const [clients, projects] = await Promise.all([listClients(owner.id, { includeArchived: archived === "1" }), listProjects(owner.id)]);
  const open = await Task.aggregate<{ _id: unknown; n: number; waiting: number }>([
    { $match: { ownerId: owner.id, archivedAt: null, category: { $ne: "done" } } },
    { $group: { _id: "$clientId", n: { $sum: 1 }, waiting: { $sum: { $cond: [{ $eq: ["$category", "waiting"] }, 1, 0] } } } },
  ]);
  const counts = new Map(open.map((o) => [String(o._id), o]));
  return (
    <div>
      <PageHeader
        title="Clients & boards"
        actions={
          <>
            <Link href={archived === "1" ? "/clients" : "/clients?archived=1"} className={buttonVariants({ size: "sm", variant: "ghost" })}>{archived === "1" ? "Hide archived" : "Show archived"}</Link>
            <Link href="/boards/internal" className={buttonVariants({ size: "sm", variant: "outline" })}>Internal board</Link>
            <Link href="/clients/new" className={buttonVariants({ size: "sm" })}>New client</Link>
          </>
        }
      />
      {clients.length === 0 ? (
        <EmptyState title="No clients yet" action={<Link href="/clients/new" className={buttonVariants({ size: "sm" })}>Add your first client</Link>}>Run <code>npm run seed:demo</code> to load fictional demo clients.</EmptyState>
      ) : (
        <ul className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {clients.map((c) => {
            const k = counts.get(String(c._id));
            const ps = projects.filter((p) => String(p.clientId) === String(c._id));
            return (
              <li key={String(c._id)} className="rounded-xl border bg-card p-4 shadow-xs">
                <div className="flex items-start justify-between gap-2">
                  <Link href={`/clients/${c._id}`} className="font-semibold hover:text-primary">{c.name}</Link>
                  {c.archivedAt ? <StatusBadge value="excluded" text="Archived" /> : <span className="text-xs text-muted-foreground">{c.currency} · {c.paymentTermsDays}d terms</span>}
                </div>
                <p className="mt-1 text-xs text-muted-foreground">{ps.length} active project(s) · {k?.n ?? 0} open task(s){k?.waiting ? ` · ${k.waiting} waiting` : ""}</p>
                <div className="mt-3 flex gap-2">
                  <Link href={`/boards/${c._id}`} className={buttonVariants({ size: "sm" })}>Board</Link>
                  <Link href={`/clients/${c._id}`} className={buttonVariants({ size: "sm", variant: "outline" })}>Details</Link>
                </div>
              </li>
            );
          })}
        </ul>
      )}
    </div>
  );
}
