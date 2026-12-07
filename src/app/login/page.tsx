import { redirect } from "next/navigation";
import { headers } from "next/headers";
import { CheckCircle2, FileText, Landmark, ListChecks, ShieldCheck } from "lucide-react";
import { ownerFromHeaders } from "@/lib/session";
import { LoginForm } from "./login-form";

export const dynamic = "force-dynamic";
export const metadata = { title: "Sign in" };

const POINTS = [
  { icon: ListChecks, text: "Client boards and My Work in one place" },
  { icon: FileText, text: "Invoices, payments and withholding kept distinct" },
  { icon: Landmark, text: "Kenya tax records with sourced, versioned rules" },
];

export default async function LoginPage({ searchParams }: { searchParams: Promise<{ next?: string; signed_out?: string }> }) {
  const owner = await ownerFromHeaders(await headers()).catch(() => null);
  const { next, signed_out } = await searchParams;
  const safeNext = next && next.startsWith("/") && !next.startsWith("//") ? next : "/";
  if (owner) redirect(safeNext);

  return (
    <div className="grid min-h-dvh lg:grid-cols-[1.05fr_1fr]">
      {/* Brand panel (desktop) */}
      <aside className="relative hidden overflow-hidden bg-sidebar p-10 text-sidebar-foreground lg:flex lg:flex-col lg:justify-between">
        <div className="pointer-events-none absolute -top-24 -right-24 size-96 rounded-full bg-sidebar-primary/15 blur-3xl" />
        <div className="pointer-events-none absolute -bottom-32 -left-16 size-96 rounded-full bg-primary/20 blur-3xl" />
        <div className="relative flex items-center gap-2.5">
          <span className="grid size-9 place-items-center rounded-lg bg-sidebar-primary text-sm font-bold text-sidebar-primary-foreground">CD</span>
          <span className="text-lg font-semibold">Client Desk</span>
        </div>
        <div className="relative max-w-md">
          <h2 className="text-3xl leading-tight font-semibold tracking-tight">Your clients, money and tax records — in order.</h2>
          <ul className="mt-8 space-y-4">
            {POINTS.map(({ icon: Icon, text }) => (
              <li key={text} className="flex items-center gap-3 text-sidebar-foreground/85">
                <span className="grid size-9 shrink-0 place-items-center rounded-lg bg-white/10"><Icon className="size-4" /></span>
                {text}
              </li>
            ))}
          </ul>
        </div>
        <p className="relative flex items-center gap-2 text-xs text-sidebar-foreground/60">
          <ShieldCheck className="size-4" /> Private workspace · KES · Africa/Nairobi
        </p>
      </aside>

      {/* Form */}
      <main className="flex items-center justify-center bg-background px-5 py-10 sm:px-8">
        <div className="w-full max-w-sm">
          <div className="mb-8 flex items-center gap-2.5 lg:hidden">
            <span className="grid size-9 place-items-center rounded-lg bg-sidebar text-sm font-bold text-sidebar-primary">CD</span>
            <span className="text-lg font-semibold">Client Desk</span>
          </div>
          <h1 className="text-2xl font-semibold tracking-tight">Welcome back</h1>
          <p className="mt-1 mb-6 text-sm text-muted-foreground">
            {next && next !== "/" ? "Sign in to continue to that page." : "Sign in to your workspace."}
          </p>
          {signed_out ? (
            <div role="status" className="mb-4 flex items-center gap-2 rounded-lg border border-success/30 bg-success/5 px-3 py-2.5 text-sm">
              <CheckCircle2 className="size-4 text-success" /> You have been signed out.
            </div>
          ) : null}
          <LoginForm next={safeNext} />
          <p className="mt-8 flex items-center justify-center gap-1.5 text-center text-xs text-muted-foreground">
            <ShieldCheck className="size-3.5" /> Owner access only. There is no public sign-up.
          </p>
        </div>
      </main>
    </div>
  );
}
