import { cache } from "react";
import { createClient } from "@supabase/supabase-js";
import { AppError } from "@/lib/server/app-error";
import { getSupabaseConfig } from "@/lib/server/env";

/**
 * Plans, workspaces, research allowance, the tracker and payments.
 *
 * Every limit is enforced inside a database function (migration
 * 20261221000000) under a per-owner lock, so two tabs or two devices can't
 * race past it. The in-memory twins below exist for local development and
 * tests without Supabase; the SQL functions are the source of truth and have
 * their own suite (scripts/test-migrations.sh).
 */

export const FOUNDER_PASS_CENTS = 1900;
export const FOUNDER_REFRESHES = 10;
export const EXPLORER_WORKSPACES = 1;
export const FOUNDER_WORKSPACES = 5;
export const EXPLORER_SAVES = 3;
/** Founder Pass saves are unlimited in practice; this ceiling only stops automated abuse. */
export const FOUNDER_SAVE_CEILING = 2000;
export const REFRESH_COOLDOWN_HOURS = 24;

export type TrackerStatus = "saved" | "contacted" | "replied" | "conversation_booked" | "customer" | "dismissed";
export type TrackedOpportunity = { opportunityId: string; status: TrackerStatus; notes: string; draft: string; updatedAt: string; snapshot?: Record<string, unknown> | null };
export type Entitlement = { founderPass: boolean; refreshesRemaining: number; freeResearchUsed: boolean; legacyCreditsConverted: number };
export const NO_ENTITLEMENT: Entitlement = { founderPass: false, refreshesRemaining: 0, freeResearchUsed: false, legacyCreditsConverted: 0 };

export type WorkspaceSummary = {
  id: string;
  domain: string;
  createdAt: string;
  /** Can run research and save prospects. Locked workspaces stay readable. */
  active: boolean;
  /** Counts toward the plan's workspace limit (has a non-failed analysis or used research). */
  live: boolean;
  includedRunUsed: boolean;
  lastResearchAt: string | null;
  latestAnalysisId: string | null;
  latestStatus: string | null;
  latestUrl: string | null;
  analysesCount: number;
};

export type ResearchClaim = "included" | "refresh" | "existing" | "exhausted" | "cooldown" | "locked" | "denied";

export type PaymentMode = "test" | "live";
export type CheckoutRecord = { checkoutSessionId: string; mode: PaymentMode; owner: string; analysisId: string; productId: string };
export type VerifiedPayment = { paymentId: string; mode: PaymentMode; checkoutSessionId: string; owner: string; productId: string; amountCents: number; taxCents: number; currency: string };

type MemoryWorkspace = { id: string; owner: string; domain: string; createdAt: string; includedRunUsed: boolean; lastResearchAt: string | null; analyses: string[] };
type MemoryAccess = { owner: string; source: "included" | "refresh"; refunded: boolean };
type TrackedRow = TrackedOpportunity & { owner: string; analysisId: string };

const memory = globalThis as typeof globalThis & { __ffProduct2?: {
  entitlements: Map<string, Entitlement>;
  workspaces: Map<string, MemoryWorkspace>;
  analysisWorkspace: Map<string, string>;
  access: Map<string, MemoryAccess>;
  tracker: Map<string, TrackedRow>;
  checkouts: Map<string, CheckoutRecord>;
  payments: Map<string, VerifiedPayment>;
  revokedPayments: Set<string>;
} };
const local = memory.__ffProduct2 ??= {
  entitlements: new Map(), workspaces: new Map(), analysisWorkspace: new Map(), access: new Map(), tracker: new Map(), checkouts: new Map(), payments: new Map(), revokedPayments: new Set(),
};

/** Test helper: forget all in-memory plan state. */
export function resetMemoryProductStore() {
  for (const map of Object.values(local)) map.clear();
}

function db() {
  const config = getSupabaseConfig();
  return config ? createClient(config.url, config.secretKey, { auth: { persistSession: false, autoRefreshToken: false } }) : null;
}
function check(error: { message: string } | null, action: string) {
  if (error) throw new AppError("storage_failed", `${action}: ${error.message}`);
}

/* ----------------------------------------------------------------------------
 * Entitlements and workspaces
 * ------------------------------------------------------------------------- */

