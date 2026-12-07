import { Suspense } from "react";
import { TaxNav } from "./tax-nav";

export default function TaxLayout({ children }: { children: React.ReactNode }) {
  return (
    <>
      <Suspense fallback={<div className="mb-5 h-10 border-b" />}>
        <TaxNav />
      </Suspense>
      {children}
    </>
  );
}
