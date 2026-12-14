import { randomUUID } from "node:crypto";
import type { FounderContext } from "@/lib/intelligence/opportunities";
import { assignMemoryWorkspace } from "@/lib/server/product-store";
import { workspaceDomain } from "@/lib/workspace/domain";
import type { StageError } from "@/lib/analysis/errors";
import type { StageId } from "@/lib/analysis/stages";
import { canClaim, canRetry, deriveAnalysisState, initialStageRecords } from "@/lib/analysis/state";
import type { AnalysisRecord } from "@/lib/analysis/types";
import type { Coverage } from "@/lib/intelligence/coverage";
import type { CustomerInsights } from "@/lib/intelligence/schema";
import type { ExtractedSource } from "@/lib/server/extraction/website";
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
 * In-process store with the same semantics as the Supabase one. Used by tests
 * and, only outside production, when Supabase isn't configured. Data is lost
 * when the dev server restarts and is not shared between instances, and the
 * UI says so.
 */

type Entry = {
  ownerHash: string;
  record: AnalysisRecord;
  sources: ExtractedSource[];
  coverage: Coverage | null;
  intelligence: StoredIntelligence;
  research: Map<ResearchKind, ResearchRun & { leaseToken: string | null }>;
  founder: FounderContext | null;
};

export class MemoryAnalysisStore implements AnalysisStore {
  readonly kind = "memory" as const;
  private readonly analyses = new Map<string, Entry>();
  private readonly counters = new Map<string, number>();
  private readonly spend = new Map<string, number>();
  /** Run ids that can still reserve spend (mirrors the ledger's foreign key). */
  private readonly liveRunIds = new Set<string>();
  private readonly cache = new Map<string, { value: unknown; expiresAt: number }>();

  constructor(private readonly now: () => Date = () => new Date()) {}

  async createOrReuse(input: CreateAnalysisInput) {
    const cutoff = this.now().getTime() - input.dedupeWindowSeconds * 1000;
    const existing = [...this.analyses.values()]
      .filter(
        (entry) =>
          entry.ownerHash === input.ownerHash &&
          entry.record.normalizedUrl === input.normalizedUrl &&
          entry.record.status !== "failed" &&
          new Date(entry.record.createdAt).getTime() > cutoff,
      )
      .sort((a, b) => b.record.createdAt.localeCompare(a.record.createdAt))[0];
    if (existing) return { id: existing.record.id, reused: true };

    const id = randomUUID();
    // Same workspace rules as create_workspace_analysis (memory twin for local development).
    const workspace = workspaceDomain(input.domain);
    assignMemoryWorkspace(input.ownerHash, workspace.workspace, workspace.host, id);
    const timestamp = this.now().toISOString();
    this.analyses.set(id, {
      ownerHash: input.ownerHash,
      record: {
        id,
        submittedUrl: input.submittedUrl,
        normalizedUrl: input.normalizedUrl,
        domain: input.domain,
        status: "queued",
        currentStage: "read_website",
        createdAt: timestamp,
        updatedAt: timestamp,
        completedAt: null,
        error: null,
        stages: initialStageRecords(),
      },
      sources: [],
      coverage: null,
      intelligence: { profile: null, website: null, customers: null },
      research: new Map(),
      founder: null,
    });
    return { id, reused: false };
  }

  async getForOwner(id: string, ownerHash: string) {
    const entry = this.analyses.get(id);
    if (!entry || entry.ownerHash !== ownerHash) return null;
    return structuredClone(entry.record);
  }

  private entry(id: string): Entry {
    const entry = this.analyses.get(id);
    if (!entry) throw new Error(`Unknown analysis ${id}`);
    return entry;
  }

  private sync(entry: Entry): void {
    const derived = deriveAnalysisState(entry.record.stages);
    entry.record.status = derived.status;
    entry.record.currentStage = derived.currentStage;
    entry.record.error = derived.error;
    entry.record.updatedAt = this.now().toISOString();
    if (derived.status === "completed" && !entry.record.completedAt) entry.record.completedAt = entry.record.updatedAt;
  }

