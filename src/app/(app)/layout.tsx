import { requireOwner } from "@/lib/session";
import { signOutAction } from "@/app/actions";
import { MobileBar, Sidebar } from "@/components/app/nav";

export const dynamic = "force-dynamic";

export default async function AppLayout({ children }: { children: React.ReactNode }) {
  const owner = await requireOwner();
  return (
    <div className="flex min-h-dvh">
      <Sidebar ownerName={owner.name || owner.email} signOut={signOutAction} />
      <div className="flex min-w-0 flex-1 flex-col">
        <MobileBar signOut={signOutAction} />
        <main className="mx-auto w-full max-w-[1600px] flex-1 px-3 pt-4 pb-28 sm:px-6 lg:px-8 lg:pt-8 lg:pb-10">{children}</main>
      </div>
    </div>
  );
}
