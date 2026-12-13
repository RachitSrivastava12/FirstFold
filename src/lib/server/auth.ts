import { createHash, randomBytes } from "node:crypto";
import { cache } from "react";
import { cookies } from "next/headers";
import { createServerClient } from "@supabase/ssr";
import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { AppError } from "@/lib/server/app-error";
import { getSupabaseConfig } from "@/lib/server/env";
import { ownerHashFrom, SESSION_COOKIE } from "@/lib/server/session";

/**
 * Accounts.
 *
 * Supabase Auth (Google OAuth or an emailed one-time code) proves who the user
 * is. Its session lives in Supabase's own cookies, refreshed by `src/proxy.ts`,
 * and every check here validates the token on the server (`getClaims`), never
 * a value the browser sent us.
 *
 * Each Supabase user maps to one internal owner key (founder_accounts), which
 * every table already uses. The key is generated on the server and never
 * leaves it. Anonymous visitors keep an httpOnly cookie for their free
 * website review; signing in claims that work into the account once
 * (claim_anonymous_owner), after which the cookie grants nothing.
 *
 * Without Supabase configured (local development with the in-memory store)
 * there are no accounts: the anonymous owner stands in for one, so the whole
 * product can be exercised locally. Production refuses to run without Supabase.
 */

export type SignedInUser = { id: string; email: string | null };

/** Old FirstFold email-code device token, replaced by Supabase sessions. Cleared on sign-in and sign-out. */
export const LEGACY_ACCOUNT_COOKIE = "ff_account";

function anonKey(): string | null {
  return process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim() || null;
}

/** True when real accounts exist (Supabase URL, secret key and anon key all set). */
export function accountsEnabled(): boolean {
  return Boolean(getSupabaseConfig() && anonKey());
}

function admin(): SupabaseClient {
  const config = getSupabaseConfig();
  if (!config) throw new AppError("config_missing", "Supabase is not configured");
  return createClient(config.url, config.secretKey, { auth: { persistSession: false, autoRefreshToken: false } });
}

/**
 * A Supabase client bound to this request's cookies. In Server Components
 * cookies are read-only, so refreshed tokens are written by the proxy instead.
 */
export async function authClient() {
  const config = getSupabaseConfig();
  const key = anonKey();
  if (!config || !key) throw new AppError("config_missing", "Supabase Auth is not configured");
  const store = await cookies();
  return createServerClient(config.url, key, {
    cookies: {
      getAll: () => store.getAll(),
      setAll: (items) => {
        try {
          for (const { name, value, options } of items) store.set(name, value, options);
        } catch {
          // Server Component render: the proxy refreshes the session instead.
        }
      },
    },
  });
}

/** The signed-in user, verified on the server. One check per request. */
export const currentUser = cache(async (): Promise<SignedInUser | null> => {
  if (!accountsEnabled()) return null;
  const client = await authClient();
  const { data, error } = await client.auth.getClaims();
  const claims = data?.claims;
  if (error || !claims?.sub || typeof claims.sub !== "string") return null;
  if (claims.role && claims.role !== "authenticated") return null;
  return { id: claims.sub, email: typeof claims.email === "string" ? claims.email : null };
});

/** The account's owner key, creating the link on first sign-in. */
export async function ownerForUser(userId: string): Promise<string> {
  const fresh = createHash("sha256").update(randomBytes(32)).digest("hex");
  const { data, error } = await admin().rpc("link_account", { p_user: userId, p_new_owner: fresh });
  if (error) throw new AppError("storage_failed", `link account: ${error.message}`);
  if (typeof data !== "string" || !/^[a-f0-9]{64}$/.test(data)) throw new AppError("storage_failed", "link account returned no owner");
  return data;
}

export const accountOwner = cache(async (): Promise<string | null> => {
  const user = await currentUser();
  return user ? ownerForUser(user.id) : null;
});