  async claimStage(id: string, stage: StageId, leaseSeconds: number, maxAttempts: number) {
    const entry = this.entry(id);
    const record = entry.record.stages.find((item) => item.stage === stage);
    if (!record || record.attempts >= maxAttempts || !canClaim(record, this.now())) return null;
    const now = this.now();
    record.status = "running";
    record.attempts += 1;
    record.startedAt = now.toISOString();
    record.completedAt = null;
    record.error = null;
    record.leaseExpiresAt = new Date(now.getTime() + leaseSeconds * 1000).toISOString();
    this.sync(entry);
    return record.attempts;
  }

  async finishStage(
    id: string,
    stage: StageId,
    attempt: number,
    outcome: { error: StageError | null; nextStage: StageId | null },
  ) {
    const entry = this.entry(id);
    const record = entry.record.stages.find((item) => item.stage === stage);
    if (!record || record.status !== "running" || record.attempts !== attempt) return false;
    record.status = outcome.error ? "failed" : "completed";
    record.completedAt = outcome.error ? null : this.now().toISOString();
    record.error = outcome.error;
    record.leaseExpiresAt = null;
    this.sync(entry);
    return true;
  }

  async retryStage(id: string, stage: StageId, maxAttempts: number) {
    const entry = this.entry(id);
    const record = entry.record.stages.find((item) => item.stage === stage);
    if (!record || record.attempts >= maxAttempts || !canRetry(record)) return false;
    record.status = "pending";
    record.error = null;
    record.leaseExpiresAt = null;
    this.sync(entry);
    return true;
  }

  async saveSources(id: string, sources: ExtractedSource[], coverage?: Coverage) {
    this.entry(id).sources = structuredClone(sources);
    if (coverage) this.entry(id).coverage = structuredClone(coverage);
  }

  async getCoverage(id: string) {
    return structuredClone(this.entry(id).coverage);
  }

  async getFounderContext(analysisId: string) {
    return structuredClone(this.entry(analysisId).founder);
  }

  async saveFounderContext(analysisId: string, context: FounderContext) {
    this.entry(analysisId).founder = structuredClone({ ...context, updatedAt: this.now().toISOString() });
  }

  async getResearch(analysisId: string, kind: ResearchKind): Promise<ResearchRun | null> {
    const run = this.entry(analysisId).research.get(kind);
    if (!run) return null;
    const { leaseToken: _token, ...rest } = run;
    void _token;
    return structuredClone(rest);
  }

  async restartResearch(analysisId: string, kind: ResearchKind) {
    const existing = this.entry(analysisId).research.get(kind);
    if (!existing || (existing.status !== "failed" && existing.status !== "completed")) return false;
    return this.startResearch(analysisId, kind, true);
  }

  async startResearch(analysisId: string, kind: ResearchKind, restart = false) {
    const entry = this.entry(analysisId);
    const existing = entry.research.get(kind);
    if (existing && existing.status !== "failed" && !restart) return false;
    const now = this.now().toISOString();
    // As the SQL functions: a re-run keeps the last completed result (or the one it was restarted from) as `previous`.
    const kept = existing?.status === "completed" && existing.result ? existing.result : (existing?.state as { previous?: unknown } | undefined)?.previous;
    // A restart gets a new budget; the failed attempt's id can no longer reserve.
    if (existing?.runId) this.liveRunIds.delete(existing.runId);
    const runId = randomUUID();
    this.liveRunIds.add(runId);
    entry.research.set(kind, {
      analysisId,
      kind,
      status: "queued",
      step: "plan",
      stepAttempts: 0,
      leaseExpiresAt: null,
      leaseToken: null,
      state: kept ? { previous: structuredClone(kept) } : {},
      result: null,
      error: null,
      createdAt: existing?.createdAt ?? now,
      updatedAt: now,
      runId,
    });
    return true;
  }

  async claimResearch(analysisId: string, kind: ResearchKind, leaseSeconds: number, maxAttempts: number) {
    const run = this.entry(analysisId).research.get(kind);
    if (!run || (run.status !== "queued" && run.status !== "running")) return null;
    const now = this.now();
    if (run.leaseExpiresAt && new Date(run.leaseExpiresAt).getTime() > now.getTime()) return null;
    if (run.stepAttempts >= maxAttempts) {
      Object.assign(run, {
        status: "failed",
        leaseToken: null,
        leaseExpiresAt: null,
        updatedAt: now.toISOString(),
        error: { code: "internal", message: "Research step kept failing.", retryable: true },
      });
      return null;
    }
    const token = randomUUID();
    Object.assign(run, {
      status: "running",
      stepAttempts: run.stepAttempts + 1,
      leaseToken: token,
      leaseExpiresAt: new Date(now.getTime() + leaseSeconds * 1000).toISOString(),
      updatedAt: now.toISOString(),
    });
    return token;
  }