/**
 * Per-request memoisation (React `cache`): the workspace layout and page read
 * the same plan, workspace list and analysis index. Scoped to one server
 * render, keyed by owner, so nothing is shared between requests or users and
 * a payment or tracker change is visible on the next request. Outside a
 * render (route handlers, tests) it does not memoise.
 */
export const entitlement = cache(async (owner: string): Promise<Entitlement> => {
  const client = db();
  if (!client) return local.entitlements.get(owner) ?? NO_ENTITLEMENT;
  const { data, error } = await client.from("founder_entitlements").select("founder_pass,refreshes_remaining,free_research_used,legacy_credits_converted").eq("owner_hash", owner).maybeSingle();
  check(error, "read entitlement");
  return {
    founderPass: data?.founder_pass === true,
    refreshesRemaining: data?.refreshes_remaining ?? 0,
    freeResearchUsed: data?.free_research_used === true,
    legacyCreditsConverted: data?.legacy_credits_converted ?? 0,
  };
});

export function workspaceLimit(founderPass: boolean): number {
  return founderPass ? FOUNDER_WORKSPACES : EXPLORER_WORKSPACES;
}

function memoryWorkspaces(owner: string): WorkspaceSummary[] {
  const founder = (local.entitlements.get(owner) ?? NO_ENTITLEMENT).founderPass;
  return [...local.workspaces.values()]
    .filter((item) => item.owner === owner)
    .sort((a, b) => a.createdAt.localeCompare(b.createdAt))
    .map((item, index) => ({
      id: item.id,
      domain: item.domain,
      createdAt: item.createdAt,
      active: index < workspaceLimit(founder),
      live: true,
      includedRunUsed: item.includedRunUsed,
      lastResearchAt: item.lastResearchAt,
      latestAnalysisId: item.analyses.at(-1) ?? null,
      latestStatus: null,
      latestUrl: null,
      analysesCount: item.analyses.length,
    }));
}

/** Memory twin of create_workspace_analysis's workspace step. Throws when the plan has no room. */
export function assignMemoryWorkspace(owner: string, domain: string, host: string, analysisId: string): void {
  const existing = [...local.workspaces.values()].find((item) => item.owner === owner && (item.domain === domain || item.domain === host));
  if (existing) {
    if (!memoryWorkspaces(owner).find((item) => item.id === existing.id)?.active) throw new AppError("workspace_locked");
    existing.analyses.push(analysisId);
    local.analysisWorkspace.set(analysisId, existing.id);
    return;
  }
  const founder = (local.entitlements.get(owner) ?? NO_ENTITLEMENT).founderPass;
  if (memoryWorkspaces(owner).length >= workspaceLimit(founder)) throw new AppError("workspace_limit");
  const id = crypto.randomUUID();
  local.workspaces.set(id, { id, owner, domain, createdAt: new Date().toISOString(), includedRunUsed: false, lastResearchAt: null, analyses: [analysisId] });
  local.analysisWorkspace.set(analysisId, id);
}

/** The owner's workspaces in plan order (the earliest stay active when over the limit). */
export const listWorkspaces = cache(async (owner: string): Promise<WorkspaceSummary[]> => {
  const client = db();
  if (!client) return memoryWorkspaces(owner);
  const { data, error } = await client.rpc("owner_workspaces", { p_owner: owner });
  check(error, "list workspaces");
  return ((data ?? []) as Array<Record<string, unknown>>).map((row) => ({
    id: String(row.workspace_id),
    domain: String(row.domain),
    createdAt: String(row.created_at),
    active: row.active === true,
    live: row.live === true,
    includedRunUsed: row.included_run_used === true,
    lastResearchAt: typeof row.last_research_at === "string" ? row.last_research_at : null,
    latestAnalysisId: typeof row.latest_analysis_id === "string" ? row.latest_analysis_id : null,
    latestStatus: typeof row.latest_status === "string" ? row.latest_status : null,
    latestUrl: typeof row.latest_url === "string" ? row.latest_url : null,
    analysesCount: Number(row.analyses_count ?? 0),
  }));
});

type OwnedAnalysis = { id: string; workspaceId: string | null; hasResearch: boolean };

/**
 * Every analysis of the owner, newest first, with its workspace and whether
 * it holds opportunities research. One small query (ids and kinds only, no
 * research payloads) that answers workspace and research-home questions which
 * used to take up to five sequential round trips. Null without Supabase.
 */
