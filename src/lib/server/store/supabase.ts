import { createClient, type SupabaseClient } from "@supabase/supabase-js";
import { isErrorCode, type StageError } from "@/lib/analysis/errors";
import { IMPLEMENTED_STAGE_IDS, STAGE_IDS, type AnalysisStatus, type StageId, type StoredStageStatus } from "@/lib/analysis/stages";
import type { AnalysisRecord, StageRecord } from "@/lib/analysis/types";
import {
  customerInsightsSchema,
  productProfileSchema,
  websiteAssessmentSchema,
  type CustomerInsights,
  type LlmUsage,
  type WebsiteAssessment,
} from "@/lib/intelligence/schema";
import { coverageSchema, type Coverage } from "@/lib/intelligence/coverage";
import { heroSchema } from "@/lib/intelligence/hero";
import { founderContextSchema, type FounderContext } from "@/lib/intelligence/opportunities";
import { RESEARCH_STEPS, type ResearchStatus, type ResearchStep } from "@/lib/intelligence/prospects";
import { workspaceDomain } from "@/lib/workspace/domain";
import { AppError } from "@/lib/server/app-error";
import type { SupabaseConfig } from "@/lib/server/env";
import type { ExtractedSource, PageType } from "@/lib/server/extraction/website";
import type {
  AnalysisStore,
  CreateAnalysisInput,
  RateLimitResult,
  ResearchKind,
  ResearchRun,
  ResearchUpdate,
  SavedProfile,
  StoredIntelligence,
} from "@/lib/server/store/types";

/**
 * Supabase-backed store. Uses the secret key (service_role), so it must only
 * ever run on the server; RLS with no policies blocks every other role.
 * Ownership is enforced here by filtering on owner_hash.
 */

type AnalysisRow = {
  id: string;
  submitted_url: string;
  normalized_url: string;
  domain: string;
  status: AnalysisStatus;
  current_stage: StageId | null;
  error: unknown;
  created_at: string;
  updated_at: string;
  completed_at: string | null;
  analysis_stages: Array<{
    stage: StageId;
    status: StoredStageStatus;
    attempts: number;
    started_at: string | null;
    completed_at: string | null;
    lease_expires_at: string | null;
    error: unknown;
  }>;
};

type SourceRow = {
  source_key: string;
  url: string;
  page_type: PageType;
  title: string | null;
  description: string | null;
  headings: unknown;
  content: string;
  truncated: boolean;
  status_code: number | null;
  screenshot_url: string | null;
  extracted_at: string;
  hero?: unknown;
};

function toStageError(value: unknown): StageError | null {
  if (!value || typeof value !== "object") return null;
  const record = value as Record<string, unknown>;
  if (!isErrorCode(record.code)) return null;
  return {
    code: record.code,
    message: typeof record.message === "string" ? record.message : "",
    retryable: record.retryable === true,
  };
}

function fail(operation: string, error: { message: string } | null): never {
  if (operation === "create_analysis" && error) {
    if (/workspace_limit/.test(error.message)) throw new AppError("workspace_limit");
    if (error.message.includes("workspace_locked")) throw new AppError("workspace_locked");
    if (error.message.includes("owner_claimed")) throw new AppError("auth_required", "anonymous owner already claimed");
    if (error.message.includes("invalid_workspace")) throw new AppError("invalid_url", "That address doesn't have a usable domain.");
  }
  throw new AppError("storage_failed", `${operation}: ${error?.message ?? "unknown error"}`);
}

const WEBSITE_MIGRATION = "20261213000000_website_assessment.sql";
const RESEARCH_MIGRATION = "20261214000000_research.sql";
const OPPORTUNITY_MIGRATION = "20261215000000_opportunity_research.sql";
const SPEND_MIGRATION = "20261216000000_research_spend_ledger.sql";

/**
 * True when a column, table or function from a newer migration isn't there
 * yet (Postgres 42703/42P01/42883, PostgREST PGRST202/204/205).
 */
export function isMissingSchema(error: { code?: string; message?: string } | null, name: string): boolean {
  return Boolean(
    error &&
      ["42703", "42P01", "42883", "PGRST202", "PGRST204", "PGRST205"].includes(error.code ?? "") &&
      (error.message ?? "").includes(name),
  );
}

/**
 * True when the website_assessment column hasn't been added yet (Postgres
 * 42703 on select, PostgREST PGRST204 on write).
 */
export function isMissingWebsiteColumn(error: { code?: string; message?: string } | null): boolean {
  return Boolean(error && (error.code === "42703" || error.code === "PGRST204") && error.message?.includes("website_assessment"));
}

