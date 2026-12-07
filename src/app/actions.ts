"use server";

import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { act, formToObject, optionalFx, type ActionState } from "@/lib/actions";
import { auth } from "@/lib/auth";
import { connectDb } from "@/lib/db";
import { AppError } from "@/services/base";
import * as clients from "@/services/clients";
import * as boards from "@/services/boards";
import * as tasks from "@/services/tasks";
import * as invoices from "@/services/invoices";
import * as payments from "@/services/payments";
import * as ledger from "@/services/ledger";
import * as recurring from "@/services/recurring";
import * as tax from "@/services/tax";
import { deleteAttachment } from "@/services/attachments";
import type { StatusCategory } from "@/models/work";

type FD = FormData;
const s = (fd: FD, k: string) => String(fd.get(k) ?? "");

// ---------------------------------------------------------------- Auth

export async function signInAction(_: ActionState, fd: FD): Promise<ActionState> {
  await connectDb();
  const next = s(fd, "next");
  const rememberMe = fd.get("rememberMe") === "on";
  try {
    await auth().api.signInEmail({
      body: { email: s(fd, "email").trim().toLowerCase(), password: s(fd, "password"), rememberMe },
      headers: await headers(),
    });
  } catch {
    // Same message for every failure: no account enumeration.
    return { ok: false, error: "Email or password is incorrect, or too many attempts. Try again shortly." };
  }
  redirect(next.startsWith("/") && !next.startsWith("//") ? next : "/");
}

export async function signOutAction() {
  await connectDb();
  await auth().api.signOut({ headers: await headers() });
  redirect("/login?signed_out=1");
}

export async function changePasswordAction(_: ActionState, fd: FD): Promise<ActionState> {
  const current = String(fd.get("currentPassword") ?? "");
  const next = String(fd.get("newPassword") ?? "");
  const confirm = String(fd.get("confirmPassword") ?? "");
  return act(async () => {
    if (next.length < 12) throw new AppError("The new password must be at least 12 characters");
    if (next !== confirm) throw new AppError("The new passwords do not match");
    try {
      await auth().api.changePassword({ body: { currentPassword: current, newPassword: next, revokeOtherSessions: true }, headers: await headers() });
    } catch {
      throw new AppError("Current password is incorrect");
    }
    return { message: "Password changed. Other sessions were signed out." };
  }, []);
}

// ---------------------------------------------------------------- Clients & projects

function clientPayload(fd: FD) {
  const o = formToObject(fd);
  const contacts = ((o.contacts as Record<string, string>[]) ?? []).filter((c) => c.name?.trim());
  return { ...o, contacts };
}

export async function createClientAction(_: ActionState, fd: FD) {
  let id = "";
  const r = await act(async (o) => {
    const c = await clients.createClient(o.id, clientPayload(fd));
    id = String(c._id);
    return { id };
  });
  if (r?.ok) redirect(`/clients/${id}`);
  return r;
}

export async function updateClientAction(_: ActionState, fd: FD) {
  return act(async (o) => {
    await clients.updateClient(o.id, s(fd, "id"), clientPayload(fd));
    return { message: "Client saved" };
  });
}

export async function archiveClientAction(id: string, archived: boolean) {
  return act(async (o) => {
    await clients.setClientArchived(o.id, id, archived);
    return { message: archived ? "Client archived" : "Client restored" };
  });
}

export async function createProjectAction(_: ActionState, fd: FD) {
  let id = "";
  const r = await act(async (o) => {
    const p = await clients.createProject(o.id, formToObject(fd));
    id = String(p._id);
  });
  if (r?.ok) redirect(`/projects/${id}`);
  return r;
}

export async function updateProjectAction(_: ActionState, fd: FD) {
  return act(async (o) => {
    await clients.updateProject(o.id, s(fd, "id"), formToObject(fd));
    return { message: "Project saved" };
  });
}

export async function archiveProjectAction(id: string, archived: boolean) {
  return act(async (o) => {
    await clients.setProjectArchived(o.id, id, archived);
    return { message: archived ? "Project archived" : "Project restored" };
  });
}

export async function addMilestoneAction(_: ActionState, fd: FD) {
  return act(async (o) => {
    await clients.addMilestone(o.id, s(fd, "projectId"), formToObject(fd));
    return { message: "Milestone added" };
  });
}

export async function setMilestoneStatusAction(projectId: string, milestoneId: string, status: "pending" | "completed") {
  return act(async (o) => {
    await clients.setMilestoneStatus(o.id, projectId, milestoneId, status);
    return { message: status === "completed" ? "Milestone completed" : "Milestone reopened" };
  });
}

