"use client";

import { useTransition } from "react";
import { toast } from "sonner";
import { Loader2 } from "lucide-react";
import { Button } from "@/components/ui/button";
import type { ActionState } from "./action-form";

/** Button that calls a Server Action directly, with optional confirmation. */
export function ActionButton({
  run,
  children,
  confirm,
  variant = "outline",
  size = "sm",
  className,
  successMessage,
  ...rest
}: {
  run: () => Promise<ActionState | void>;
  children: React.ReactNode;
  confirm?: string;
  variant?: "default" | "outline" | "secondary" | "destructive" | "ghost" | "link";
  size?: "default" | "sm" | "xs" | "lg" | "icon" | "icon-sm";
  className?: string;
  successMessage?: string;
} & Omit<React.ComponentProps<typeof Button>, "onClick">) {
  const [pending, start] = useTransition();
  return (
    <Button
      type="button"
      variant={variant}
      size={size}
      className={className}
      disabled={pending}
      onClick={() => {
        if (confirm && !window.confirm(confirm)) return;
        start(async () => {
          const r = await run();
          if (r && !r.ok) toast.error(r.error ?? "Failed");
          else if (r?.message || successMessage) toast.success(r?.message ?? successMessage!);
        });
      }}
      {...rest}
    >
      {pending ? <Loader2 className="size-4 animate-spin" /> : null}
      {children}
    </Button>
  );
}
