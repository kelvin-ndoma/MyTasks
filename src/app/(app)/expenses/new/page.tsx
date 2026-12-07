import { requireOwner } from "@/lib/session";
import { formOptions } from "@/lib/options";
import { todayInNairobi } from "@/lib/dates";
import { EXPENSE_CATEGORIES } from "@/models/finance";
import { PageHeader } from "@/components/app/bits";
import { ExpenseForm } from "@/components/app/expense-form";
import { createExpenseAction } from "@/app/actions";

export const metadata = { title: "Add expense" };

export default async function NewExpense() {
  const owner = await requireOwner();
  const opts = await formOptions(owner.id);
  return (
    <div className="max-w-4xl">
      <PageHeader title="Add expense" description="Recording an expense or uploading a receipt never approves it as deductible — that is a separate review." />
      <div className="rounded-xl border bg-card p-4">
        <ExpenseForm action={createExpenseAction} categories={EXPENSE_CATEGORIES} clients={opts.clients} today={todayInNairobi()} redirectToCreated />
      </div>
    </div>
  );
}
