import Link from "next/link";
import { notFound } from "next/navigation";
import { requireOwner } from "@/lib/session";
import { getBoard } from "@/services/boards";
import { getClient } from "@/services/clients";
import { formOptions } from "@/lib/options";
import { todayInNairobi } from "@/lib/dates";
import { AppError } from "@/services/base";
import { PageHeader } from "@/components/app/bits";
import { Kanban } from "@/components/app/kanban";
import { BoardTools } from "./tools";
import { moveTaskAction } from "@/app/actions";
import { buttonVariants } from "@/components/ui/button";

export default async function BoardPage({ params }: { params: Promise<{ key: string }> }) {
  const owner = await requireOwner();
  const { key } = await params;
  const isInternal = key === "internal";
  const [board, client, opts] = await Promise.all([
    getBoard(owner.id, key).catch((e) => {
      if (e instanceof AppError) notFound();
      throw e;
    }),
    isInternal ? Promise.resolve(null) : getClient(owner.id, key).catch(() => notFound()),
    formOptions(owner.id),
  ]);
  const name = client?.name ?? "Internal work";
  return (
    <div>
      <PageHeader
        title={`${name} — board`}
        description="Drag cards, or use the arrow menu on each card to move it with a keyboard or on mobile."
        actions={
          <>
            {client ? <Link href={`/clients/${key}`} className={buttonVariants({ size: "sm", variant: "ghost" })}>Client details</Link> : null}
            <Link href={`/work?client=${key}`} className={buttonVariants({ size: "sm", variant: "outline" })}>In My Work</Link>
          </>
        }
      />
      <BoardTools
        board={key}
        clients={opts.clients}
        projects={opts.projects}
        columns={board.columns.map((c) => ({ id: String(c._id), name: c.name, category: c.category, isDefault: !!c.isDefault }))}
      />
      <Kanban
        today={todayInNairobi()}
        onMove={moveTaskAction}
        columns={board.columns.map((c) => ({ id: String(c._id), name: c.name, category: c.category }))}
        tasks={board.tasks.map((t) => ({
          id: String(t._id),
          title: t.title,
          columnId: String(t.columnId),
          dueDate: t.dueDate,
          priority: t.priority,
          labels: t.labels,
          checklistDone: t.checklist.filter((c) => c.done).length,
          checklistTotal: t.checklist.length,
          attachments: t.attachmentIds.length,
        }))}
      />
    </div>
  );
}
