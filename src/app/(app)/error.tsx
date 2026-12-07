"use client";

import { Button } from "@/components/ui/button";

export default function AppError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  const notFound = /not found/i.test(error.message);
  return (
    <div className="mx-auto max-w-md rounded-xl border bg-card p-6 text-center">
      <h1 className="font-semibold">{notFound ? "Not found" : "Something went wrong"}</h1>
      <p className="mt-2 text-sm text-muted-foreground">
        {notFound ? "This record does not exist or is not yours." : "The page could not be loaded. Your data has not changed."}
        {error.digest ? <span className="block text-xs">Reference: {error.digest}</span> : null}
      </p>
      <Button className="mt-4" onClick={reset}>Try again</Button>
    </div>
  );
}
