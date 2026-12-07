/**
 * Create the single owner account. Refuses if any user already exists.
 *   OWNER_EMAIL=you@example.com OWNER_NAME="Kelvin" npm run owner:create
 * The password is read from OWNER_PASSWORD or prompted (hidden) — never logged.
 */
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { withDb, fail } from "./_bootstrap";

async function prompt(question: string, hidden = false): Promise<string> {
  const muted = new Writable({ write: (_c, _e, cb) => cb() });
  const rl = createInterface({ input: process.stdin, output: hidden ? muted : process.stdout, terminal: true });
  if (hidden) process.stdout.write(question);
  return new Promise((resolve) =>
    rl.question(hidden ? "" : question, (a) => {
      rl.close();
      if (hidden) process.stdout.write("\n");
      resolve(a.trim());
    }),
  );
}

withDb(async () => {
  const { mongoClient } = await import("@/lib/db");
  const { authAllowingSignUp } = await import("@/lib/auth");
  const existing = await mongoClient().db().collection("user").countDocuments();
  if (existing > 0) throw new Error("An owner account already exists. Public and additional sign-ups are disabled.");
  const email = process.env.OWNER_EMAIL || (await prompt("Owner email: "));
  const name = process.env.OWNER_NAME || (await prompt("Display name: ")) || "Owner";
  const password = process.env.OWNER_PASSWORD || (await prompt("Password (min 12 chars, hidden): ", true));
  if (!/^\S+@\S+\.\S+$/.test(email)) throw new Error("Enter a valid email address.");
  if (password.length < 12) throw new Error("Password must be at least 12 characters.");
  await authAllowingSignUp().api.signUpEmail({ body: { email, password, name } });
  console.log("✔ Owner account created. Sign in at /login.");
}).catch(fail);
