import { requireOwner } from "@/lib/session";
import { PageHeader } from "@/components/app/bits";
import { ClientForm } from "@/components/app/client-form";
import { createClientAction } from "@/app/actions";

export const metadata = { title: "New client" };

export default async function NewClient() {
  await requireOwner();
  return (
    <div className="max-w-4xl">
      <PageHeader title="New client" description="A board with To Do, In Progress, Waiting on Client and Done is created automatically." />
      <div className="rounded-xl border bg-card p-4"><ClientForm action={createClientAction} /></div>
    </div>
  );
}
