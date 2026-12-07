"use client";

import { useRef, useState } from "react";
import { useRouter } from "next/navigation";
import { toast } from "sonner";
import { Camera, Loader2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";

/** Uploads to /api/files (owner-checked, type-sniffed, size-limited). */
export function Uploader({ kind, linkedType, linkedId, label = "Upload file", camera = false }: { kind: string; linkedType?: string; linkedId?: string; label?: string; camera?: boolean }) {
  const input = useRef<HTMLInputElement>(null);
  const [busy, setBusy] = useState(false);
  const router = useRouter();
  async function upload(file: File) {
    setBusy(true);
    try {
      const fd = new FormData();
      fd.set("file", file);
      fd.set("kind", kind);
      if (linkedType) fd.set("linkedType", linkedType);
      if (linkedId) fd.set("linkedId", linkedId);
      const res = await fetch("/api/files", { method: "POST", body: fd });
      const body = await res.json().catch(() => ({}));
      if (!res.ok) throw new Error(body.error ?? "Upload failed");
      toast.success("File uploaded");
      router.refresh();
    } catch (e) {
      toast.error((e as Error).message);
    } finally {
      setBusy(false);
      if (input.current) input.current.value = "";
    }
  }
  return (
    <>
      <input
        ref={input}
        type="file"
        className="sr-only"
        aria-label={label}
        accept="application/pdf,image/png,image/jpeg,image/webp,image/heic"
        {...(camera ? { capture: "environment" as const } : {})}
        onChange={(e) => e.target.files?.[0] && upload(e.target.files[0])}
      />
      <Button type="button" variant="outline" size="sm" disabled={busy} onClick={() => input.current?.click()}>
        {busy ? <Loader2 className="animate-spin" /> : camera ? <Camera /> : <Upload />}
        {label}
      </Button>
    </>
  );
}

export function AttachmentList({ files, onDelete }: { files: { id: string; filename: string; size: number; kind: string }[]; onDelete?: (id: string) => Promise<unknown> }) {
  if (!files.length) return <p className="text-xs text-muted-foreground">No files attached.</p>;
  return (
    <ul className="divide-y text-sm">
      {files.map((f) => (
        <li key={f.id} className="flex items-center justify-between gap-2 py-1.5">
          <a href={`/api/files/${f.id}`} className="truncate underline-offset-2 hover:underline">{f.filename}</a>
          <span className="flex shrink-0 items-center gap-2 text-xs text-muted-foreground">
            {(f.size / 1024).toFixed(0)} KB
            {onDelete ? (
              <button type="button" className="text-destructive hover:underline" onClick={async () => { if (confirm("Remove this file?")) { await onDelete(f.id); } }}>Remove</button>
            ) : null}
          </span>
        </li>
      ))}
    </ul>
  );
}