const ownerAnalyses = cache(async (owner: string): Promise<OwnedAnalysis[] | null> => {
  const client = db();
  if (!client) return null;
  const { data, error } = await client.from("analyses").select("id,workspace_id,research_runs(kind)").eq("owner_hash", owner).order("created_at", { ascending: false }).limit(500);
  check(error, "list owner analyses");
  return (data ?? []).map((row) => ({
    id: String(row.id),
    workspaceId: (row.workspace_id as string | null) ?? null,
    hasResearch: ((row.research_runs as Array<{ kind: string }> | null) ?? []).some((run) => run.kind === "opportunities"),
  }));
});

/**
 * The analysis holding the workspace's research (see research-home.ts), from
 * the owner index. Undefined without Supabase, where the caller asks the store.
 */
export async function researchHomeFromIndex(analysisId: string, owner: string): Promise<string | undefined> {
  const index = await ownerAnalyses(owner);
  if (!index) return undefined;
  const own = index.find((item) => item.id === analysisId);
  if (!own || own.hasResearch || !own.workspaceId) return analysisId;
  return index.find((item) => item.workspaceId === own.workspaceId && item.hasResearch)?.id ?? analysisId;
}

/** The workspace an owned analysis belongs to, with its plan state. */
export async function workspaceForAnalysis(analysisId: string, owner: string): Promise<WorkspaceSummary | null> {
  const client = db();
  let workspaceId: string | null;
  if (!client) {
    workspaceId = local.analysisWorkspace.get(analysisId) ?? null;
  } else {
    // Both reads are per-request memoised and run together.
    const [index, workspaces] = await Promise.all([ownerAnalyses(owner), listWorkspaces(owner)]);
    workspaceId = index?.find((item) => item.id === analysisId)?.workspaceId ?? null;
    if (!workspaceId) return null;
    return workspaces.find((item) => item.id === workspaceId) ?? null;
  }
  if (!workspaceId) return null;
  return (await listWorkspaces(owner)).find((item) => item.id === workspaceId) ?? null;
}

/**
 * The owner's analyses in the same workspace as `analysisId`, newest first
 * (including it). Each website review is a new analysis; research and the
 * tracker stay with the analysis they were made on, so callers use this to
 * find them again (see research-home.ts). Owner-scoped: another account's
 * analyses never appear. Empty when the analysis isn't the owner's.
 */
export async function workspaceAnalysisIds(analysisId: string, owner: string): Promise<string[]> {
  const client = db();
  if (!client) {
    const workspace = local.workspaces.get(local.analysisWorkspace.get(analysisId) ?? "");
    if (!workspace || workspace.owner !== owner) return [];
    return [...workspace.analyses].reverse();
  }
  const index = (await ownerAnalyses(owner)) ?? [];
  const own = index.find((item) => item.id === analysisId);
  if (!own) return [];
  if (!own.workspaceId) return [analysisId];
  return index.filter((item) => item.workspaceId === own.workspaceId).map((item) => item.id);
}

/** When the workspace's next refresh becomes possible, or null if it can refresh now. */
export function refreshAvailableAt(workspace: Pick<WorkspaceSummary, "lastResearchAt">, now = Date.now()): string | null {
  if (!workspace.lastResearchAt) return null;
  const at = Date.parse(workspace.lastResearchAt) + REFRESH_COOLDOWN_HOURS * 3_600_000;
  return Number.isFinite(at) && at > now ? new Date(at).toISOString() : null;
}

/* ----------------------------------------------------------------------------
 * Research allowance
 * ------------------------------------------------------------------------- */

/**
 * Charges research for one analysis: the workspace's included run, or (with
 * `refresh`) one pooled Founder Pass refresh, at most once per workspace per
 * 24 hours. Never charges twice for the same start.
 */
