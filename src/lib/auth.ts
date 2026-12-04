import "server-only";
import { betterAuth } from "better-auth";
import { mongodbAdapter } from "better-auth/adapters/mongodb";
import { nextCookies } from "better-auth/next-js";
import { env } from "./env";
import { mongoClient } from "./db";

/**
 * Better Auth with email + password for a single private owner.
 * Public sign-up is disabled: the owner account is created once with
 * `npm run owner:create`, which refuses to run if any user exists.
 */
function build(allowSignUp: boolean) {
  const e = env();
  const client = mongoClient();
  return betterAuth({
    appName: "Client Desk",
    secret: e.BETTER_AUTH_SECRET,
    baseURL: e.BETTER_AUTH_URL,
    database: mongodbAdapter(client.db(), { client }),
    emailAndPassword: {
      enabled: true,
      disableSignUp: !allowSignUp,
      minPasswordLength: 12,
      maxPasswordLength: 128,
    },
    session: {
      expiresIn: 60 * 60 * 24 * 7, // 7 days
      updateAge: 60 * 60 * 24,
    },
    rateLimit: {
      enabled: true,
      storage: "database",
      customRules: { "/sign-in/email": { window: 60, max: 5 } },
    },
    advanced: { useSecureCookies: e.BETTER_AUTH_URL.startsWith("https://") },
    plugins: [nextCookies()],
  });
}

type Auth = ReturnType<typeof build>;
const g = globalThis as unknown as { __clientDeskAuth?: Auth };

export function auth(): Auth {
  return (g.__clientDeskAuth ??= build(false));
}

/** Only for the owner bootstrap script. */
export function authAllowingSignUp(): Auth {
  return build(true);
}