export async function invoiceMilestoneAction(projectId: string, milestoneId: string) {
  let id = "";
  const r = await act(async (o) => {
    const inv = await invoices.createInvoiceFromMilestone(o.id, projectId, milestoneId);
    id = String(inv._id);
  });
  if (r?.ok) redirect(`/invoices/${id}`);
  return r;
}

// ---------------------------------------------------------------- Boards & tasks

export async function moveTaskAction(taskId: string, columnId: string, index?: number) {
  return act(async (o) => {
    await boards.moveTask(o.id, taskId, columnId, index);
  });
}

export async function setTaskStatusAction(taskId: string, category: StatusCategory) {
  return act(async (o) => {
    await boards.setTaskCategory(o.id, taskId, category);
    return { message: "Status updated" };
  });
}

export async function addColumnAction(_: ActionState, fd: FD) {
  return act(async (o) => {
    await boards.addColumn(o.id, s(fd, "board"), formToObject(fd));
    return { message: "Column added" };
  });
}

export async function updateColumnAction(_: ActionState, fd: FD) {
  return act(async (o) => {
    await boards.updateColumn(o.id, s(fd, "columnId"), formToObject(fd));
    return { message: "Column saved" };
  });
}

export async function deleteColumnAction(columnId: string) {
  return act(async (o) => {
    await boards.deleteColumn(o.id, columnId);
    return { message: "Column deleted" };
  });
}

export async function reorderColumnsAction(board: string, ids: string[]) {
  return act(async (o) => {
    await boards.reorderColumns(o.id, board, ids);
  });
}

export async function createTaskAction(_: ActionState, fd: FD) {
  return act(async (o) => {
    const t = await tasks.createTask(o.id, formToObject(fd));
    return { message: "Task added", id: String(t._id) };
  });
}

export async function updateTaskAction(_: ActionState, fd: FD) {
  return act(async (o) => {
    await tasks.updateTask(o.id, s(fd, "id"), formToObject(fd));
    return { message: "Task saved" };
  });
}

export async function archiveTaskAction(id: string, archived: boolean) {
  return act(async (o) => {
    await tasks.setTaskArchived(o.id, id, archived);
    return { message: archived ? "Task archived" : "Task restored" };
  });
}

export async function addChecklistItemAction(_: ActionState, fd: FD) {
  return act(async (o) => {
    await tasks.addChecklistItem(o.id, s(fd, "taskId"), s(fd, "text"));
  });
}

export async function toggleChecklistItemAction(taskId: string, itemId: string, done: boolean) {
  return act(async (o) => {
    await tasks.toggleChecklistItem(o.id, taskId, itemId, done);
  });
}

export async function removeChecklistItemAction(taskId: string, itemId: string) {
  return act(async (o) => {
    await tasks.removeChecklistItem(o.id, taskId, itemId);
  });
}

export async function deleteAttachmentAction(id: string) {
  return act(async (o) => {
    await deleteAttachment(o.id, id);
    return { message: "File removed" };
  });
}

// ---------------------------------------------------------------- Recurring

export async function createRecurringTaskAction(_: ActionState, fd: FD) {
  return act(async (o) => {
    await recurring.createRecurringTaskRule(o.id, formToObject(fd));
    await recurring.generateRecurringTasks(o.id);
    return { message: "Recurring task created" };
  });
}

export async function createRecurringInvoiceAction(_: ActionState, fd: FD) {
  return act(async (o) => {
    await recurring.createRecurringInvoiceRule(o.id, formToObject(fd));
    return { message: "Recurring invoice rule created. Drafts appear when you run the job." };
  });
}

export async function toggleRecurringRuleAction(kind: "task" | "invoice", id: string, active: boolean) {
  return act(async (o) => {
    if (kind === "task") await recurring.setRecurringTaskRuleActive(o.id, id, active);
    else await recurring.setRecurringInvoiceRuleActive(o.id, id, active);
  });
}

export async function runRecurringNowAction() {
  return act(async (o) => {
    const r = (await recurring.runRecurringJobs(o.id))[o.id];
    return {
      message: r
        ? `Created ${r.tasks.created} task(s) and ${r.invoices.created} draft invoice(s); ${r.tasks.skipped + r.invoices.skipped} already existed.`
        : "No active recurring rules.",
    };
  });
}

// ---------------------------------------------------------------- Invoices & payments

function invoicePayload(fd: FD) {
  const o = formToObject(fd);
  o.lineItems = ((o.lineItems as Record<string, string>[]) ?? []).filter((l) => l.description?.trim() || l.unitPrice?.trim());
  return o;
}