  async saveResearch(analysisId: string, kind: ResearchKind, token: string, update: ResearchUpdate) {
    const run = this.entry(analysisId).research.get(kind);
    if (!run || run.status !== "running" || run.leaseToken !== token || !run.leaseExpiresAt || new Date(run.leaseExpiresAt).getTime() <= this.now().getTime()) return false;
    Object.assign(run, {
      status: update.status,
      step: update.step,
      state: structuredClone(update.state),
      result: structuredClone(update.result),
      error: update.error,
      stepAttempts: update.resetAttempts ? 0 : run.stepAttempts,
      leaseToken: null,
      leaseExpiresAt: null,
      updatedAt: this.now().toISOString(),
    });
    return true;
  }

  async checkpointResearch(analysisId: string, kind: ResearchKind, token: string, state: Record<string, unknown>) {
    const run = this.entry(analysisId).research.get(kind);
    if (!run || run.status !== "running" || run.leaseToken !== token || !run.leaseExpiresAt || new Date(run.leaseExpiresAt).getTime() <= this.now().getTime()) return false;
    run.state = structuredClone(state);
    run.updatedAt = this.now().toISOString();
    return true;
  }

  async getCached(key: string) {
    const hit = this.cache.get(key);
    if (!hit || hit.expiresAt <= this.now().getTime()) return null;
    return structuredClone(hit.value);
  }

  async putCached(key: string, value: unknown, ttlSeconds: number) {
    if (ttlSeconds <= 0) return;
    this.cache.set(key, { value: structuredClone(value), expiresAt: this.now().getTime() + ttlSeconds * 1000 });
  }

  async getSources(id: string) {
    return structuredClone(this.entry(id).sources);
  }

  async saveProfile(id: string, data: SavedProfile) {
    this.entry(id).intelligence.profile = structuredClone(data.profile);
    this.entry(id).intelligence.website = structuredClone(data.website);
  }

  /** Test and QA helper: stores intelligence exactly as given, like a row written by an older version. */
  async seedIntelligence(id: string, intelligence: Partial<StoredIntelligence>) {
    Object.assign(this.entry(id).intelligence, structuredClone(intelligence));
  }

  async saveCustomers(id: string, data: { customers: CustomerInsights }) {
    this.entry(id).intelligence.customers = structuredClone(data.customers);
  }

  async getIntelligence(id: string) {
    return structuredClone(this.entry(id).intelligence);
  }

  async reserveRunSpend(runId: string, kind: string, cap: number): Promise<boolean> {
    if (cap <= 0 || !this.liveRunIds.has(runId)) return false;
    const key = `${runId}:${kind}`;
    const used = this.spend.get(key) ?? 0;
    if (used >= cap) return false;
    this.spend.set(key, used + 1);
    return true;
  }

  async reserveRunBudget(runId: string, microUsd: number, capMicroUsd: number): Promise<boolean> {
    if (!this.liveRunIds.has(runId) || microUsd <= 0) return false;
    const key = `${runId}:budget_micro_usd`;
    const used = this.spend.get(key) ?? 0;
    if (used + microUsd > capMicroUsd) return false;
    this.spend.set(key, used + microUsd);
    return true;
  }

  async consumeRateLimit(key: string, windowSeconds: number, limit: number): Promise<RateLimitResult> {
    const nowSeconds = Math.floor(this.now().getTime() / 1000);
    const windowStart = Math.floor(nowSeconds / windowSeconds) * windowSeconds;
    const counterKey = `${key}@${windowStart}`;
    const count = (this.counters.get(counterKey) ?? 0) + 1;
    this.counters.set(counterKey, count);
    return count <= limit
      ? { allowed: true, retryAfterSeconds: 0 }
      : { allowed: false, retryAfterSeconds: windowStart + windowSeconds - nowSeconds };
  }
}
