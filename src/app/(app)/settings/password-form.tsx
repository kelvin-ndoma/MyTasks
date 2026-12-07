"use client";

import { ActionForm, SubmitButton } from "@/components/app/action-form";
import { TextField } from "@/components/app/fields";
import { changePasswordAction } from "@/app/actions";

export function PasswordForm() {
  return (
    <ActionForm action={changePasswordAction} resetOnSuccess>
      <TextField label="Current password" name="currentPassword" type="password" autoComplete="current-password" required />
      <TextField label="New password" name="newPassword" type="password" autoComplete="new-password" minLength={12} required />
      <TextField label="Confirm new password" name="confirmPassword" type="password" autoComplete="new-password" minLength={12} required />
      <SubmitButton size="sm">Change password</SubmitButton>
    </ActionForm>
  );
}
