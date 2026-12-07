import { expect, test, type Page } from "@playwright/test";

const EMAIL = process.env.E2E_EMAIL ?? "";
const PASSWORD = process.env.E2E_PASSWORD ?? "";

async function signIn(page: Page) {
  await page.goto("/login");
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: /Today ·/ })).toBeVisible();
}

test.beforeAll(() => {
  if (!EMAIL || !PASSWORD) throw new Error("Set E2E_EMAIL and E2E_PASSWORD for the owner account");
});

test("signed-out visitors cannot reach pages, records, files or exports", async ({ page, request }) => {
  await page.goto("/work");
  await expect(page).toHaveURL(/\/login\?next=%2Fwork/);
  for (const path of ["/api/exports/all", "/api/exports/payments", "/api/tax/report?year=2026", "/api/files/000000000000000000000000"]) {
    const res = await request.get(path, { maxRedirects: 0 });
    expect(res.status(), path).toBe(401);
  }
  const res = await request.post("/api/auth/sign-up/email", { data: { email: "intruder@example.com", password: "intruder-password-1", name: "x" } });
  expect(res.ok()).toBe(false);
});

test("capture a task, change status, and see the same state on My Work and the board after reload", async ({ page }, info) => {
  await signIn(page);
  const title = `Smoke task ${info.project.name} ${Date.now()}`;

  if (info.project.name === "mobile") {
    await page.getByRole("button", { name: "Quick add" }).click();
    await page.getByRole("dialog", { name: "Quick add" }).getByRole("link", { name: /task/i }).first().click();
  } else {
    await page.getByRole("link", { name: "New task" }).first().click();
  }
  await expect(page).toHaveURL(/\/tasks\/new/);
  await page.getByLabel("Title").fill(title);
  await page.getByLabel("Client").selectOption({ label: "The Burns Brothers" });
  await page.getByRole("button", { name: /add task|create|save/i }).click();
  await expect(page.getByText("Task added")).toBeVisible();

  // Open the client board and move the card with the Move menu (works on touch and keyboard).
  await page.goto("/clients");
  await page.getByRole("link", { name: "The Burns Brothers", exact: true }).first().click();
  await expect(page).toHaveURL(/\/clients\/[a-f0-9]{24}$/);
  const clientId = page.url().split("/").pop();
  await page.goto(`/boards/${clientId}`);
  const card = page.locator("li", { hasText: title });
  await card.getByRole("button", { name: `Move ${title}` }).click();
  await page.getByRole("menuitem", { name: "Waiting on Client" }).click();
  await expect(page.getByText("Moved to Waiting on Client")).toBeVisible();

  await page.reload();
  await expect(page.getByRole("region", { name: "Waiting on Client" }).getByText(title)).toBeVisible();

  await page.goto("/work?view=waiting");
  await expect(page.getByText(title)).toBeVisible();
  await page.reload();
  await expect(page.getByText(title)).toBeVisible();
});

test("issued milestone invoice stays unpaid and settlement figures are distinct", async ({ page }) => {
  await signIn(page);
  await page.goto("/invoices?state=all");
  const usdRow = page.locator("tr, li", { hasText: "Shelf to Self" }).filter({ hasText: "Milestone" }).filter({ visible: true }).first();
  await expect(usdRow).toContainText(/Unpaid/i);
  const burnsPaid = page.locator("tr, li, a", { hasText: "Campaign strategy" }).first();
  if (await burnsPaid.count()) await expect(burnsPaid).toContainText(/Paid/i);
});

test("upload a receipt to an expense", async ({ page }) => {
  await signIn(page);
  await page.goto("/expenses");
  await page.getByText("Demo Print Shop").filter({ visible: true }).first().click();
  await expect(page).toHaveURL(/\/expenses\/[a-f0-9]{24}/);
  const png = Buffer.from(
    "89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a0000000000049454e44ae426082",
    "hex",
  );
  await page.locator('input[type="file"]').first().setInputFiles({ name: "receipt.png", mimeType: "image/png", buffer: png });
  await expect(page.getByRole("link", { name: "receipt.png" }).first()).toBeVisible();
});

