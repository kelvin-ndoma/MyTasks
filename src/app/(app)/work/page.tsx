import Link from "next/link";
import { FilterForm } from "@/components/app/filter-form";
import { countActive } from "@/lib/filters";
import { requireOwner } from "@/lib/session";
import { listMyWork, workFilterSchema, WORK_VIEWS } from "@/services/tasks";
import { formOptions } from "@/lib/options";
import { todayInNairobi, formatDate } from "@/lib/dates";
import { CATEGORY_LABEL, STATUS_CATEGORIES } from "@/models/work";
import { EmptyState, PageHeader, StatusBadge, label } from "@/components/app/bits";
import { Kanban } from "@/components/app/kanban";
import { StatusMenu } from "@/components/app/status-menu";
import { moveTaskToCategoryAction } from "@/app/actions";
import { buttonVariants } from "@/components/ui/button";
import { selectClass } from "@/components/app/fields";
import { cn } from "@/lib/utils";

export const metadata = { title: "My Work" };

const VIEW_LABEL: Record<string, string> = { all: "All open", today: "Today", upcoming: "Upcoming (7 days)", overdue: "Overdue", waiting: "Waiting on Client" };

export default async function MyWork({ searchParams }: { searchParams: Promise<Record<string, string | undefined>> }) {
  const owner = await requireOwner();
  const sp = await searchParams;
  const filter = workFilterSchema.parse({ ...sp, view: sp.view ?? "all" });
  const format = sp.format === "board" ? "board" : "list";
  const today = todayInNairobi();
  const [opts, tasks] = await Promise.all([
    formOptions(owner.id),
    listMyWork(owner.id, filter),
  ]);
  // The list hides finished work unless "Done" is chosen; the board shows a Done lane.
  const visible = format === "list" && !filter.status ? tasks.filter((t) => t.category !== "done") : tasks;
  const qs = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ ...sp, ...patch }).filter(([, v]) => v) as [string, string][]);
    return `/work?${p.toString()}`;
  };

  return (
    <div>
      <PageHeader
        title="My Work"
        description="Every task across clients and internal work."
        actions={
          <>
            <div className="inline-flex items-stretch rounded-lg border p-0.5 *:flex *:flex-1 *:items-center *:justify-center" role="group" aria-label="Format">
              <Link href={qs({ format: "list" })} className={cn("rounded-md px-3 py-1 text-sm", format === "list" && "bg-primary text-primary-foreground")}>List</Link>
              <Link href={qs({ format: "board" })} className={cn("rounded-md px-3 py-1 text-sm", format === "board" && "bg-primary text-primary-foreground")}>Board</Link>
            </div>
            <Link href="/tasks/new" className={buttonVariants({ size: "sm" })}>New task</Link>
          </>
        }
      />
      <nav className="-mx-3 mb-3 flex gap-1.5 overflow-x-auto px-3 pb-1" aria-label="Views">
        {WORK_VIEWS.map((v) => (
          <Link key={v} href={qs({ view: v })} className={cn("shrink-0 rounded-full border px-3 py-1 text-sm", filter.view === v ? "border-primary bg-primary text-primary-foreground" : "bg-card hover:bg-muted")}>
            {VIEW_LABEL[v]}
          </Link>
        ))}
      </nav>
      <FilterForm active={countActive(sp, ["client", "project", "status", "priority", "from", "to"])} className="grid-cols-2 gap-2 rounded-xl border bg-card p-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-7">
        <input type="hidden" name="view" value={filter.view} />
        <input type="hidden" name="format" value={format} />
        <select name="client" defaultValue={sp.client ?? ""} className={selectClass} aria-label="Client">
          <option value="">All clients</option>
          <option value="internal">Internal</option>
          {opts.clients.map((c) => <option key={c.id} value={c.id}>{c.name}</option>)}
        </select>
        <select name="project" defaultValue={sp.project ?? ""} className={selectClass} aria-label="Project">
          <option value="">All projects</option>
          {opts.projects.map((p) => <option key={p.id} value={p.id}>{p.name}</option>)}
        </select>
        <select name="status" defaultValue={sp.status ?? ""} className={selectClass} aria-label="Status">
          <option value="">Any status</option>
          {STATUS_CATEGORIES.map((s) => <option key={s} value={s}>{CATEGORY_LABEL[s]}</option>)}
        </select>
        <select name="priority" defaultValue={sp.priority ?? ""} className={selectClass} aria-label="Priority">
          <option value="">Any priority</option>
          {["urgent", "high", "medium", "low"].map((p) => <option key={p} value={p}>{label(p)}</option>)}
        </select>
        <input type="date" name="from" defaultValue={sp.from} className={selectClass} aria-label="Due from" />
        <input type="date" name="to" defaultValue={sp.to} className={selectClass} aria-label="Due to" />
        <div className="flex gap-2">
          <button className={buttonVariants({ size: "sm" })}>Filter</button>
          <Link href={`/work?view=${filter.view}&format=${format}`} className={buttonVariants({ size: "sm", variant: "ghost" })}>Reset</Link>
        </div>
      </FilterForm>

      {visible.length === 0 ? (
        <EmptyState title="No tasks match" action={<Link href="/tasks/new" className={buttonVariants({ size: "sm" })}>Add a task</Link>}>
          Try another view or clear the filters.
        </EmptyState>
      ) : format === "board" ? (
        <Kanban
          laneMode
          today={today}
          onMove={moveTaskToCategoryAction}
          columns={STATUS_CATEGORIES.map((c) => ({ id: c, name: CATEGORY_LABEL[c], category: c }))}
          tasks={visible.map((t) => ({
            id: String(t._id),
            title: t.title,
            columnId: t.category,
            dueDate: t.dueDate,
            priority: t.priority,
            labels: t.labels,
            clientName: t.clientId ? opts.clientName.get(String(t.clientId)) : "Internal",
            checklistDone: t.checklist.filter((c) => c.done).length,
            checklistTotal: t.checklist.length,
            attachments: t.attachmentIds.length,
          }))}
        />
      ) : (
        <ul className="divide-y rounded-xl border bg-card">
          {visible.map((t) => (
            <li key={String(t._id)} className="flex items-center justify-between gap-3 p-3">
              <div className="min-w-0 flex-1">
                <Link href={`/tasks/${t._id}`} className="font-medium hover:text-primary">{t.title}</Link>
                <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-muted-foreground">
                  <span>{t.clientId ? opts.clientName.get(String(t.clientId)) : "Internal"}</span>
                  {t.dueDate ? <span className={cn(t.dueDate < today && t.category !== "done" && "font-medium text-destructive")}>Due {formatDate(t.dueDate)}</span> : <span>No due date</span>}
                  <StatusBadge value={t.priority ?? "medium"} />
                  {t.recurrence?.ruleId ? <span>↻ recurring</span> : null}
                </div>
              </div>
              <StatusMenu taskId={String(t._id)} value={t.category} className="w-[7.5rem] shrink-0 sm:w-40" />
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}
