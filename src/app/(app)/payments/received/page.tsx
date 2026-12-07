import Link from "next/link";
import { requireOwner } from "@/lib/session";
import { formOptions } from "@/lib/options";
import { todayInNairobi } from "@/lib/dates";
import { EmptyState, PageHeader } from "@/components/app/bits";
import { buttonVariants } from "@/components/ui/button";
import { PaymentReceivedForm } from "./form";

export const metadata = { title: "Money received" };

export default async function PaymentReceivedPage({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  const owner = await requireOwner();
  const [{ client }, opts] = await Promise.all([searchParams, formOptions(owner.id)]);
  return (
    <div className="max-w-3xl">
      <PageHeader
        title="Money received"
        description="For clients who pay on a schedule without an invoice from you. Enter what landed in your account; the app records the payment and a matching paid invoice together, so income, cash flow and tax stay in step."
      />
      {opts.clients.length === 0 ? (
        <EmptyState title="Add the client first" action={<Link href="/clients/new" className={buttonVariants({ size: "sm" })}>New client</Link>} />
      ) : (
        <div className="rounded-xl border bg-card p-4">
          <PaymentReceivedForm clients={opts.clients} today={todayInNairobi()} defaultClientId={client} />
        </div>
      )}
      <p className="mt-3 text-sm text-muted-foreground">
        Paying an invoice you already sent? <Link href="/payments/new" className="underline">Record it against that invoice</Link>.
      </p>
    </div>
  );
}