export async function createInvoiceAction(_: ActionState, fd: FD) {
  let id = "";
  const r = await act(async (o) => {
    const inv = await invoices.createDraftInvoice(o.id, invoicePayload(fd));
    id = String(inv._id);
  });
  if (r?.ok) redirect(`/invoices/${id}`);
  return r;
}

export async function updateInvoiceAction(_: ActionState, fd: FD) {
  return act(async (o) => {
    await invoices.updateDraftInvoice(o.id, s(fd, "id"), invoicePayload(fd));
    return { message: "Draft saved" };
  });
}

export async function issueInvoiceAction(_: ActionState, fd: FD) {
  return act(async (o) => {
    const obj = optionalFx(formToObject(fd));
    const inv = await invoices.issueInvoice(o.id, s(fd, "id"), { fx: obj.fx });
    return { message: `Issued as ${inv.number}` };
  });
}

export async function deleteDraftAction(id: string) {
  const r = await act(async (o) => {
    await invoices.deleteDraftInvoice(o.id, id);
  });
  if (r?.ok) redirect("/invoices");
  return r;
}

export async function voidInvoiceAction(_: ActionState, fd: FD) {
  return act(async (o) => {
    await invoices.voidInvoice(o.id, s(fd, "id"), s(fd, "reason"));
    return { message: "Invoice voided" };
  });
}

export async function updateEtimsAction(_: ActionState, fd: FD) {
  return act(async (o) => {
    await invoices.updateEtims(o.id, s(fd, "id"), formToObject(fd));
    return { message: "eTIMS details saved" };
  });
}

export async function recordPaymentAction(_: ActionState, fd: FD) {
  return act(async (o) => {
    await payments.recordPayment(o.id, optionalFx(formToObject(fd)));
    return { message: "Payment recorded" };
  });
}

export async function recordPaymentReceivedAction(_: ActionState, fd: FD) {
  return act(async (o) => {
    const r = await payments.recordPaymentReceived(o.id, optionalFx(formToObject(fd)));
    return { message: `Payment recorded (${r.invoice?.number ?? "invoice"} marked paid)`, id: String(r.invoice?._id ?? "") };
  });
}

export async function correctPaymentAction(_: ActionState, fd: FD) {
  return act(async (o) => {
    await payments.correctPayment(o.id, s(fd, "paymentId"), optionalFx(formToObject(fd)), s(fd, "reason"));
    return { message: "Payment corrected — the original is kept as reversed" };
  });
}

export async function reversePaymentAction(_: ActionState, fd: FD) {
  return act(async (o) => {
    await payments.reversePayment(o.id, s(fd, "paymentId"), s(fd, "reason"));
    return { message: "Payment reversed" };
  });
}

export async function createCertificateAction(_: ActionState, fd: FD) {
  return act(async (o) => {
    const c = await payments.createCertificate(o.id, formToObject(fd));
    const paymentId = s(fd, "paymentId");
    if (paymentId) await payments.linkCertificate(o.id, paymentId, String(c._id));
    return { message: "Certificate saved", id: String(c._id) };
  });
}

export async function linkCertificateAction(_: ActionState, fd: FD) {
  return act(async (o) => {
    await payments.linkCertificate(o.id, s(fd, "paymentId"), s(fd, "certificateId") || null);
    return { message: "Certificate link updated" };
  });
}

export async function setCertificateStatusAction(id: string, status: "received" | "verified") {
  return act(async (o) => {
    await payments.setCertificateStatus(o.id, id, status);
    return { message: status === "verified" ? "Marked verified on iTax" : "Marked as received" };
  });
}

export async function correctFxAction(_: ActionState, fd: FD) {
  return act(async (o) => {
    const obj = formToObject(fd);
    await ledger.correctFx(o.id, s(fd, "entity") as "payment", s(fd, "id"), obj.fx, s(fd, "reason"));
    return { message: "Conversion corrected (audited)" };
  });
}

// ---------------------------------------------------------------- Expenses, salary, transfers, income

export async function createExpenseAction(_: ActionState, fd: FD) {
  return act(async (o) => {
    const e = await ledger.createExpense(o.id, optionalFx(formToObject(fd)));
    return { message: "Expense saved", id: String(e._id) };
  });
}

export async function updateExpenseAction(_: ActionState, fd: FD) {
  return act(async (o) => {
    await ledger.updateExpense(o.id, s(fd, "id"), optionalFx(formToObject(fd)));
    return { message: "Expense saved" };
  });
}

export async function reviewExpenseAction(_: ActionState, fd: FD) {
  return act(async (o) => {
    await ledger.reviewExpenseTax(o.id, s(fd, "id"), s(fd, "taxTreatment") as "needs_review", s(fd, "note"));
    return { message: "Tax treatment saved" };
  });
}