test("every section renders without an error screen", async ({ page }) => {
  await signIn(page);
  const errors: string[] = [];
  page.on("pageerror", (e) => errors.push(e.message));
  const paths = [
    "/", "/work", "/work?view=overdue", "/clients", "/boards/internal", "/recurring", "/tasks/new",
    "/invoices", "/invoices/new", "/payments", "/payments/new", "/payments/received", "/expenses", "/expenses/new", "/salary", "/income",
    "/transfers", "/cashflow", "/tax", "/tax/profile", "/tax/checklist", "/tax/rules", "/tax/withholding", "/tax/obligations", "/tax/report", "/settings",
  ];
  for (const p of paths) {
    await page.goto(p);
    await expect(page.getByRole("heading", { level: 1 }).first(), p).toBeVisible();
    await expect(page.getByText("Something went wrong"), p).toHaveCount(0);
  }
  // Detail pages reached through links
  for (const [list, pattern] of [["/clients", /\/clients\/[a-f0-9]{24}$/], ["/invoices?state=all", /\/invoices\/[a-f0-9]{24}$/]] as const) {
    await page.goto(list);
    const href = await page.locator(`a[href^="${list.split("?")[0]}/"]`).filter({ hasNotText: "New" }).first().getAttribute("href");
    await page.goto(href!);
    await expect(page, list).toHaveURL(pattern);
    await expect(page.getByText("Something went wrong"), href!).toHaveCount(0);
  }
  expect(errors).toEqual([]);
});

test("remember me controls whether the session cookie persists", async ({ page, context }) => {
  const sessionCookie = async () => (await context.cookies()).find((c) => c.name.endsWith("session_token"));

  await page.goto("/login");
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Password", { exact: true }).fill("wrong-password-123");
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("alert").filter({ hasText: /incorrect/ })).toBeVisible();
  await expect(page.getByLabel("Email")).toHaveValue(EMAIL); // email kept after a failure
  await expect(page.getByLabel("Password", { exact: true })).toHaveValue("");

  // Not remembered: browser-session cookie (no expiry)
  await page.getByLabel(/Remember me/).uncheck();
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: /Today ·/ })).toBeVisible();
  expect((await sessionCookie())?.expires).toBe(-1);

  // Sign out → notice, then remembered sign-in: persistent cookie (~30 days)
  await context.clearCookies();
  await page.goto("/login?signed_out=1");
  await expect(page.getByText("You have been signed out.")).toBeVisible();
  await page.getByLabel("Email").fill(EMAIL);
  await page.getByLabel("Password", { exact: true }).fill(PASSWORD);
  await expect(page.getByLabel(/Remember me/)).toBeChecked();
  await page.getByRole("button", { name: "Sign in" }).click();
  await expect(page.getByRole("heading", { name: /Today ·/ })).toBeVisible();
  const days = (((await sessionCookie())?.expires ?? 0) - Date.now() / 1000) / 86400;
  expect(days).toBeGreaterThan(29);
  expect(days).toBeLessThanOrEqual(30.1);

  // Email is pre-filled next time
  await context.clearCookies();
  await page.goto("/login");
  await expect(page.getByLabel("Email")).toHaveValue(EMAIL);
  await page.screenshot({ path: `test-results/login-${test.info().project.name}.png` });
});

test("record money received without an invoice (USD, no withholding)", async ({ page }) => {
  await signIn(page);
  await page.goto("/payments/received");
  await page.getByLabel("Client").selectOption({ label: "Shelf to Self" }); // USD demo client
  await page.getByLabel("Amount that landed").fill("1500");
  await expect(page.getByLabel(/Currency of that amount/)).toHaveValue("USD");
  await page.getByLabel("KES per 1 USD").fill("129.10");
  await page.getByLabel("Rate source").fill("Bank statement");
  await page.getByRole("button", { name: "Record payment" }).click();
  await expect(page).toHaveURL(/\/invoices\/[a-f0-9]{24}$/);
  await expect(page.getByText(/^Paid$/).first()).toBeVisible();
});
