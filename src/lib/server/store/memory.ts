import { randomUUID } from "node:crypto";
import type { StageError } from "@/lib/analysis/errors";
import type { StageId } from "@/lib/analysis/stages";
import { canClaim, canRetry, deriveAnalysisState, initialStageRecords } from "@/lib/analysis/state";
import type { AnalysisRecord } from "@/lib/analysis/types";
import type { CustomerInsights } from "@/lib/intelligence/schema";
import type { ExtractedSource } from "@/lib/server/extraction/website";
import type { AnalysisStore, CreateAnalysisInput, RateLimitResult, SavedProfile, StoredIntelligence } from "@/lib/server/store/types";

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
  intelligence: StoredIntelligence;
};

export class MemoryAnalysisStore implements AnalysisStore {
  readonly kind = "memory" as const;
  private readonly analyses = new Map<string, Entry>();
  private readonly counters = new Map<string, number>();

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
      intelligence: { profile: null, website: null, customers: null },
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

  async saveSources(id: string, sources: ExtractedSource[]) {
    this.entry(id).sources = structuredClone(sources);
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
