import { requireOwner } from "@/lib/session";
import { formOptions } from "@/lib/options";
import { PageHeader } from "@/components/app/bits";
import { TaskForm } from "@/components/app/task-form";
import { createTaskAction } from "@/app/actions";

export const metadata = { title: "New task" };

export default async function NewTask({ searchParams }: { searchParams: Promise<{ client?: string }> }) {
  const owner = await requireOwner();
  const { client } = await searchParams;
  const opts = await formOptions(owner.id);
  return (
    <div className="max-w-3xl">
      <PageHeader title="New task" description="Quick capture — only the title is required." />
      <div className="rounded-xl border bg-card p-4">
        <TaskForm action={createTaskAction} clients={opts.clients} projects={opts.projects} defaults={{ clientId: client ?? "internal" }} />
      </div>
    </div>
  );
}
