import { createClient } from "@supabase/supabase-js";
import { AppError } from "@/lib/server/app-error";
import { getSupabaseConfig } from "@/lib/server/env";

export const FOUNDER_PASS_CENTS = 1900;
export const FOUNDER_PASS_CREDITS = 5;
export type TrackerStatus = "saved" | "contacted" | "replied" | "conversation_booked" | "customer" | "dismissed";
export type TrackedOpportunity = { opportunityId: string; status: TrackerStatus; notes: string; draft: string; updatedAt: string };
type Entitlement = { founderPass: boolean; credits: number; freeResearchUsed: boolean };

export type PaymentMode = "test" | "live";
export type CheckoutRecord = { checkoutSessionId: string; mode: PaymentMode; owner: string; analysisId: string; productId: string };
export type VerifiedPayment = { paymentId: string; mode: PaymentMode; checkoutSessionId: string; owner: string; productId: string; amountCents: number; taxCents: number; currency: string };

const memory = globalThis as typeof globalThis & { __ffProduct?: {
  entitlements: Map<string, Entitlement>;
  access: Map<string, string>;
  tracker: Map<string, TrackedOpportunity>;
  checkouts: Map<string, CheckoutRecord>;
  payments: Map<string, VerifiedPayment>;
} };
const local = memory.__ffProduct ??= { entitlements: new Map(), access: new Map(), tracker: new Map(), checkouts: new Map(), payments: new Map() };
local.checkouts ??= new Map();
local.payments ??= new Map();