export class SupabaseAnalysisStore implements AnalysisStore {
  readonly kind = "supabase" as const;
  private readonly db: SupabaseClient;

  constructor(config: SupabaseConfig) {
    this.db = createClient(config.url, config.secretKey, {
      auth: { persistSession: false, autoRefreshToken: false, detectSessionInUrl: false },
      global: { fetch: (input, init) => fetch(input, { ...init, cache: "no-store", signal: init?.signal ?? AbortSignal.timeout(10_000) }) },
    });
  }

  async createOrReuse(input: CreateAnalysisInput) {
    const { data, error } = await this.db.rpc("create_workspace_analysis", {
      p_owner_hash: input.ownerHash,
      p_submitted_url: input.submittedUrl,
      p_normalized_url: input.normalizedUrl,
      p_domain: input.domain,
      p_workspace_domain: workspaceDomain(input.domain).workspace,
      p_host: workspaceDomain(input.domain).host,
      p_dedupe_seconds: input.dedupeWindowSeconds,
      p_stages: IMPLEMENTED_STAGE_IDS,
    });
    if (error) fail("create_analysis", error);
    const row = (Array.isArray(data) ? data[0] : data) as { analysis_id?: string; reused?: boolean } | null;
    if (!row?.analysis_id) fail("create_analysis", { message: "no row returned" });
    return { id: row.analysis_id, reused: row.reused === true };
  }

  async getForOwner(id: string, ownerHash: string): Promise<AnalysisRecord | null> {
    const { data, error } = await this.db
      .from("analyses")
      .select(
        "id, submitted_url, normalized_url, domain, status, current_stage, error, created_at, updated_at, completed_at, analysis_stages (stage, status, attempts, started_at, completed_at, lease_expires_at, error)",
      )
      .eq("id", id)
      .eq("owner_hash", ownerHash)
      .maybeSingle<AnalysisRow>();
    if (error) fail("get analysis", error);
    if (!data) return null;

    const stages: StageRecord[] = data.analysis_stages
      .filter((stage) => (STAGE_IDS as readonly string[]).includes(stage.stage))
      .map((stage) => ({
        stage: stage.stage,
        status: stage.status,
        attempts: stage.attempts,
        startedAt: stage.started_at,
        completedAt: stage.completed_at,
        leaseExpiresAt: stage.lease_expires_at,
        error: toStageError(stage.error),
      }));

    return {
      id: data.id,
      submittedUrl: data.submitted_url,
      normalizedUrl: data.normalized_url,
      domain: data.domain,
      status: data.status,
      currentStage: data.current_stage,
      createdAt: data.created_at,
      updatedAt: data.updated_at,
      completedAt: data.completed_at,
      error: toStageError(data.error),
      stages,
    };
  }

  async claimStage(id: string, stage: StageId, leaseSeconds: number, maxAttempts: number) {
    const { data, error } = await this.db.rpc("claim_analysis_stage", {
      p_analysis_id: id,
      p_stage: stage,
      p_lease_seconds: leaseSeconds,
      p_max_attempts: maxAttempts,
    });
    if (error) fail("claim_analysis_stage", error);
    return typeof data === "number" ? data : null;
  }

  async finishStage(
    id: string,
    stage: StageId,
    attempt: number,
    outcome: { error: StageError | null; nextStage: StageId | null },
  ) {
    const { data, error } = await this.db.rpc("finish_analysis_stage", {
      p_analysis_id: id,
      p_stage: stage,
      p_attempt: attempt,
      p_error: outcome.error,
      p_next_stage: outcome.nextStage,
    });
    if (error) fail("finish_analysis_stage", error);
    return data === true;
  }

  async retryStage(id: string, stage: StageId, maxAttempts: number) {
    const { data, error } = await this.db.rpc("retry_analysis_stage", {
      p_analysis_id: id,
      p_stage: stage,
      p_max_attempts: maxAttempts,
    });
    if (error) fail("retry_analysis_stage", error);
    return data === true;
  }

  async saveSources(id: string, sources: ExtractedSource[], coverage?: Coverage) {
    const { error } = await this.db.from("website_sources").upsert(
      sources.map((source) => ({
        analysis_id: id,
        source_key: source.key,
        url: source.url,
        page_type: source.pageType,
        title: source.title?.slice(0, 1000) ?? null,
        description: source.description?.slice(0, 2000) ?? null,
        headings: source.headings,
        content: source.content,
        truncated: source.truncated,
        status_code: source.statusCode,
        screenshot_url: source.screenshotUrl,
        extracted_at: source.extractedAt,
        hero: source.hero ?? null,
      })),
      { onConflict: "analysis_id,source_key" },
    );
    if (isMissingSchema(error, "hero") || /page_type_check/.test(error?.message ?? "")) {
      fail("save sources", { message: `schema is out of date; apply supabase/migrations/${RESEARCH_MIGRATION}` });
    }
    if (error) fail("save sources", error);
    if (coverage) {
      const update = await this.db.from("analyses").update({ coverage }).eq("id", id);
      if (isMissingSchema(update.error, "coverage")) {
        fail("save coverage", { message: `coverage column missing; apply supabase/migrations/${RESEARCH_MIGRATION}` });
      }
      if (update.error) fail("save coverage", update.error);
    }
  }

