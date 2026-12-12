import { createClient } from "@supabase/supabase-js";
import { AppError } from "@/lib/server/app-error";
import { getSupabaseConfig } from "@/lib/server/env";

export const FOUNDER_PASS_CENTS = 1900;
export const FOUNDER_PASS_CREDITS = 5;
export type TrackerStatus = "saved" | "contacted" | "replied" | "conversation_booked" | "customer" | "dismissed";
export type TrackedOpportunity = { opportunityId: string; status: TrackerStatus; notes: string; draft: string; updatedAt: string };
type Entitlement = { founderPass: boolean; credits: number; freeResearchUsed: boolean };

const memory = globalThis as typeof globalThis & { __ffProduct?: {
  entitlements: Map<string, Entitlement>;
  access: Map<string, string>;
  tracker: Map<string, TrackedOpportunity>;
} };
const local = memory.__ffProduct ??= { entitlements: new Map(), access: new Map(), tracker: new Map() };

function db() {
  const config = getSupabaseConfig();
  return config ? createClient(config.url, config.secretKey, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
}
function check(error: { message: string } | null, action: string) {
  if (error) throw new AppError("storage_failed", `${action}: ${error.message}`);
}
function requireDb() {
  const client = db();
  if (!client) throw new AppError("config_missing", "Persistent storage is required for checkout");
  return client;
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
  if (current.freeResearchUsed) return "exhausted";
  local.entitlements.set(owner, { ...current, freeResearchUsed: true });
  local.access.set(key, "free");
  return "free";
}

export async function refundFailedResearch(analysisId: string, owner: string) {
  const client = db();
  if (client) {
    const { error } = await client.rpc("refund_failed_research", { p_analysis: analysisId, p_owner: owner });
    check(error, "refund failed research");
  } else {
    const key = `${owner}:${analysisId}`;
    if (local.access.get(key) === "free") {
      local.access.delete(key);
      const current = await entitlement(owner);
      local.entitlements.set(owner, { ...current, freeResearchUsed: false });
    }
  }
}

export async function grantPurchase(owner: string, session: string, intent: string, amount: number, currency: string): Promise<boolean> {
  const client = requireDb();
  const { data, error } = await client.rpc("grant_founder_pass", { p_owner: owner, p_session: session, p_intent: intent, p_amount: amount, p_currency: currency });
  check(error, "grant purchase");
  return data === true;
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
