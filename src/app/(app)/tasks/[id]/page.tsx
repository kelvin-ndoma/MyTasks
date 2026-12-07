import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOwner } from "@/lib/session";
import { getTask } from "@/services/tasks";
import { listAttachments } from "@/services/attachments";
import { formOptions } from "@/lib/options";
import { formatDate, formatTimestamp } from "@/lib/dates";
import { CATEGORY_LABEL, type StatusCategory } from "@/models/work";
import { PageHeader, Section } from "@/components/app/bits";
import { TaskForm } from "@/components/app/task-form";
import { StatusMenu } from "@/components/app/status-menu";
import { ChecklistEditor } from "./checklist";
import { AttachmentList, Uploader } from "@/components/app/uploader";
import { ActionButton } from "@/components/app/action-button";
import { archiveTaskAction, deleteAttachmentAction, updateTaskAction } from "@/app/actions";
import { AppError } from "@/services/base";

export default async function TaskPage({ params }: { params: Promise<{ id: string }> }) {
  const owner = await requireOwner();
  const { id } = await params;
  const task = await getTask(owner.id, id).catch((e) => {
    if (e instanceof AppError) notFound();
    throw e;
  });
  const [opts, files] = await Promise.all([formOptions(owner.id), listAttachments(owner.id, task.attachmentIds)]);
  const boardHref = `/boards/${task.clientId ?? "internal"}`;
  return (
    <div className="grid gap-4 lg:grid-cols-[1fr_320px]">
      <div className="space-y-4">
        <PageHeader
          title={task.title}
          description={<><Link href={boardHref} className="underline">{task.clientId ? opts.clientName.get(String(task.clientId)) : "Internal"} board</Link>{task.dueDate ? ` · due ${formatDate(task.dueDate)}` : ""}{task.archivedAt ? " · archived" : ""}</>}
          actions={<StatusMenu taskId={id} value={task.category} />}
        />
        <Section title="Details">
          <TaskForm
            action={updateTaskAction}
            clients={opts.clients}
            projects={opts.projects}
            submitLabel="Save task"
            defaults={{ id, title: task.title, description: task.description ?? "", clientId: task.clientId ? String(task.clientId) : "internal", projectId: task.projectId ? String(task.projectId) : "", priority: task.priority ?? "medium", dueDate: task.dueDate, labels: task.labels }}
          />
        </Section>
        <Section title={`Checklist (${task.checklist.filter((c) => c.done).length}/${task.checklist.length})`}>
          <ChecklistEditor taskId={id} items={task.checklist.map((c) => ({ id: String(c._id), text: c.text, done: !!c.done }))} />
        </Section>
      </div>
      <div className="space-y-4">
        <Section title="Attachments" actions={<Uploader kind="task_file" linkedType="task" linkedId={id} label="Add" camera />}>
          <AttachmentList files={files.map((f) => ({ id: String(f._id), filename: f.filename, size: f.size, kind: f.kind }))} onDelete={deleteAttachmentAction} />
        </Section>
        <Section title="Status history">
          <ol className="space-y-1.5 text-xs">
            {[...task.statusHistory].reverse().map((h, i) => (
              <li key={i} className="flex justify-between gap-2">
                <span>{h.fromCategory ? `${CATEGORY_LABEL[h.fromCategory as StatusCategory] ?? h.fromCategory} → ` : "Created in "}{CATEGORY_LABEL[h.toCategory as StatusCategory] ?? h.toCategory}</span>
                <span className="text-muted-foreground">{formatTimestamp(h.at)}</span>
              </li>
            ))}
          </ol>
        </Section>
        <ActionButton run={archiveTaskAction.bind(null, id, !task.archivedAt)} confirm={task.archivedAt ? undefined : "Archive this task? It stays in history."} variant="ghost">
          {task.archivedAt ? "Restore task" : "Archive task"}
        </ActionButton>
      </div>
    </div>
  );
}
