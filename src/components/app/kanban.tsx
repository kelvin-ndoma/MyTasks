"use client";

import Link from "next/link";
import { useMemo, useState, useTransition } from "react";
import {
  DndContext,
  DragOverlay,
  KeyboardSensor,
  PointerSensor,
  TouchSensor,
  closestCorners,
  useDroppable,
  useSensor,
  useSensors,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import { SortableContext, sortableKeyboardCoordinates, useSortable, verticalListSortingStrategy } from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { toast } from "sonner";
import { CalendarDays, CheckSquare, GripVertical, MoveRight, Paperclip } from "lucide-react";
import { DropdownMenu, DropdownMenuContent, DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuTrigger } from "@/components/ui/dropdown-menu";
import { cn } from "@/lib/utils";
import { formatDate } from "@/lib/dates";
import type { ActionState } from "./action-form";

export type KanbanColumn = { id: string; name: string; category: string };
export type KanbanTask = {
  id: string;
  title: string;
  columnId: string;
  dueDate?: string | null;
  priority?: string | null;
  labels?: string[];
  clientName?: string | null;
  checklistDone?: number;
  checklistTotal?: number;
  attachments?: number;
};

type Props = {
  columns: KanbanColumn[];
  tasks: KanbanTask[];
  today: string;
  /** Persist a move. `index` is the position within the target column. */
  onMove: (taskId: string, columnId: string, index: number) => Promise<ActionState>;
  /** When true (My Work), order inside a lane is not persisted. */
  laneMode?: boolean;
};

const PRIORITY_DOT: Record<string, string> = { urgent: "bg-destructive", high: "bg-warning", medium: "bg-primary/50", low: "bg-muted-foreground/40" };

function Card({ task, today, columns, onMenuMove, dragging, handleProps }: { task: KanbanTask; today: string; columns: KanbanColumn[]; onMenuMove: (columnId: string) => void; dragging?: boolean; handleProps?: Record<string, unknown> }) {
  const overdue = task.dueDate && task.dueDate < today && columns.find((c) => c.id === task.columnId)?.category !== "done";
  return (
    <div className={cn("group rounded-lg border bg-card p-2.5 text-sm shadow-xs", dragging && "rotate-1 shadow-lg ring-2 ring-primary/30")}>
      <div className="flex items-start gap-1.5">
        <button
          type="button"
          aria-label={`Drag ${task.title}`}
          className="mt-0.5 hidden cursor-grab touch-none rounded text-muted-foreground/60 hover:text-foreground sm:block"
          {...handleProps}
        >
          <GripVertical className="size-4" />
        </button>
        <Link href={`/tasks/${task.id}`} className="min-w-0 flex-1 font-medium leading-snug hover:text-primary">
          <span className={cn("mr-1.5 inline-block size-2 rounded-full align-middle", PRIORITY_DOT[task.priority ?? "medium"])} aria-label={`${task.priority} priority`} />
          {task.title}
        </Link>
        <DropdownMenu>
          <DropdownMenuTrigger aria-label={`Move ${task.title}`} className="rounded p-1 text-muted-foreground hover:bg-muted hover:text-foreground">
            <MoveRight className="size-4" />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end" className="w-48">
            <DropdownMenuGroup>
              <DropdownMenuLabel>Move to…</DropdownMenuLabel>
              {columns.map((c) => (
                <DropdownMenuItem key={c.id} disabled={c.id === task.columnId} onClick={() => onMenuMove(c.id)}>
                  {c.name}
                </DropdownMenuItem>
              ))}
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="mt-1.5 flex flex-wrap items-center gap-x-2.5 gap-y-1 pl-0 text-xs text-muted-foreground sm:pl-5">
        {task.clientName ? <span className="truncate">{task.clientName}</span> : null}
        {task.dueDate ? (
          <span className={cn("inline-flex items-center gap-1", overdue && "font-medium text-destructive")}>
            <CalendarDays className="size-3" /> {formatDate(task.dueDate)}
          </span>
        ) : null}
        {task.checklistTotal ? (
          <span className="inline-flex items-center gap-1"><CheckSquare className="size-3" /> {task.checklistDone}/{task.checklistTotal}</span>
        ) : null}
        {task.attachments ? <span className="inline-flex items-center gap-1"><Paperclip className="size-3" /> {task.attachments}</span> : null}
        {(task.labels ?? []).slice(0, 3).map((l) => (
          <span key={l} className="rounded bg-muted px-1.5 py-0.5 text-[10px] text-foreground/70">{l}</span>
        ))}
      </div>
    </div>
  );
}

function SortableCard(props: { task: KanbanTask; today: string; columns: KanbanColumn[]; onMenuMove: (columnId: string) => void }) {
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({ id: props.task.id, data: { type: "task" } });
  return (
    <li ref={setNodeRef} style={{ transform: CSS.Transform.toString(transform), transition }} className={cn(isDragging && "opacity-40")}>
      <Card {...props} handleProps={{ ...attributes, ...listeners }} />
    </li>
  );
}

function Column({ column, tasks, children }: { column: KanbanColumn; tasks: KanbanTask[]; children: React.ReactNode }) {
  const { setNodeRef, isOver } = useDroppable({ id: `col:${column.id}`, data: { type: "column", columnId: column.id } });
  return (
    <section
      aria-label={column.name}
      className={cn(
        "flex w-[82vw] max-w-sm shrink-0 snap-start flex-col rounded-xl border bg-muted/40 sm:w-72 xl:w-auto xl:max-w-none xl:min-w-64 xl:flex-1 xl:shrink",
        column.category === "waiting" && "bg-accent/30",
        column.category === "done" && "bg-success/5",
        isOver && "ring-2 ring-primary/30",
      )}
    >
      <header className="flex items-center justify-between px-3 pt-2.5 pb-1.5">
        <h3 className="text-sm font-semibold">{column.name}</h3>
        <span className="rounded-full bg-background px-2 text-xs text-muted-foreground tabular">{tasks.length}</span>
      </header>
      <SortableContext items={tasks.map((t) => t.id)} strategy={verticalListSortingStrategy}>
        <ul ref={setNodeRef} className="flex min-h-24 flex-1 flex-col gap-2 p-2">
          {children}
          {!tasks.length ? <li className="rounded-md border border-dashed p-3 text-center text-xs text-muted-foreground">Drop tasks here</li> : null}
        </ul>
      </SortableContext>
    </section>
  );
}

export function Kanban({ columns, tasks: initial, today, onMove, laneMode }: Props) {
  const [tasks, setTasks] = useState(initial);
  const [activeId, setActiveId] = useState<string | null>(null);
  const [, start] = useTransition();
  // Adopt fresh server data after revalidation (render-time sync, no effect).
  const [synced, setSynced] = useState(initial);
  if (synced !== initial) {
    setSynced(initial);
    setTasks(initial);
  }

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(TouchSensor, { activationConstraint: { delay: 220, tolerance: 6 } }),
    useSensor(KeyboardSensor, { coordinateGetter: sortableKeyboardCoordinates }),
  );

  const byColumn = useMemo(() => {
    const m = new Map<string, KanbanTask[]>(columns.map((c) => [c.id, []]));
    for (const t of tasks) m.get(t.columnId)?.push(t);
    return m;
  }, [tasks, columns]);

  const columnOf = (id: string) => (id.startsWith("col:") ? id.slice(4) : tasks.find((t) => t.id === id)?.columnId);

  const persist = (taskId: string, columnId: string, index: number, before: KanbanTask[]) => {
    start(async () => {
      const r = await onMove(taskId, columnId, index);
      if (r && !r.ok) {
        setTasks(before);
        toast.error(r.error ?? "Could not move the task");
      }
    });
  };

  const moveTo = (taskId: string, columnId: string) => {
    const before = tasks;
    const rest = tasks.filter((t) => t.id !== taskId);
    const moved = { ...tasks.find((t) => t.id === taskId)!, columnId };
    const index = rest.filter((t) => t.columnId === columnId).length;
    setTasks([...rest, moved]);
    persist(taskId, columnId, index, before);
    toast.success(`Moved to ${columns.find((c) => c.id === columnId)?.name}`);
  };

  const [snapshot, setSnapshot] = useState<KanbanTask[] | null>(null);
  const [startColumn, setStartColumn] = useState<string | null>(null);

  function onDragStart(e: DragStartEvent) {
    setActiveId(String(e.active.id));
    setSnapshot(tasks);
    setStartColumn(columnOf(String(e.active.id)) ?? null);
  }

  function onDragOver(e: DragOverEvent) {
    const { active, over } = e;
    if (!over) return;
    const from = columnOf(String(active.id));
    const to = columnOf(String(over.id));
    if (!from || !to || from === to) return;
    setTasks((prev) => prev.map((t) => (t.id === active.id ? { ...t, columnId: to } : t)));
  }

  function onDragEnd(e: DragEndEvent) {
    const { active, over } = e;
    setActiveId(null);
    if (!over || !snapshot) {
      if (snapshot) setTasks(snapshot);
      return;
    }
    const to = columnOf(String(over.id))!;
    const inCol = tasks.filter((t) => t.columnId === to);
    const oldIndex = inCol.findIndex((t) => t.id === active.id);
    let newIndex = over.id === `col:${to}` ? inCol.length - 1 : inCol.findIndex((t) => t.id === over.id);
    if (newIndex < 0) newIndex = inCol.length - 1;
    const reordered = [...inCol];
    const [item] = reordered.splice(oldIndex, 1);
    reordered.splice(newIndex, 0, item);
    const next = [...tasks.filter((t) => t.columnId !== to), ...reordered];
    setTasks(next);
    const changedColumn = startColumn !== to;
    if (!changedColumn && (laneMode || oldIndex === newIndex)) return;
    persist(String(active.id), to, newIndex, snapshot);
  }

  const active = activeId ? tasks.find((t) => t.id === activeId) : null;

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCorners}
      onDragStart={onDragStart}
      onDragOver={onDragOver}
      onDragEnd={onDragEnd}
      onDragCancel={() => {
        setActiveId(null);
        if (snapshot) setTasks(snapshot);
      }}
      accessibility={{
        screenReaderInstructions: { draggable: "Press space to pick up a task, use arrow keys to move it, space to drop, escape to cancel. You can also use the Move menu on each card." },
      }}
    >
      <div className="-mx-3 flex snap-x gap-3 overflow-x-auto px-3 pb-3 sm:mx-0 sm:px-0">
        {columns.map((c) => {
          const colTasks = byColumn.get(c.id) ?? [];
          return (
            <Column key={c.id} column={c} tasks={colTasks}>
              {colTasks.map((t) => (
                <SortableCard key={t.id} task={t} today={today} columns={columns} onMenuMove={(colId) => moveTo(t.id, colId)} />
              ))}
            </Column>
          );
        })}
      </div>
      <DragOverlay>{active ? <Card task={active} today={today} columns={columns} onMenuMove={() => {}} dragging /> : null}</DragOverlay>
    </DndContext>
  );
}
