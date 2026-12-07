"use client";

import { useState } from "react";
import { Plus, X } from "lucide-react";
import { ActionForm, SubmitButton, type ActionState } from "./action-form";
import { SelectField, TextAreaField, TextField } from "./fields";
import { Button } from "@/components/ui/button";

type Contact = { name?: string; email?: string; phone?: string; role?: string };

export function ClientForm({ action, defaults, submitLabel = "Create client" }: { action: (s: ActionState, fd: FormData) => Promise<ActionState>; defaults?: { id: string; name: string; currency: string; paymentTermsDays: number; kraPin?: string; billingAddress?: string; notes?: string; contacts: Contact[] }; submitLabel?: string }) {
  const [contacts, setContacts] = useState<Contact[]>(defaults?.contacts?.length ? defaults.contacts : [{}]);
  return (
    <ActionForm action={action}>
      {defaults ? <input type="hidden" name="id" value={defaults.id} /> : null}
      <div className="grid gap-3 sm:grid-cols-2">
        <TextField label="Client name" name="name" required defaultValue={defaults?.name} className="sm:col-span-2" />
        <SelectField label="Default currency" name="currency" defaultValue={defaults?.currency ?? "KES"} options={["KES", "USD"]} />
        <TextField label="Payment terms (days)" name="paymentTermsDays" type="number" min={0} max={365} defaultValue={defaults?.paymentTermsDays ?? 14} />
        <TextField label="Client KRA PIN" name="kraPin" defaultValue={defaults?.kraPin} />
        <TextAreaField label="Billing address" name="billingAddress" defaultValue={defaults?.billingAddress} rows={2} />
      </div>
      <fieldset className="space-y-2">
        <legend className="text-xs font-medium text-muted-foreground">Contacts</legend>
        {contacts.map((c, i) => (
          <div key={i} className="grid grid-cols-2 gap-2 rounded-lg border p-2 sm:grid-cols-[1fr_1fr_1fr_1fr_auto]">
            <TextField label="Name" name={`contacts[${i}][name]`} defaultValue={c.name} />
            <TextField label="Email" name={`contacts[${i}][email]`} type="email" defaultValue={c.email} />
            <TextField label="Phone" name={`contacts[${i}][phone]`} defaultValue={c.phone} />
            <TextField label="Role" name={`contacts[${i}][role]`} defaultValue={c.role} />
            <Button type="button" variant="ghost" size="icon-sm" className="self-end" aria-label="Remove contact" onClick={() => setContacts(contacts.filter((_, j) => j !== i))}><X /></Button>
          </div>
        ))}
        <Button type="button" variant="outline" size="sm" onClick={() => setContacts([...contacts, {}])}><Plus /> Add contact</Button>
      </fieldset>
      <TextAreaField label="Notes" name="notes" defaultValue={defaults?.notes} rows={3} />
      <SubmitButton>{submitLabel}</SubmitButton>
    </ActionForm>
  );
}