/** The anonymous cookie's owner, if it still grants anything (not claimed, not an account's). */
export async function anonymousOwner(): Promise<string | null> {
  const owner = ownerHashFrom((await cookies()).get(SESSION_COOKIE)?.value);
  if (!owner || !accountsEnabled()) return owner;
  const { data, error } = await admin().rpc("anonymous_owner_usable", { p_owner: owner });
  if (error) throw new AppError("storage_failed", `anonymous owner: ${error.message}`);
  return data === true ? owner : null;
}

export type ClaimResult = "claimed" | "already" | "conflict" | "invalid" | "none";

/**
 * Moves this browser's anonymous work into the signed-in account. The
 * anonymous owner comes only from the httpOnly cookie; it is cleared afterwards
 * whatever the outcome, because a claimed (or someone else's) cookie grants nothing.
 */
export async function claimAnonymousWork(user: SignedInUser, account: string): Promise<ClaimResult> {
  const store = await cookies();
  store.delete(LEGACY_ACCOUNT_COOKIE);
  const anon = ownerHashFrom(store.get(SESSION_COOKIE)?.value);
  if (!anon || anon === account) return "none";
  const { data, error } = await admin().rpc("claim_anonymous_owner", { p_anon: anon, p_account: account, p_user: user.id });
  if (error) throw new AppError("storage_failed", `claim anonymous work: ${error.message}`);
  store.delete(SESSION_COOKIE);
  return data === "claimed" || data === "already" || data === "conflict" || data === "invalid" ? data : "invalid";
}

/** Completes any sign-in: links the account and claims this browser's anonymous work. */
export async function finishSignIn(user: SignedInUser): Promise<{ owner: string; claim: ClaimResult }> {
  const owner = await ownerForUser(user.id);
  return { owner, claim: await claimAnonymousWork(user, owner) };
}

/** Only same-site paths survive a sign-in round trip (no open redirects). */
export function safeNext(raw: string | null | undefined, fallback = "/workspaces"): string {
  if (!raw || raw.length > 512) return fallback;
  if (!raw.startsWith("/") || raw.startsWith("//") || raw.startsWith("/\\") || /[\r\n\t]/.test(raw)) return fallback;
  try {
    const url = new URL(raw, "http://local.invalid");
    if (url.origin !== "http://local.invalid") return fallback;
    if (url.pathname.startsWith("/api/") || url.pathname.startsWith("/auth/")) return fallback;
    return url.pathname + url.search + url.hash;
  } catch {
    return fallback;
  }
}

/** The public origin for auth redirects: the configured site in production, never a request header. */
export function siteOrigin(request: Request): string {
  const configured = process.env.NEXT_PUBLIC_SITE_URL?.trim();
  if (process.env.NODE_ENV === "production") {
    if (!configured) throw new AppError("config_missing", "Set NEXT_PUBLIC_SITE_URL for sign-in redirects");
    return new URL(configured).origin;
  }
  return new URL(request.url).origin;
}

/**
 * Deletes the signed-in account: its workspaces, analyses, research and
 * tracker first (delete_account_data, under the owner lock), then the
 * Supabase user, then this device's session. Payment records are kept
 * without any link to the person (see the migration). Safe to retry: a
 * second call finds no data and only finishes removing the user.
 */
export async function deleteAccount(user: SignedInUser): Promise<void> {
  const client = admin();
  const { error } = await client.rpc("delete_account_data", { p_user: user.id });
  if (error) throw new AppError("storage_failed", `delete account data: ${error.message}`);
  const removed = await client.auth.admin.deleteUser(user.id);
  // Already gone counts as done.
  if (removed.error && removed.error.status !== 404) throw new AppError("storage_failed", `delete auth user: ${removed.error.message}`);
  const auth = await authClient();
  await auth.auth.signOut({ scope: "local" }).catch(() => undefined);
  const store = await cookies();
  store.delete(LEGACY_ACCOUNT_COOKIE);
  store.delete(SESSION_COOKIE);
}