export async function voidExpenseAction(_: ActionState, fd: FD) {
  return act(async (o) => {
    await ledger.voidExpense(o.id, s(fd, "id"), s(fd, "reason"));
    return { message: "Expense voided" };
  });
}

export async function invoiceReimbursablesAction(_: ActionState, fd: FD) {
  let id = "";
  const r = await act(async (o) => {
    const ids = fd.getAll("expenseIds").map(String);
    const inv = await ledger.invoiceReimbursables(o.id, s(fd, "clientId"), ids, s(fd, "dueDate"), s(fd, "issueDate"));
    id = String(inv._id);
  });
  if (r?.ok) redirect(`/invoices/${id}`);
  return r;
}

export async function createSalaryAction(_: ActionState, fd: FD) {
  return act(async (o) => {
    const obj = optionalFx(formToObject(fd));
    obj.otherDeductions = ((obj.otherDeductions as Record<string, string>[]) ?? []).filter((d) => d.label?.trim() || d.amount?.trim());
    await ledger.createSalary(o.id, obj);
    return { message: "Salary recorded" };
  });
}

export async function reverseSalaryAction(_: ActionState, fd: FD) {
  return act(async (o) => {
    await ledger.reverseSalary(o.id, s(fd, "id"), s(fd, "reason"));
    return { message: "Salary record reversed" };
  });
}

export async function createTransferAction(_: ActionState, fd: FD) {
  return act(async (o) => {
    await ledger.createTransfer(o.id, optionalFx(formToObject(fd)));
    return { message: "Transfer recorded" };
  });
}

export async function voidTransferAction(id: string) {
  return act(async (o) => {
    await ledger.voidTransfer(o.id, id);
    return { message: "Transfer voided" };
  });
}

export async function createOtherIncomeAction(_: ActionState, fd: FD) {
  return act(async (o) => {
    await ledger.createOtherIncome(o.id, optionalFx(formToObject(fd)));
    return { message: "Income recorded" };
  });
}

export async function reviewOtherIncomeAction(id: string, t: "needs_review" | "included" | "excluded") {
  return act(async (o) => {
    await ledger.reviewOtherIncome(o.id, id, t);
  });
}

export async function voidOtherIncomeAction(id: string) {
  return act(async (o) => {
    await ledger.voidOtherIncome(o.id, id);
  });
}

// ---------------------------------------------------------------- Tax

export async function saveTaxProfileAction(_: ActionState, fd: FD) {
  return act(async (o) => {
    await tax.saveTaxProfile(o.id, Number(s(fd, "year")), formToObject(fd));
    return { message: "Profile saved as draft — confirm it to enable estimates" };
  });
}

export async function confirmTaxProfileAction(year: number) {
  return act(async (o) => {
    await tax.confirmTaxProfile(o.id, year);
    return { message: "Profile confirmed" };
  });
}

export async function saveEstimateAction(year: number) {
  return act(async (o) => {
    await tax.saveTaxEstimate(o.id, year);
    return { message: "Estimate snapshot saved" };
  });
}

export async function updateObligationAction(_: ActionState, fd: FD) {
  return act(async (o) => {
    await tax.updateObligation(o.id, s(fd, "id"), formToObject(fd));
    return { message: "Obligation updated" };
  });
}

export async function toggleObligationAction(id: string, enabled: boolean) {
  return act(async (o) => {
    await tax.updateObligation(o.id, id, { enabled });
  });
}

export async function setInstallmentsEnabledAction(year: number, enabled: boolean) {
  return act(async (o) => {
    await tax.setInstallmentsEnabled(o.id, year, enabled);
    return { message: enabled ? "Installment reminders turned on" : "Installment reminders turned off" };
  });
}

export async function recordTaxPaymentAction(_: ActionState, fd: FD) {
  return act(async (o) => {
    await tax.recordTaxPayment(o.id, formToObject(fd));
    return { message: "Tax payment recorded" };
  });
}

export async function voidTaxPaymentAction(id: string) {
  return act(async (o) => {
    await tax.voidTaxPayment(o.id, id);
  });
}

export async function setApplicabilityAction(_: ActionState, fd: FD) {
  return act(async (o) => {
    await tax.setApplicability(o.id, Number(s(fd, "year")), s(fd, "key"), s(fd, "status"), s(fd, "notes"));
    return { message: "Checklist updated" };
  });
}

/** My Work board: lanes are status categories; order inside a lane is by due date. */
export async function moveTaskToCategoryAction(taskId: string, category: string, _index?: number) {
  void _index;
  return act(async (o) => {
    await boards.setTaskCategory(o.id, taskId, category as StatusCategory);
  });
}
