import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOwner } from "@/lib/session";
import { getClient, listProjects } from "@/services/clients";
import { listInvoices } from "@/services/invoices";
import { todayInNairobi } from "@/lib/dates";
import { AppError } from "@/services/base";
import { Money, PageHeader, Section, StatusBadge } from "@/components/app/bits";
import { ClientForm } from "@/components/app/client-form";
import { ProjectForm } from "@/components/app/project-form";
import { ActionButton } from "@/components/app/action-button";
import { archiveClientAction, createProjectAction, updateClientAction } from "@/app/actions";
import { buttonVariants } from "@/components/ui/button";

export default async function ClientPage({ params }: { params: Promise<{ id: string }> }) {
  const owner = await requireOwner();
  const { id } = await params;
  const client = await getClient(owner.id, id).catch((e) => {
    if (e instanceof AppError) notFound();
    throw e;
  });
  const [projects, invoices] = await Promise.all([listProjects(owner.id, { clientId: id, includeArchived: true }), listInvoices(owner.id, { client: id, state: "all" })]);
  return (
    <div className="space-y-4">
      <PageHeader
        title={client.name}
        description={client.archivedAt ? "Archived — records are kept." : `${client.currency} · ${client.paymentTermsDays}-day terms`}
        actions={
          <>
            <Link href={`/boards/${id}`} className={buttonVariants({ size: "sm" })}>Open board</Link>
            <Link href={`/invoices/new?client=${id}`} className={buttonVariants({ size: "sm", variant: "outline" })}>New invoice</Link>
            <ActionButton run={archiveClientAction.bind(null, id, !client.archivedAt)} confirm={client.archivedAt ? undefined : "Archive this client? Tasks, invoices and payments are kept."} variant="ghost">
              {client.archivedAt ? "Restore" : "Archive"}
            </ActionButton>
          </>
        }
      />
      <div className="grid gap-4 lg:grid-cols-2">
        <Section title="Projects">
          <ul className="mb-4 divide-y">
            {projects.map((p) => (
              <li key={String(p._id)} className="flex items-center justify-between py-2 text-sm">
                <Link href={`/projects/${p._id}`} className="font-medium hover:text-primary">{p.name}</Link>
                <span className="flex gap-2"><StatusBadge value={p.archivedAt ? "excluded" : "upcoming"} text={p.archivedAt ? "Archived" : p.status ?? ""} /><span className="text-xs text-muted-foreground">{p.billingType?.replace("_", "-")}</span></span>
              </li>
            ))}
            {!projects.length ? <li className="py-2 text-sm text-muted-foreground">No projects yet.</li> : null}
          </ul>
          <details className="rounded-lg border p-3">
            <summary className="cursor-pointer text-sm font-medium">Add project</summary>
            <div className="mt-3"><ProjectForm action={createProjectAction} clients={[{ id, name: client.name }]} fixedClient={id} today={todayInNairobi()} /></div>
          </details>
        </Section>
        <Section title={`Invoices (${invoices.total})`} actions={<Link href={`/invoices?client=${id}`} className="text-xs underline">All</Link>}>
          <ul className="divide-y text-sm">
            {invoices.items.slice(0, 8).map((r) => (
              <li key={String(r.invoice._id)} className="flex items-center justify-between gap-2 py-2">
                <Link href={`/invoices/${r.invoice._id}`} className="hover:text-primary">{r.invoice.number ?? "Draft"} · {r.invoice.issueDate}</Link>
                <span className="flex items-center gap-2"><StatusBadge value={r.figures.overdue ? "overdue" : r.figures.state} /><Money minor={r.figures.balanceMinor} currency={r.invoice.currency} /></span>
              </li>
            ))}
            {!invoices.total ? <li className="py-2 text-muted-foreground">No invoices yet.</li> : null}
          </ul>
        </Section>
      </div>
      <Section title="Client details">
        <ClientForm
          action={updateClientAction}
          submitLabel="Save client"
          defaults={{
            id,
            name: client.name,
            currency: client.currency ?? "KES",
            paymentTermsDays: client.paymentTermsDays ?? 14,
            kraPin: client.kraPin ?? "",
            billingAddress: client.billingAddress ?? "",
            notes: client.notes ?? "",
            contacts: client.contacts.map((c) => ({ name: c.name, email: c.email ?? "", phone: c.phone ?? "", role: c.role ?? "" })),
          }}
        />
      </Section>
    </div>
  );
}
