import "server-only";

import { betterAuth } from "better-auth";
import { drizzleAdapter } from "better-auth/adapters/drizzle";
import { getSessionCookie } from "better-auth/cookies";
import { nextCookies } from "better-auth/next-js";

import { adminEmails, env } from "@/env";
import { database } from "@/lib/db/client";
import * as schema from "@/lib/db/schema";

import { accountsEnabled, signInOptions } from "./config";

const DAY_SECONDS = 24 * 60 * 60;

async function createAuth() {
  const db = await database();

  return betterAuth({
    appName: "Clairo",
    secret: env.BETTER_AUTH_SECRET,
    // A fixed address in production. Otherwise the request's own host, as
    // long as it is a laptop or one of our Vercel deployments.
    baseURL: env.BETTER_AUTH_URL ?? {
      allowedHosts: ["localhost:*", "127.0.0.1:*", "*.vercel.app"],
    },
    database: drizzleAdapter(db, { provider: "pg", schema }),
    socialProviders: {
      ...(signInOptions.google && {
        google: {
          clientId: env.GOOGLE_CLIENT_ID ?? "",
          clientSecret: env.GOOGLE_CLIENT_SECRET ?? "",
        },
      }),
      ...(signInOptions.github && {
        github: {
          clientId: env.GITHUB_CLIENT_ID ?? "",
          clientSecret: env.GITHUB_CLIENT_SECRET ?? "",
        },
      }),
    },
    emailAndPassword: { enabled: signInOptions.emailPassword },
    session: {
      expiresIn: 30 * DAY_SECONDS,
      updateAge: DAY_SECONDS,
      // No cookie cache: every check asks the database, so signing a device
      // out or deleting an account takes effect at once, not minutes later.
    },
    user: { deleteUser: { enabled: true } },
    telemetry: { enabled: false },
    plugins: [nextCookies()],
  });
}

type Auth = Awaited<ReturnType<typeof createAuth>>;

let creating: Promise<Auth> | undefined;

/** The auth server, or null when accounts are switched off. */
export function getAuth(): Promise<Auth> | null {
  if (!accountsEnabled) return null;
  creating ??= createAuth().catch((cause: unknown) => {
    creating = undefined;
    throw cause;
  });
  return creating;
}

export interface SignedInUser {
  id: string;
  name: string;
  email: string;
}

/**
 * Who is signed in, or null. A database that can't be reached counts as
 * signed out here, so an outage never takes down the parts of the site that
 * work without an account.
 */
export async function currentUser(
  headers: Headers,
): Promise<SignedInUser | null> {
  const auth = getAuth();
  if (!auth) return null;
  // Most visitors never sign in. Without a session cookie there is nobody to
  // look up, so skip the database entirely.
  if (!getSessionCookie(headers)) return null;

  try {
    const found = await (await auth).api.getSession({ headers });
    if (!found) return null;
    const { id, name, email } = found.user;
    return { id, name, email };
  } catch (cause) {
    console.error(`[auth] could not read the session. ${String(cause)}`);
    return null;
  }
}

export function isAdmin(user: SignedInUser | null): boolean {
  return user !== null && adminEmails(env).has(user.email.toLowerCase());
}