export async function claimResearch(analysisId: string, owner: string, refresh: boolean): Promise<ResearchClaim> {
  const client = db();
  if (client) {
    const { data, error } = await client.rpc("claim_workspace_research", { p_analysis: analysisId, p_owner: owner, p_refresh: refresh });
    check(error, "claim research");
    if (["included", "refresh", "existing", "exhausted", "cooldown", "locked", "denied"].includes(data)) return data as ResearchClaim;
    throw new AppError("storage_failed", "Unexpected research claim result");
  }
  const workspaceId = local.analysisWorkspace.get(analysisId);
  const workspace = workspaceId ? local.workspaces.get(workspaceId) : undefined;
  if (!workspace || workspace.owner !== owner) return "denied";
  if (!memoryWorkspaces(owner).find((item) => item.id === workspace.id)?.active) return "locked";
  const current = local.entitlements.get(owner) ?? NO_ENTITLEMENT;
  const held = local.access.get(analysisId);
  if (held && !held.refunded && !refresh) return "existing";
  const now = new Date().toISOString();
  if (!workspace.includedRunUsed && (current.founderPass || !current.freeResearchUsed)) {
    workspace.includedRunUsed = true;
    workspace.lastResearchAt = now;
    if (!current.founderPass) local.entitlements.set(owner, { ...current, freeResearchUsed: true });
    local.access.set(analysisId, { owner, source: "included", refunded: false });
    return "included";
  }
  if (!current.founderPass || current.refreshesRemaining <= 0) return "exhausted";
  if (refreshAvailableAt(workspace)) return "cooldown";
  local.entitlements.set(owner, { ...current, refreshesRemaining: current.refreshesRemaining - 1 });
  workspace.lastResearchAt = now;
  local.access.set(analysisId, { owner, source: "refresh", refunded: false });
  return "refresh";
}

/** Returns the allowance when the run it paid for failed or never (re)started. */
export async function refundResearch(analysisId: string, owner: string): Promise<void> {
  const client = db();
  if (client) {
    const { error } = await client.rpc("refund_workspace_research", { p_analysis: analysisId, p_owner: owner });
    check(error, "refund research");
    return;
  }
  const held = local.access.get(analysisId);
  if (!held || held.refunded || held.owner !== owner) return;
  held.refunded = true;
  const workspace = local.workspaces.get(local.analysisWorkspace.get(analysisId) ?? "");
  const current = local.entitlements.get(owner) ?? NO_ENTITLEMENT;
  if (held.source === "included") {
    if (workspace) { workspace.includedRunUsed = false; workspace.lastResearchAt = null; }
    if (!current.founderPass) local.entitlements.set(owner, { ...current, freeResearchUsed: false });
  } else {
    if (workspace) workspace.lastResearchAt = null;
    local.entitlements.set(owner, { ...current, refreshesRemaining: current.refreshesRemaining + 1 });
  }
}

/* ----------------------------------------------------------------------------
 * Payments
 * ------------------------------------------------------------------------- */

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
 * Grants the Founder Pass and ten refreshes for one verified payment, at most
 * once per payment and per checkout session, to the checkout's current owner
 * (which follows an anonymous checkout into the account that claimed it).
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
  const checkout = local.checkouts.get(payment.checkoutSessionId);
  if (!/^[a-f0-9]{64}$/.test(payment.owner) || payment.amountCents !== FOUNDER_PASS_CENTS || payment.currency.toLowerCase() !== "usd") return "invalid";
  if (!checkout || checkout.owner !== payment.owner || checkout.productId !== payment.productId || checkout.mode !== payment.mode) return "invalid";
  if (local.payments.has(payment.paymentId) || local.revokedPayments.has(payment.paymentId) || [...local.payments.values()].some((item) => item.checkoutSessionId === payment.checkoutSessionId)) return "duplicate";
  local.payments.set(payment.paymentId, payment);
  const current = local.entitlements.get(payment.owner) ?? NO_ENTITLEMENT;
  local.entitlements.set(payment.owner, { ...current, founderPass: true, refreshesRemaining: current.refreshesRemaining + FOUNDER_REFRESHES });
  return "granted";
}

/** Called only after Dodo confirms a full refund or lost/accepted dispute. */
export async function revokeFounderPayment(paymentId: string, mode: PaymentMode): Promise<"revoked" | "duplicate" | "unknown" | "invalid"> {
  const client = db();
  if (client) {
    const { data, error } = await client.rpc("revoke_founder_payment", { p_payment: paymentId, p_mode: mode });
    check(error, "revoke founder payment (apply payment reversal migration)");
    if (["revoked", "duplicate", "unknown", "invalid"].includes(data)) return data;
    throw new AppError("storage_failed", "Unexpected payment reversal result");
  }
  const payment = local.payments.get(paymentId);
  if (local.revokedPayments.has(paymentId)) return "duplicate";
  if (!payment || payment.mode !== mode) return "unknown";
  local.payments.delete(paymentId);
  local.revokedPayments.add(paymentId);
  const current = local.entitlements.get(payment.owner) ?? NO_ENTITLEMENT;
  const stillPaid = [...local.payments.values()].some((item) => item.owner === payment.owner);
  local.entitlements.set(payment.owner, { ...current, founderPass: stillPaid, refreshesRemaining: stillPaid ? Math.max(0, current.refreshesRemaining - FOUNDER_REFRESHES) : 0 });
  return "revoked";
}