  async getCoverage(id: string): Promise<Coverage | null> {
    const { data, error } = await this.db.from("analyses").select("coverage").eq("id", id).maybeSingle<{ coverage: unknown }>();
    if (isMissingSchema(error, "coverage")) return null;
    if (error) fail("get coverage", error);
    const parsed = coverageSchema.safeParse(data?.coverage);
    return parsed.success ? parsed.data : null;
  }

  async getSources(id: string): Promise<ExtractedSource[]> {
    const columns = "source_key, url, page_type, title, description, headings, content, truncated, status_code, screenshot_url, extracted_at";
    const select = (withHero: boolean) =>
      this.db
        .from("website_sources")
        .select(withHero ? `${columns}, hero` : columns)
        .eq("analysis_id", id)
        .order("source_key")
        .returns<SourceRow[]>();
    let { data, error } = await select(true);
    if (isMissingSchema(error, "hero")) {
      // Before the research migration, existing analyses stay readable.
      console.error(`[store] website_sources.hero missing; apply supabase/migrations/${RESEARCH_MIGRATION}`);
      ({ data, error } = await select(false));
    }
    if (error) fail("get sources", error);
    const rows = [...(data ?? [])].sort((a, b) => Number(a.source_key.slice(1)) - Number(b.source_key.slice(1)));
    return rows.map((row) => ({
      key: row.source_key,
      url: row.url,
      pageType: row.page_type,
      title: row.title,
      description: row.description,
      headings: Array.isArray(row.headings) ? row.headings.filter((h): h is string => typeof h === "string") : [],
      content: row.content,
      truncated: row.truncated,
      statusCode: row.status_code,
      screenshotUrl: row.screenshot_url,
      extractedAt: row.extracted_at,
      hero: row.hero ? (heroSchema.safeParse(row.hero).data ?? null) : null,
    }));
  }

  async saveProfile(id: string, data: SavedProfile) {
    const { error } = await this.db.from("product_profiles").upsert(
      {
        analysis_id: id,
        schema_version: data.schemaVersion,
        model: data.usage.model,
        profile: data.profile,
        website_assessment: data.website,
        profile_usage: data.usage,
        updated_at: new Date().toISOString(),
      },
      { onConflict: "analysis_id" },
    );
    if (isMissingWebsiteColumn(error)) {
      // Fail loudly rather than silently dropping the website review.
      fail("save profile", { message: `website_assessment column missing; apply supabase/migrations/${WEBSITE_MIGRATION}` });
    }
    if (error) fail("save profile", error);
  }

  async saveCustomers(id: string, data: { customers: CustomerInsights; usage: LlmUsage }) {
    const { error, count } = await this.db
      .from("product_profiles")
      .update(
        {
          customer_insights: data.customers,
          customers_model: data.usage.model,
          customers_usage: data.usage,
          updated_at: new Date().toISOString(),
        },
        { count: "exact" },
      )
      .eq("analysis_id", id);
    if (error) fail("save customers", error);
    if (count === 0) fail("save customers", { message: "no product profile row" });
  }

  async getIntelligence(id: string): Promise<StoredIntelligence> {
    type Row = { profile: unknown; customer_insights: unknown; website_assessment?: unknown };
    const select = (columns: string) =>
      this.db.from("product_profiles").select(columns).eq("analysis_id", id).maybeSingle<Row>();

    let { data, error } = await select("profile, customer_insights, website_assessment");
    if (isMissingWebsiteColumn(error)) {
      // Before the migration is applied, existing analyses stay readable.
      console.error(`[store] website_assessment column missing; apply supabase/migrations/${WEBSITE_MIGRATION}`);
      ({ data, error } = await select("profile, customer_insights"));
    }
    if (error) fail("get intelligence", error);
    return parseIntelligence(data);
  }