function db() {
  const config = getSupabaseConfig();
  return config ? createClient(config.url, config.secretKey, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
}
function check(error: { message: string } | null, action: string) {
  if (error) throw new AppError("storage_failed", `${action}: ${error.message}`);
}

export async function entitlement(owner: string): Promise<Entitlement> {
  const client = db();
  if (!client) return local.entitlements.get(owner) ?? { founderPass: false, credits: 0, freeResearchUsed: false };
  const { data, error } = await client.from("founder_entitlements").select("founder_pass,credits,free_research_used").eq("owner_hash", owner).maybeSingle();
  check(error, "read entitlement");
  return { founderPass: data?.founder_pass === true, credits: data?.credits ?? 0, freeResearchUsed: data?.free_research_used === true };
}

export async function claimResearchAccess(analysisId: string, owner: string): Promise<"free" | "credit" | "existing" | "exhausted"> {
  const client = db();
  if (client) {
    const { data, error } = await client.rpc("claim_research_access", { p_analysis: analysisId, p_owner: owner });
    check(error, "claim research access");
    if (data === "free" || data === "credit" || data === "existing" || data === "exhausted") return data;
    throw new AppError("forbidden", "Research access denied");
  }
  const key = `${owner}:${analysisId}`;
  if (local.access.has(key)) return "existing";
  const current = await entitlement(owner);
  if (!current.freeResearchUsed) {
    local.entitlements.set(owner, { ...current, freeResearchUsed: true });
    local.access.set(key, "free");
    return "free";
  }
  if (current.credits <= 0) return "exhausted";
  local.entitlements.set(owner, { ...current, credits: current.credits - 1 });
  local.access.set(key, "credit");
  return "credit";
}

export async function refundFailedResearch(analysisId: string, owner: string) {
  const client = db();
  if (client) {
    const { error } = await client.rpc("refund_failed_research", { p_analysis: analysisId, p_owner: owner });
    check(error, "refund failed research");
  } else {
    const key = `${owner}:${analysisId}`;
    const source = local.access.get(key);
    if (source) {
      local.access.delete(key);
      const current = await entitlement(owner);
      local.entitlements.set(owner, source === "free" ? { ...current, freeResearchUsed: false } : { ...current, credits: current.credits + 1 });
    }
  }
}

/** Binds a hosted checkout session to its owner before the founder is redirected. */
export async function recordCheckout(record: CheckoutRecord): Promise<void> {
  const client = db();
  if (!client) {
    if (process.env.NODE_ENV === "production") throw new AppError("config_missing", "Persistent storage is required for checkout");
    local.checkouts.set(record.checkoutSessionId, record);
    return;
  }
  const { error } = await client.from("payment_checkouts").insert({
    checkout_session_id: record.checkoutSessionId,
    provider: "dodo",
    mode: record.mode,
    owner_hash: record.owner,
    analysis_id: record.analysisId,
    product_id: record.productId,
  });
  check(error, "record checkout");
}

export async function findCheckout(checkoutSessionId: string): Promise<CheckoutRecord | null> {
  const client = db();
  if (!client) return local.checkouts.get(checkoutSessionId) ?? null;
  const { data, error } = await client.from("payment_checkouts").select("checkout_session_id,mode,owner_hash,analysis_id,product_id").eq("checkout_session_id", checkoutSessionId).maybeSingle();
  check(error, "read checkout");
  return data ? { checkoutSessionId: data.checkout_session_id, mode: data.mode as PaymentMode, owner: data.owner_hash, analysisId: data.analysis_id, productId: data.product_id } : null;
}

/**
 * Grants the Founder Pass and five credits for one verified payment, at most
 * once per payment and per checkout session, atomically with the credit update.
 */
export async function grantFounderPayment(payment: VerifiedPayment): Promise<"granted" | "duplicate" | "invalid"> {
  const client = db();
  if (client) {
    const { data, error } = await client.rpc("grant_founder_payment", {
      p_payment: payment.paymentId,
      p_mode: payment.mode,
      p_checkout: payment.checkoutSessionId,
      p_owner: payment.owner,
      p_product: payment.productId,
      p_amount: payment.amountCents,
      p_tax: payment.taxCents,
      p_currency: payment.currency,
    });
    check(error, "grant founder payment");
    if (data === "granted" || data === "duplicate" || data === "invalid") return data;
    throw new AppError("storage_failed", "Unexpected grant result");
  }
  // In-memory twin of the SQL function, for local development and tests.
  const checkout = local.checkouts.get(payment.checkoutSessionId);
  if (!/^[a-f0-9]{64}$/.test(payment.owner) || payment.amountCents !== FOUNDER_PASS_CENTS || payment.currency.toLowerCase() !== "usd") return "invalid";
  if (!checkout || checkout.owner !== payment.owner || checkout.productId !== payment.productId || checkout.mode !== payment.mode) return "invalid";
  if (local.payments.has(payment.paymentId) || [...local.payments.values()].some((item) => item.checkoutSessionId === payment.checkoutSessionId)) return "duplicate";
  local.payments.set(payment.paymentId, payment);
  const current = await entitlement(payment.owner);
  local.entitlements.set(payment.owner, { ...current, founderPass: true, credits: current.credits + FOUNDER_PASS_CREDITS });
  return "granted";
}

export async function listTracked(analysisId: string, owner: string): Promise<TrackedOpportunity[]> {
  const client = db();
  if (!client) return [...local.tracker.entries()].filter(([key]) => key.startsWith(`${owner}:${analysisId}:`)).map(([, row]) => row);
  const { data, error } = await client.from("saved_opportunities").select("opportunity_id,status,notes,draft,updated_at").eq("analysis_id", analysisId).eq("owner_hash", owner).order("updated_at", { ascending: false });
  check(error, "list tracked opportunities");
  return (data ?? []).map((row) => ({ opportunityId: row.opportunity_id, status: row.status as TrackerStatus, notes: row.notes, draft: row.draft, updatedAt: row.updated_at }));
}

export async function saveTracked(analysisId: string, owner: string, row: Omit<TrackedOpportunity, "updatedAt">): Promise<TrackedOpportunity> {
  const updatedAt = new Date().toISOString();
  const client = db();
  if (!client) {
    const key = `${owner}:${analysisId}:${row.opportunityId}`;
    if ((!local.tracker.has(key) || local.tracker.get(key)!.status === "dismissed") && row.status !== "dismissed" && [...local.tracker.entries()].filter(([item, value]) => item.startsWith(`${owner}:`) && value.status !== "dismissed").length >= 3 && !(await entitlement(owner)).founderPass) {
      throw new AppError("upgrade_required", "Explorer can track three opportunities. Founder Pass removes this limit.");
    }
    const saved = { ...row, updatedAt };
    local.tracker.set(key, saved);
    return saved;
  }
  const { data, error } = await client.rpc("save_tracked_opportunity", { p_analysis: analysisId, p_owner: owner, p_id: row.opportunityId, p_status: row.status, p_notes: row.notes, p_draft: row.draft });
  check(error, "save tracked opportunity");
  if (data === "limit") throw new AppError("upgrade_required", "Explorer can track three opportunities. Founder Pass removes this limit.");
  if (data !== "saved") throw new AppError("forbidden", "Could not save this opportunity");
  return { ...row, updatedAt };
}

/** Explorer's tracker slots in use: active (not dismissed) saves across the owner's workspaces. */
export async function countActiveTracked(owner: string): Promise<number> {
  const client = db();
  if (!client) return [...local.tracker.entries()].filter(([key, row]) => key.startsWith(`${owner}:`) && row.status !== "dismissed").length;
  const { count, error } = await client.from("saved_opportunities").select("opportunity_id", { count: "exact", head: true }).eq("owner_hash", owner).neq("status", "dismissed");
  check(error, "count tracked opportunities");
  return count ?? 0;
}
