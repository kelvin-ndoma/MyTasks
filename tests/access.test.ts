import { describe, expect, it, beforeAll } from "vitest";
import { authAllowingSignUp, auth } from "@/lib/auth";
import { mongoClient } from "@/lib/db";
import { createClient } from "@/services/clients";
import { createTask } from "@/services/tasks";
import { createDraftInvoice } from "@/services/invoices";
import { uploadAttachment } from "@/services/attachments";
import { GET as getTask } from "@/app/api/tasks/[id]/route";
import { GET as getInvoicePdf } from "@/app/api/invoices/[id]/pdf/route";
import { GET as getFile } from "@/app/api/files/[id]/route";
import { POST as postFile } from "@/app/api/files/route";
import { GET as getExport } from "@/app/api/exports/[kind]/route";
import { GET as getTaxReport } from "@/app/api/tax/report/route";
import { POST as runJobs } from "@/app/api/jobs/recurring/route";
import { newOwner } from "./helpers";

const BASE = "http://localhost:3000";
const PNG = Buffer.from(
  "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a0000000000049454e44ae426082",
  "hex",
);
const params = <T>(v: T) => ({ params: Promise.resolve(v) });
const req = (path: string, cookie?: string, init: RequestInit = {}) =>
  new Request(BASE + path, { ...init, headers: { ...(cookie ? { cookie } : {}), ...(init.headers as Record<string, string>) } });

let cookie = "";
let ownerId = "";
let ids: { task: string; invoice: string; file: string; strangerTask: string; strangerFile: string };

beforeAll(async () => {
  await authAllowingSignUp().api.signUpEmail({ body: { email: "owner@example.com", password: "a-long-test-password", name: "Owner" } });
  const res = await auth().api.signInEmail({ body: { email: "owner@example.com", password: "a-long-test-password" }, asResponse: true });
  cookie = res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");
  const user = await mongoClient().db().collection("user").findOne({ email: "owner@example.com" });
  ownerId = String(user!._id);

  const c = await createClient(ownerId, { name: "The Burns Brothers" });
  const t = await createTask(ownerId, { title: "Private task", clientId: String(c._id) });
  const inv = await createDraftInvoice(ownerId, {
    kind: "one_off", clientId: String(c._id), issueDate: "2026-11-01", dueDate: "2026-11-15", currency: "KES",
    lineItems: [{ description: "Work", quantity: "1", unitPrice: "1000" }],
  });
  const f = await uploadAttachment(ownerId, { bytes: PNG, filename: "receipt.png" }, { kind: "receipt" });

  const stranger = newOwner();
  const sc = await createClient(stranger, { name: "Other" });
  const st = await createTask(stranger, { title: "Not yours", clientId: String(sc._id) });
  const sf = await uploadAttachment(stranger, { bytes: PNG, filename: "theirs.png" }, { kind: "receipt" });
  ids = { task: String(t._id), invoice: String(inv._id), file: String(f._id), strangerTask: String(st._id), strangerFile: String(sf._id) };
});

