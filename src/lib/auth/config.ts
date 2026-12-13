import "server-only";

import { accountsConfigured, env, signInMethods } from "@/env";

/**
 * Whether sign-in is offered at all, and how. Kept apart from the auth server
 * itself so pages can ask without loading the database driver.
 */
export const accountsEnabled = accountsConfigured(env);
export const signInOptions = signInMethods(env);