  async getFounderContext(analysisId: string): Promise<FounderContext | null> {
    const { data, error } = await this.db.from("analyses").select("founder_context").eq("id", analysisId).maybeSingle<{ founder_context: unknown }>();
    if (isMissingSchema(error, "founder_context")) return null;
    if (error) fail("get founder context", error);
    const parsed = founderContextSchema.safeParse(data?.founder_context);
    return parsed.success ? parsed.data : null;
  }

  async saveFounderContext(analysisId: string, context: FounderContext) {
    const value = { ...founderContextSchema.parse(context), updatedAt: new Date().toISOString() };
    const { error } = await this.db.from("analyses").update({ founder_context: value }).eq("id", analysisId);
    if (isMissingSchema(error, "founder_context")) {
      fail("save founder context", { message: `founder_context column missing; apply supabase/migrations/${OPPORTUNITY_MIGRATION}` });
    }
    if (error) fail("save founder context", error);
  }

  async getResearch(analysisId: string, kind: ResearchKind): Promise<ResearchRun | null> {
    const columns = "analysis_id, kind, status, step, step_attempts, lease_expires_at, state, result, error, created_at, updated_at";
    const query = (select: string) =>
      this.db
        .from("research_runs")
        .select(select)
        .eq("analysis_id", analysisId)
        .eq("kind", kind)
        .maybeSingle<{
        analysis_id: string;
        kind: ResearchKind;
        status: ResearchStatus;
        step: ResearchStep;
        step_attempts: number;
        lease_expires_at: string | null;
        state: unknown;
        result: unknown;
        error: unknown;
        created_at: string;
        updated_at: string;
        run_id?: string | null;
      }>();
    let { data, error } = await query(`${columns}, run_id`);
    // Before the spend-ledger migration: still readable, but paid research refuses to start (runId null).
    if (isMissingSchema(error, "run_id")) ({ data, error } = await query(columns));
    if (isMissingSchema(error, "research_runs")) return null;
    if (error) fail("get research", error);
    if (!data) return null;
    return {
      analysisId: data.analysis_id,
      kind: data.kind,
      status: data.status,
      step: (RESEARCH_STEPS as readonly string[]).includes(data.step) ? data.step : "plan",
      stepAttempts: data.step_attempts,
      leaseExpiresAt: data.lease_expires_at,
      state: data.state && typeof data.state === "object" ? (data.state as Record<string, unknown>) : {},
      result: data.result,
      error: toStageError(data.error),
      createdAt: data.created_at,
      updatedAt: data.updated_at,
      runId: data.run_id ?? null,
    };
  }

  async reserveRunSpend(runId: string, kind: string, cap: number): Promise<boolean> {
    if (cap <= 0) return false;
    const { data, error } = await this.db.rpc("reserve_research_spend", { p_run_id: runId, p_kind: kind, p_cap: cap });
    if (isMissingSchema(error, "reserve_research_spend")) {
      fail("reserve research spend", { message: `spend ledger missing; apply supabase/migrations/${SPEND_MIGRATION}` });
    }
    if (error) fail("reserve_research_spend", error);
    return data === true;
  }

  async reserveRunBudget(runId: string, microUsd: number, capMicroUsd: number): Promise<boolean> {
    const { data, error } = await this.db.rpc("reserve_research_budget", { p_run_id: runId, p_cost: microUsd, p_cap: capMicroUsd });
    if (error) fail("reserve_research_budget (apply the product completion migration)", error);
    return data === true;
  }

  async startResearch(analysisId: string, kind: ResearchKind) {
    const { data, error } = await this.db.rpc("start_research_run", { p_analysis_id: analysisId, p_kind: kind });
    if (isMissingSchema(error, "start_research_run")) {
      fail("start research", { message: `research tables missing; apply supabase/migrations/${RESEARCH_MIGRATION}` });
    }
    if (error) fail("start_research_run", error);
    return data === true;
  }

  async restartResearch(analysisId: string, kind: ResearchKind) {
    const { data, error } = await this.db.rpc("restart_research_run", { p_analysis_id: analysisId, p_kind: kind });
    if (error) fail("restart_research_run", error);
    return data === true;
  }

  async claimResearch(analysisId: string, kind: ResearchKind, leaseSeconds: number, maxAttempts: number) {
    const { data, error } = await this.db.rpc("claim_research_step", {
      p_analysis_id: analysisId,
      p_kind: kind,
      p_lease_seconds: leaseSeconds,
      p_max_attempts: maxAttempts,
    });
    if (error) fail("claim_research_step", error);
    return typeof data === "string" ? data : null;
  }