/* ----------------------------------------------------------------------------
 * Tracker
 * ------------------------------------------------------------------------- */

export async function listTracked(analysisId: string, owner: string): Promise<TrackedOpportunity[]> {
  const client = db();
  if (!client) return [...local.tracker.values()].filter((row) => row.owner === owner && row.analysisId === analysisId).map((row) => ({ opportunityId: row.opportunityId, status: row.status, notes: row.notes, draft: row.draft, updatedAt: row.updatedAt, snapshot: row.snapshot ?? null }));
  const { data, error } = await client.from("saved_opportunities").select("opportunity_id,status,notes,draft,updated_at,snapshot").eq("analysis_id", analysisId).eq("owner_hash", owner).order("updated_at", { ascending: false });
  check(error, "list tracked opportunities");
  return (data ?? []).map((row) => ({ opportunityId: row.opportunity_id, status: row.status as TrackerStatus, notes: row.notes, draft: row.draft, updatedAt: row.updated_at, snapshot: (row.snapshot as Record<string, unknown> | null) ?? null }));
}

const LIMIT_MESSAGE = "Explorer can save three prospects. Founder Pass makes saved prospects unlimited.";

/**
 * Saves or updates a tracked prospect. `snapshot` is built by the server from
 * the stored research result (never from the request), so a saved prospect
 * survives a later refresh.
 */
export async function saveTracked(analysisId: string, owner: string, row: Omit<TrackedOpportunity, "updatedAt" | "snapshot">, snapshot: Record<string, unknown> | null = null): Promise<TrackedOpportunity> {
  const updatedAt = new Date().toISOString();
  const client = db();
  if (!client) {
    const key = `${owner}:${analysisId}:${row.opportunityId}`;
    const existing = local.tracker.get(key);
    const workspace = local.workspaces.get(local.analysisWorkspace.get(analysisId) ?? "");
    if (workspace && !memoryWorkspaces(owner).find((item) => item.id === workspace.id)?.active) throw new AppError("workspace_locked");
    const founder = (local.entitlements.get(owner) ?? NO_ENTITLEMENT).founderPass;
    const active = [...local.tracker.values()].filter((item) => item.owner === owner && item.status !== "dismissed").length;
    if ((!existing || existing.status === "dismissed") && row.status !== "dismissed" && active >= (founder ? FOUNDER_SAVE_CEILING : EXPLORER_SAVES)) {
      throw new AppError("upgrade_required", founder ? "You've reached the saved-prospect ceiling." : LIMIT_MESSAGE);
    }
    const saved = { ...row, updatedAt, snapshot: snapshot ?? existing?.snapshot ?? null };
    local.tracker.set(key, { ...saved, owner, analysisId });
    return saved;
  }
  const { data, error } = await client.rpc("save_tracked_prospect", { p_analysis: analysisId, p_owner: owner, p_id: row.opportunityId, p_status: row.status, p_notes: row.notes, p_draft: row.draft, p_snapshot: snapshot });
  check(error, "save tracked opportunity");
  if (data === "limit") throw new AppError("upgrade_required", LIMIT_MESSAGE);
  if (data === "locked") throw new AppError("workspace_locked");
  if (data !== "saved") throw new AppError("forbidden", "Could not save this prospect");
  return { ...row, updatedAt, snapshot };
}

/** Explorer's tracker slots in use: active (not dismissed) saves across the owner's workspaces. */
export async function countActiveTracked(owner: string): Promise<number> {
  const client = db();
  if (!client) return [...local.tracker.values()].filter((row) => row.owner === owner && row.status !== "dismissed").length;
  const { count, error } = await client.from("saved_opportunities").select("opportunity_id", { count: "exact", head: true }).eq("owner_hash", owner).neq("status", "dismissed");
  check(error, "count tracked opportunities");
  return count ?? 0;
}

/** Test helper: set an in-memory entitlement directly. */
export function setMemoryEntitlement(owner: string, value: Partial<Entitlement>) {
  local.entitlements.set(owner, { ...(local.entitlements.get(owner) ?? NO_ENTITLEMENT), ...value });
}
