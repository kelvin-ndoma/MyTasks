import { defineConfig, devices } from "@playwright/test";

/**
 * End-to-end smoke test against a production build.
 * Needs a running MongoDB replica set (e.g. `npm run db:dev`), the env vars from
 * .env (see README), an owner (`npm run owner:create`) and demo data (`npm run seed:demo`).
 * Sign-in details come from E2E_EMAIL / E2E_PASSWORD.
 */
const PORT = Number(process.env.E2E_PORT ?? 3100);

export default defineConfig({
  testDir: "e2e",
  fullyParallel: false,
  workers: 1,
  retries: 0,
  reporter: [["list"]],
  use: { baseURL: `http://localhost:${PORT}`, trace: "retain-on-failure" },
  projects: [
    { name: "desktop", use: { ...devices["Desktop Chrome"] } },
    { name: "mobile", use: { ...devices["Pixel 7"], viewport: { width: 375, height: 740 } } },
  ],
  webServer: {
    command: `npx next start -p ${PORT}`,
    url: `http://localhost:${PORT}/login`,
    reuseExistingServer: true,
    timeout: 120_000,
  },
});
