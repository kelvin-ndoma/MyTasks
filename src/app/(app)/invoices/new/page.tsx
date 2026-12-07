import Link from "next/link";
import { requireOwner } from "@/lib/session";
import { formOptions } from "@/lib/options";
import { todayInNairobi } from "@/lib/dates";
import { EmptyState, PageHeader } from "@/components/app/bits";
import { InvoiceForm } from "@/components/app/invoice-form";
import { createInvoiceAction } from "@/app/actions";
import { buttonVariants } from "@/components/ui/button";

export const metadata = { title: "New invoice" };

export default async function NewInvoice({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  const owner = await requireOwner();
  const { client } = await searchParams;
  const opts = await formOptions(owner.id);
  const today = todayInNairobi();
  const c = opts.clients.find((x) => x.id === client) ?? opts.clients[0];
  return (
    <div className="max-w-5xl">
      <PageHeader title="New invoice" description="Creates a draft for review. Milestone invoices are created from the project page to keep the link." />
      {!c ? (
        <EmptyState title="Add a client first" action={<Link href="/clients/new" className={buttonVariants({ size: "sm" })}>New client</Link>} />
      ) : (
        <div className="rounded-xl border bg-card p-4">
          <InvoiceForm action={createInvoiceAction} clients={opts.clients} projects={opts.projects} today={today} defaults={{ kind: "one_off", clientId: c.id, issueDate: today, dueDate: "", currency: c.currency, lines: [] }} />
        </div>
      )}
    </div>
  );
}