describe("unauthenticated requests are refused", () => {
  const cases = () => [
    ["task", () => getTask(req(`/api/tasks/${ids.task}`), params({ id: ids.task }))],
    ["invoice pdf", () => getInvoicePdf(req(`/api/invoices/${ids.invoice}/pdf`), params({ id: ids.invoice }))],
    ["attachment", () => getFile(req(`/api/files/${ids.file}`), params({ id: ids.file }))],
    ["upload", () => postFile(req(`/api/files`, undefined, { method: "POST", body: new FormData() }))],
    ["csv export", () => getExport(req(`/api/exports/payments`), params({ kind: "payments" }))],
    ["json export", () => getExport(req(`/api/exports/all`), params({ kind: "all" }))],
    ["tax report", () => getTaxReport(req(`/api/tax/report?year=2026&format=csv`))],
    ["recurring job", () => runJobs(req(`/api/jobs/recurring`, undefined, { method: "POST" }))],
  ] as const;

  it("returns 401 with no session cookie and leaks no data", async () => {
    for (const [name, call] of cases()) {
      const res = await call();
      expect(res.status, name).toBe(401);
      const body = await res.text();
      expect(body, name).not.toMatch(/Private task|Burns|receipt/);
    }
  });

  it("returns 401 with a forged session cookie", async () => {
    const forged = "better-auth.session_token=forged.value";
    const res = await getTask(req(`/api/tasks/${ids.task}`, forged), params({ id: ids.task }));
    expect(res.status).toBe(401);
    const file = await getFile(req(`/api/files/${ids.file}`, forged), params({ id: ids.file }));
    expect(file.status).toBe(401);
  });

  it("rejects the recurring job with a wrong bearer token", async () => {
    const res = await runJobs(req(`/api/jobs/recurring`, undefined, { method: "POST", headers: { authorization: "Bearer nope" } }));
    expect(res.status).toBe(401);
    const ok = await runJobs(req(`/api/jobs/recurring`, undefined, { method: "POST", headers: { authorization: `Bearer ${process.env.CRON_SECRET}` } }));
    expect(ok.status).toBe(200);
  });
});

describe("the signed-in owner sees only their own records", () => {
  it("serves own task, invoice PDF, attachment and exports privately", async () => {
    const t = await getTask(req(`/api/tasks/${ids.task}`, cookie), params({ id: ids.task }));
    expect(t.status).toBe(200);
    expect((await t.json()).title).toBe("Private task");

    const pdf = await getInvoicePdf(req(`/api/invoices/${ids.invoice}/pdf`, cookie), params({ id: ids.invoice }));
    expect(pdf.status).toBe(200);
    expect(pdf.headers.get("content-type")).toBe("application/pdf");
    expect(pdf.headers.get("cache-control")).toContain("no-store");

    const file = await getFile(req(`/api/files/${ids.file}`, cookie), params({ id: ids.file }));
    expect(file.status).toBe(200);
    expect(Buffer.from(await file.arrayBuffer()).equals(PNG)).toBe(true);

    const csv = await getExport(req(`/api/exports/invoices`, cookie), params({ kind: "invoices" }));
    expect(csv.status).toBe(200);
    expect(csv.headers.get("content-disposition")).toMatch(/attachment/);
  });

  it("returns 404 for another owner's task and attachment", async () => {
    expect((await getTask(req(`/api/tasks/${ids.strangerTask}`, cookie), params({ id: ids.strangerTask }))).status).toBe(404);
    expect((await getFile(req(`/api/files/${ids.strangerFile}`, cookie), params({ id: ids.strangerFile }))).status).toBe(404);
  });

  it("validates upload content by sniffing, not by file name", async () => {
    const fd = new FormData();
    fd.set("file", new File([Buffer.from("#!/bin/sh\necho hi\n")], "invoice.pdf", { type: "application/pdf" }));
    fd.set("kind", "receipt");
    const bad = await postFile(req(`/api/files`, cookie, { method: "POST", body: fd }));
    expect(bad.status).toBe(400);

    const good = new FormData();
    good.set("file", new File([PNG], "photo.png", { type: "image/png" }));
    good.set("kind", "receipt");
    const ok = await postFile(req(`/api/files`, cookie, { method: "POST", body: good }));
    expect(ok.status).toBe(201);
  });
});

describe("password change", () => {
  it("requires the current password and replaces the old one", async () => {
    const headers = new Headers({ cookie });
    await expect(
      auth().api.changePassword({ body: { currentPassword: "wrong-password-123", newPassword: "a-new-long-password" }, headers }),
    ).rejects.toThrow();
    await auth().api.changePassword({ body: { currentPassword: "a-long-test-password", newPassword: "a-new-long-password" }, headers });
    await expect(auth().api.signInEmail({ body: { email: "owner@example.com", password: "a-long-test-password" } })).rejects.toThrow();
    const ok = await auth().api.signInEmail({ body: { email: "owner@example.com", password: "a-new-long-password" } });
    expect(ok.user.email).toBe("owner@example.com");
  });
});