  async saveResearch(analysisId: string, kind: ResearchKind, token: string, update: ResearchUpdate) {
    const { data, error } = await this.db.rpc("save_research_step", {
      p_analysis_id: analysisId,
      p_kind: kind,
      p_token: token,
      p_status: update.status,
      p_step: update.step,
      p_state: update.state,
      p_result: update.result ?? null,
      p_result_version: update.resultVersion,
      p_error: update.error,
      p_reset_attempts: update.resetAttempts,
    });
    if (error) fail("save_research_step", error);
    return data === true;
  }

  async checkpointResearch(analysisId: string, kind: ResearchKind, token: string, state: Record<string, unknown>) {
    // Same guard as save_research_step: only the current, unexpired lease holder writes.
    const { data, error } = await this.db
      .from("research_runs")
      .update({ state, updated_at: new Date().toISOString() })
      .eq("analysis_id", analysisId)
      .eq("kind", kind)
      .eq("status", "running")
      .eq("lease_token", token)
      .gt("lease_expires_at", new Date().toISOString())
      .select("analysis_id");
    if (error) {
      console.error("[store] research checkpoint failed", error.code);
      return false;
    }
    return (data?.length ?? 0) > 0;
  }

  async getCached(key: string): Promise<unknown | null> {
    const { data, error } = await this.db
      .from("research_cache")
      .select("value")
      .eq("key", key)
      .gt("expires_at", new Date().toISOString())
      .maybeSingle<{ value: unknown }>();
    // The cache is an optimisation: a failed read is a miss.
    if (error) {
      if (!isMissingSchema(error, "research_cache")) console.error("[store] research cache read failed", error.code);
      return null;
    }
    return data?.value ?? null;
  }

  async putCached(key: string, value: unknown, ttlSeconds: number) {
    if (ttlSeconds <= 0) return;
    const { error } = await this.db
      .from("research_cache")
      .upsert({ key, value, expires_at: new Date(Date.now() + ttlSeconds * 1000).toISOString() }, { onConflict: "key" });
    if (error && !isMissingSchema(error, "research_cache")) console.error("[store] research cache write failed", error.code);
    // Expired entries (cached public pages and search results) are deleted, not
    // just ignored, so the retention stated in the privacy policy holds.
    // Opportunistic: about one write in twenty sweeps, which keeps it cheap.
    if (Math.random() < 0.05) {
      const sweep = await this.db.from("research_cache").delete().lt("expires_at", new Date().toISOString());
      if (sweep.error && !isMissingSchema(sweep.error, "research_cache")) console.error("[store] research cache sweep failed", sweep.error.code);
    }
  }

  async consumeRateLimit(key: string, windowSeconds: number, limit: number): Promise<RateLimitResult> {
    const { data, error } = await this.db.rpc("consume_rate_limit", {
      p_key: key,
      p_window_seconds: windowSeconds,
      p_limit: limit,
    });
    if (error) fail("consume_rate_limit", error);
    const row = (Array.isArray(data) ? data[0] : data) as { allowed?: boolean; retry_after_seconds?: number } | null;
    return { allowed: row?.allowed === true, retryAfterSeconds: row?.retry_after_seconds ?? 60 };
  }
}

/** Text that starts mid-sentence: left behind by a splitter bug fixed on 2026-12-13. */
const FRAGMENT = /^\s*['"’”,;:)\]]/;

/**
 * Reviews stored before that fix can hold fragments such as "' section
 * highlighting…". Show the intact fields instead: a fragment problem is
 * hidden, and a fragment suggestion falls back to the fix's title.
 */
export function repairFragments(website: WebsiteAssessment): WebsiteAssessment {
  return {
    ...website,
    fixes: website.fixes.map((fix) => ({
      ...fix,
      problem: FRAGMENT.test(fix.problem) ? "" : fix.problem,
      suggestion: FRAGMENT.test(fix.suggestion) ? `${fix.title.replace(/[.\s]+$/, "")}.` : fix.suggestion,
      whyItMatters: FRAGMENT.test(fix.whyItMatters) ? "" : fix.whyItMatters,
    })),
  };
}

/**
 * Re-validates stored JSON on read: a document is only rendered if it still
 * matches the current schema (which accepts every earlier version's shape).
 */
export function parseIntelligence(
  row: { profile: unknown; customer_insights: unknown; website_assessment?: unknown } | null,
): StoredIntelligence {
  if (!row) return { profile: null, website: null, customers: null };
  const profile = productProfileSchema.safeParse(row.profile);
  const website = websiteAssessmentSchema.safeParse(row.website_assessment);
  const customers = customerInsightsSchema.safeParse(row.customer_insights);
  return {
    profile: profile.success ? profile.data : null,
    website: website.success ? repairFragments(website.data) : null,
    customers: customers.success ? customers.data : null,
  };
}
