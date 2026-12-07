"use client";

import { useActionState, useEffect, useRef, useState } from "react";
import { useFormStatus } from "react-dom";
import { AlertCircle, ArrowRight, Eye, EyeOff, Loader2, Lock, Mail } from "lucide-react";
import { signInAction } from "@/app/actions";
import { cn } from "@/lib/utils";

const EMAIL_KEY = "clientdesk:last-email";

function Submit() {
  const { pending } = useFormStatus();
  return (
    <button
      type="submit"
      disabled={pending}
      className="group inline-flex h-11 w-full items-center justify-center gap-2 rounded-lg bg-primary px-4 text-sm font-semibold text-primary-foreground shadow-sm transition hover:bg-primary/90 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:opacity-70"
    >
      {pending ? (
        <>
          <Loader2 className="size-4 animate-spin" /> Signing in…
        </>
      ) : (
        <>
          Sign in <ArrowRight className="size-4 transition group-hover:translate-x-0.5" />
        </>
      )}
    </button>
  );
}

const inputClass =
  "h-11 w-full rounded-lg border border-input bg-background pl-10 pr-3 text-[15px] shadow-xs outline-none transition placeholder:text-muted-foreground/70 focus:border-primary focus:ring-3 focus:ring-primary/20 aria-invalid:border-destructive";

export function LoginForm({ next }: { next: string }) {
  const [state, formAction] = useActionState(signInAction, null);
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [remember, setRemember] = useState(true);
  const [show, setShow] = useState(false);
  const [caps, setCaps] = useState(false);
  const emailRef = useRef<HTMLInputElement>(null);
  const passwordRef = useRef<HTMLInputElement>(null);

  // Pre-fill the last email used with "Remember me" (the email only — never the password).
  useEffect(() => {
    const saved = window.localStorage.getItem(EMAIL_KEY);
    if (saved) {
      setEmail(saved); // eslint-disable-line react-hooks/set-state-in-effect -- one-time read from localStorage
      passwordRef.current?.focus();
    } else emailRef.current?.focus();
  }, []);

  // After a failed attempt keep the email, clear the password and focus it.
  useEffect(() => {
    if (state && !state.ok) {
      setPassword(""); // eslint-disable-line react-hooks/set-state-in-effect -- reacting to the action result
      passwordRef.current?.focus();
    }
  }, [state]);

  const failed = Boolean(state && !state.ok);

  return (
    <form
      action={(fd) => {
        if (remember) window.localStorage.setItem(EMAIL_KEY, email.trim().toLowerCase());
        else window.localStorage.removeItem(EMAIL_KEY);
        return formAction(fd);
      }}
      className="space-y-4"
      noValidate={false}
    >
      <input type="hidden" name="next" value={next} />

      {failed ? (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-destructive/30 bg-destructive/5 px-3 py-2.5 text-sm text-destructive">
          <AlertCircle className="mt-0.5 size-4 shrink-0" />
          <span>{state?.error}</span>
        </div>
      ) : null}

      <div className="space-y-1.5">
        <label htmlFor="email" className="text-sm font-medium">Email</label>
        <div className="relative">
          <Mail className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            ref={emailRef}
            id="email"
            name="email"
            type="email"
            inputMode="email"
            autoComplete="username"
            autoCapitalize="none"
            spellCheck={false}
            required
            placeholder="you@example.com"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            aria-invalid={failed || undefined}
            className={inputClass}
          />
        </div>
      </div>

      <div className="space-y-1.5">
        <label htmlFor="password" className="text-sm font-medium">Password</label>
        <div className="relative">
          <Lock className="pointer-events-none absolute top-1/2 left-3 size-4 -translate-y-1/2 text-muted-foreground" />
          <input
            ref={passwordRef}
            id="password"
            name="password"
            type={show ? "text" : "password"}
            autoComplete="current-password"
            required
            minLength={12}
            placeholder="••••••••••••"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
            onKeyUp={(e) => setCaps(e.getModifierState("CapsLock"))}
            onKeyDown={(e) => setCaps(e.getModifierState("CapsLock"))}
            onBlur={() => setCaps(false)}
            aria-invalid={failed || undefined}
            aria-describedby={caps ? "caps-warning" : undefined}
            className={cn(inputClass, "pr-11")}
          />
          <button
            type="button"
            onClick={() => setShow((v) => !v)}
            aria-label={show ? "Hide password" : "Show password"}
            aria-pressed={show}
            className="absolute top-1/2 right-1.5 grid size-8 -translate-y-1/2 place-items-center rounded-md text-muted-foreground hover:bg-muted hover:text-foreground"
          >
            {show ? <EyeOff className="size-4" /> : <Eye className="size-4" />}
          </button>
        </div>
        {caps ? <p id="caps-warning" className="text-xs font-medium text-warning">Caps Lock is on</p> : null}
      </div>

      <label className="flex cursor-pointer items-start gap-2.5 rounded-lg py-1 select-none">
        <input
          type="checkbox"
          name="rememberMe"
          checked={remember}
          onChange={(e) => setRemember(e.target.checked)}
          className="mt-0.5 size-4 accent-[var(--primary)]"
        />
        <span className="text-sm leading-tight">
          Remember me
          <span className="block text-xs text-muted-foreground">
            {remember ? "Stay signed in on this device for 30 days." : "Sign out when the browser closes. Use on shared devices."}
          </span>
        </span>
      </label>

      <Submit />
    </form>
  );
}
