import { createHash, randomBytes } from "node:crypto";
import { cookies } from "next/headers";
import { createClient } from "@supabase/supabase-js";
import { AppError } from "@/lib/server/app-error";
import { getSupabaseConfig } from "@/lib/server/env";

const ACCOUNT_COOKIE = "ff_account";
const MAX_AGE = 365 * 86_400;
const digest = (token: string) => createHash("sha256").update(token).digest("hex");

function clients() {
  const config = getSupabaseConfig();
  const anon = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY?.trim();
  if (!config || !anon) throw new AppError("config_missing", "Supabase Auth is not configured");
  return {
    admin: createClient(config.url, config.secretKey, { auth: { persistSession: false } }),
    auth: createClient(config.url, anon, { auth: { persistSession: false, autoRefreshToken: false } }),
  };
}

export async function accountOwnerHash(): Promise<string | null> {
  const token = (await cookies()).get(ACCOUNT_COOKIE)?.value;
  if (!token || !/^[A-Za-z0-9_-]{43}$/.test(token)) return null;
  const config = getSupabaseConfig();
  if (!config) return null;
  const db = createClient(config.url, config.secretKey, { auth: { persistSession: false } });
  const { data, error } = await db.from("founder_account_sessions").select("expires_at,founder_accounts(owner_hash)").eq("token_hash", digest(token)).maybeSingle();
  if (error || !data || Date.parse(data.expires_at) <= Date.now()) return null;
  const account = data.founder_accounts as unknown as { owner_hash?: string } | null;
  return account?.owner_hash ?? null;
}

export async function sendAccountCode(email: string) {
  const { auth } = clients();
  const { error } = await auth.auth.signInWithOtp({ email, options: { shouldCreateUser: true } });
  if (error) throw new AppError("provider_busy", "Could not send a sign-in code");
}

export async function verifyAccountCode(email: string, code: string, currentOwner: string | null) {
  const { auth, admin } = clients();
  const { data, error } = await auth.auth.verifyOtp({ email, token: code, type: "email" });
  if (error || !data.user?.id || data.user.email?.toLowerCase() !== email.toLowerCase()) throw new AppError("forbidden", "That code is invalid or expired");
  const userId = data.user.id;
  const existing = await admin.from("founder_accounts").select("owner_hash").eq("auth_user_id", userId).maybeSingle();
  if (existing.error) throw new AppError("storage_failed", existing.error.message);
  let owner = existing.data?.owner_hash as string | undefined;
  if (!owner) {
    if (!currentOwner) throw new AppError("forbidden", "Start an analysis before linking a new account");
    await admin.from("founder_entitlements").upsert({ owner_hash: currentOwner }, { onConflict: "owner_hash", ignoreDuplicates: true });
    const linked = await admin.from("founder_accounts").insert({ auth_user_id: userId, owner_hash: currentOwner });
    if (linked.error) throw new AppError("storage_failed", linked.error.message);
    owner = currentOwner;
  }
  const token = randomBytes(32).toString("base64url");
  const saved = await admin.from("founder_account_sessions").insert({ token_hash: digest(token), auth_user_id: userId, expires_at: new Date(Date.now() + MAX_AGE * 1000).toISOString() });
  if (saved.error) throw new AppError("storage_failed", saved.error.message);
  (await cookies()).set(ACCOUNT_COOKIE, token, { httpOnly: true, secure: process.env.NODE_ENV === "production", sameSite: "lax", path: "/", maxAge: MAX_AGE });
  return owner;
}
