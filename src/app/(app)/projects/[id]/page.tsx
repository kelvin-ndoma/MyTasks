import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOwner } from "@/lib/session";
import { getProject, getClient } from "@/services/clients";
import { listMyWork } from "@/services/tasks";
import { todayInNairobi, formatDate } from "@/lib/dates";
import { minorToDecimalString } from "@/lib/money";
import { AppError } from "@/services/base";
import { Money, PageHeader, Section, StatusBadge } from "@/components/app/bits";
import { ProjectForm } from "@/components/app/project-form";
import { ActionButton } from "@/components/app/action-button";
import { ActionForm, SubmitButton } from "@/components/app/action-form";
import { CheckboxField, MoneyField, TextField } from "@/components/app/fields";
import { StatusMenu } from "@/components/app/status-menu";
import { addMilestoneAction, archiveProjectAction, invoiceMilestoneAction, setMilestoneStatusAction, updateProjectAction } from "@/app/actions";
import { buttonVariants } from "@/components/ui/button";

export default async function ProjectPage({ params }: { params: Promise<{ id: string }> }) {
  const owner = await requireOwner();
  const { id } = await params;
  const project = await getProject(owner.id, id).catch((e) => {
    if (e instanceof AppError) notFound();
    throw e;
  });
  const [client, tasks] = await Promise.all([getClient(owner.id, String(project.clientId)), listMyWork(owner.id, { view: "all", project: id })]);
  const today = todayInNairobi();
  return (
    <div className="space-y-4">
      <PageHeader
        title={project.name}
        description={<><Link className="underline" href={`/clients/${client._id}`}>{client.name}</Link> · {project.billingType?.replace("_", "-")} · {project.status}</>}
        actions={
          <>
            <Link href={`/tasks/new?client=${client._id}`} className={buttonVariants({ size: "sm", variant: "outline" })}>Add task</Link>
            <ActionButton run={archiveProjectAction.bind(null, id, !project.archivedAt)} variant="ghost">{project.archivedAt ? "Restore" : "Archive"}</ActionButton>
          </>
        }
      />
      <Section title="Milestones">
        <ul className="mb-4 divide-y">
          {project.milestones.map((m) => (
            <li key={String(m._id)} className="flex flex-col gap-2 py-2 sm:flex-row sm:items-center sm:justify-between">
              <div className="text-sm">
                <span className="font-medium">{m.title}</span>{" "}
                <StatusBadge value={m.status === "completed" ? "done" : "todo"} text={m.status === "completed" ? "Completed" : "Pending"} />
                <div className="text-xs text-muted-foreground">
                  {m.dueDate ? `Due ${formatDate(m.dueDate)} · ` : ""}
                  {m.billable ? <Money minor={m.amountMinor ?? 0} currency={project.currency} /> : "Not billable"}
                </div>
              </div>
              <div className="flex flex-wrap gap-2">
                <ActionButton run={setMilestoneStatusAction.bind(null, id, String(m._id), m.status === "completed" ? "pending" : "completed")}>
                  {m.status === "completed" ? "Reopen" : "Mark complete"}
                </ActionButton>
                {m.invoiceId ? (
                  <Link href={`/invoices/${m.invoiceId}`} className={buttonVariants({ size: "sm", variant: "secondary" })}>View invoice</Link>
                ) : m.billable && m.amountMinor ? (
                  <ActionButton run={invoiceMilestoneAction.bind(null, id, String(m._id))} variant="default">Create draft invoice</ActionButton>
                ) : null}
              </div>
            </li>
          ))}
          {!project.milestones.length ? <li className="py-2 text-sm text-muted-foreground">No milestones.</li> : null}
        </ul>
        <ActionForm action={addMilestoneAction} resetOnSuccess className="grid gap-2 rounded-lg border p-3 sm:grid-cols-[2fr_1fr_1fr_auto] sm:items-end sm:space-y-0">
          <input type="hidden" name="projectId" value={id} />
          <TextField label="Milestone" name="title" required />
          <TextField label="Due" name="dueDate" type="date" />
          <MoneyField label={`Amount (${project.currency})`} name="amount" />
          <div className="flex items-center gap-3"><CheckboxField label="Billable" name="billable" defaultChecked /><SubmitButton size="sm">Add</SubmitButton></div>
        </ActionForm>
      </Section>
      <Section title={`Tasks (${tasks.length})`}>
        <ul className="divide-y">
          {tasks.map((t) => (
            <li key={String(t._id)} className="flex items-center justify-between gap-2 py-2 text-sm">
              <Link href={`/tasks/${t._id}`} className="hover:text-primary">{t.title}</Link>
              <StatusMenu taskId={String(t._id)} value={t.category} />
            </li>
          ))}
          {!tasks.length ? <li className="py-2 text-sm text-muted-foreground">No tasks linked to this project.</li> : null}
        </ul>
      </Section>
      <Section title="Project details">
        <ProjectForm
          action={updateProjectAction}
          clients={[{ id: String(client._id), name: client.name }]}
          fixedClient={String(client._id)}
          today={today}
          defaults={{ id, name: project.name, description: project.description ?? "", status: project.status ?? "active", startDate: project.startDate, endDate: project.endDate, billingType: project.billingType ?? "one_off", currency: project.currency ?? "KES", budget: project.budgetMinor ? minorToDecimalString(project.budgetMinor) : "" }}
        />
      </Section>
    </div>
  );
}
