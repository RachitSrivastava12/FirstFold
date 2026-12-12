import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { advanceOpportunityResearch, KIND, type OpportunityDeps } from "@/lib/server/opportunities/pipeline";
import { refundFailedResearch } from "@/lib/server/product-store";
import type { AnalysisStore, ResearchRun } from "@/lib/server/store/types";

/**
 * Server-side execution for opportunity research.
 *
 * Each research step is leased and persisted (see research/engine.ts), so any
 * request may advance a run, and two requests never run the same step. This
 * module keeps a run moving without an open browser tab:
 *
 * 1. A request that starts or nudges a run responds at once and, in `after()`,
 *    runs steps until its time budget is nearly used.
 * 2. If the run is still unfinished, it calls the worker route with a signed,
 *    short-lived token. That request gets a fresh time budget and repeats.
 * 3. If a hop is lost (crash, deployment, network), the run stays `queued`
 *    in the database. The next workspace visit sees it is stale and nudges it
 *    again, so nothing is lost and no credit is charged twice.
 *
 * This is best-effort chaining on top of durable state, not a job queue.
 */

/** Steps stop starting new work this long before the request's own limit. */
export const DRIVE_BUDGET_MS = 52_000;
/**
 * Don't start a step with less time than this: an assessment batch needs up to
 * 35 s (ASSESS_RESERVE_MS) and would otherwise give up without progress.
 */
export const MIN_STEP_MS = 38_000;
/** Upper bound on chained worker hops for one run, as a runaway guard. */
export const MAX_HOPS = 40;
/** A queued run untouched for this long is considered stalled and safe to nudge. */
export const STALE_AFTER_MS = 45_000;
const TOKEN_TTL_MS = 120_000;

export type DriveOutcome = "completed" | "failed" | "continue" | "busy" | "missing";

/** Runs steps until the run finishes, another worker holds it, or the budget is used. */
export async function driveResearch(
  deps: Omit<OpportunityDeps, "deadline">,
  analysisId: string,
  ownerHash: string,
  budgetMs = DRIVE_BUDGET_MS,
): Promise<DriveOutcome> {
  const clock = deps.clock ?? Date.now;
  const stopAt = clock() + budgetMs;
  for (let step = 0; step < 30; step += 1) {
    // A step needs most of a minute at worst; never start one that can't finish.
    const remaining = stopAt - clock();
    if (remaining < MIN_STEP_MS) return "continue";
    const before = await deps.store.getResearch(analysisId, KIND);
    if (!before) return "missing";
    if (before.status === "completed") return "completed";
    if (before.status === "failed") return "failed";
    if (isLeased(before, clock())) return "busy";
    const after = await advanceOpportunityResearch({ ...deps, deadline: clock() + Math.min(remaining, 55_000) }, analysisId, ownerHash);
    if (!after) return "missing";
    if (after.status === "completed") return "completed";
    if (after.status === "failed") {
      await refundFailedResearch(analysisId, ownerHash).catch(() => {});
      return "failed";
    }
    // Nothing moved: another worker took the lease between our read and claim.
    if (after.updatedAt === before.updatedAt && after.step === before.step && isLeased(after, clock())) return "busy";
  }
  return "continue";
}

export function isLeased(run: Pick<ResearchRun, "leaseExpiresAt">, now: number): boolean {
  return Boolean(run.leaseExpiresAt && Date.parse(run.leaseExpiresAt) > now);
}

/** True when a run should be moving but no worker has touched it recently. */
export function isStalled(run: Pick<ResearchRun, "status" | "leaseExpiresAt" | "updatedAt">, now: number): boolean {
  if (run.status !== "queued" && run.status !== "running") return false;
  if (isLeased(run, now)) return false;
  return now - Date.parse(run.updatedAt) > STALE_AFTER_MS;
}

/* ----------------------------------------------------------------------------
 * Signed worker hops
 * ------------------------------------------------------------------------- */

const memory = globalThis as typeof globalThis & { __ffWorkerSecret?: string };

function workerSecret(): string {
  const explicit = process.env.RESEARCH_WORKER_SECRET?.trim();
  if (explicit) return explicit;
  const supabase = process.env.SUPABASE_SECRET_KEY?.trim();
  // Derived, never the key itself: the token can't be used against Supabase.
  if (supabase) return createHmac("sha256", supabase).update("firstfold:research-worker:v1").digest("hex");
  // In-memory development: hops stay inside one process.
  return (memory.__ffWorkerSecret ??= randomBytes(32).toString("hex"));
}

export type WorkerClaim = { analysisId: string; owner: string; hop: number; expires: number };

export function signWorkerClaim(claim: WorkerClaim): string {
  const payload = Buffer.from(JSON.stringify(claim)).toString("base64url");
  const signature = createHmac("sha256", workerSecret()).update(payload).digest("base64url");
  return `${payload}.${signature}`;
}

export function verifyWorkerClaim(token: string, now = Date.now()): WorkerClaim | null {
  const [payload, signature] = token.split(".");
  if (!payload || !signature) return null;
  const expected = createHmac("sha256", workerSecret()).update(payload).digest("base64url");
  const a = Buffer.from(signature);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !timingSafeEqual(a, b)) return null;
  try {
    const claim = JSON.parse(Buffer.from(payload, "base64url").toString("utf8")) as WorkerClaim;
    if (typeof claim.analysisId !== "string" || typeof claim.owner !== "string" || !Number.isInteger(claim.hop) || typeof claim.expires !== "number") return null;
    if (claim.expires < now || claim.hop < 0 || claim.hop > MAX_HOPS) return null;
    return claim;
  } catch {
    return null;
  }
}

/** Where the worker route lives. The request's own origin, or the configured site. */
export function workerUrl(origin: string): string {
  return new URL("/api/research/worker", origin).toString();
}

/**
 * Drives a run for this request's remaining life, then hands over to a fresh
 * worker request if work remains. Called inside `after()`; never throws.
 */
export async function driveAndChain(
  options: { store: AnalysisStore; analysisId: string; owner: string; origin: string; hop: number },
  hooks: { drive?: typeof driveResearch; fetch?: typeof fetch; log?: (message: string, details: Record<string, unknown>) => void } = {},
): Promise<DriveOutcome> {
  const log = hooks.log ?? ((message, details) => console.error(`[research:driver] ${message}`, details));
  let outcome: DriveOutcome;
  try {
    outcome = await (hooks.drive ?? driveResearch)({ store: options.store }, options.analysisId, options.owner);
  } catch (error) {
    log("drive failed", { analysisId: options.analysisId, error: error instanceof Error ? error.message : String(error) });
    return "continue";
  }
  if (outcome !== "continue") return outcome;
  if (options.hop >= MAX_HOPS) {
    log("hop limit reached", { analysisId: options.analysisId });
    return outcome;
  }
  const token = signWorkerClaim({ analysisId: options.analysisId, owner: options.owner, hop: options.hop + 1, expires: Date.now() + TOKEN_TTL_MS });
  try {
    // The worker answers immediately and does its work in its own after().
    await (hooks.fetch ?? fetch)(workerUrl(options.origin), {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-firstfold-worker": token },
      body: "{}",
      cache: "no-store",
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    // The run is safe in the database; the next workspace visit resumes it.
    log("hand-over failed", { analysisId: options.analysisId, error: error instanceof Error ? error.message : String(error) });
  }
  return outcome;
}

/** The origin to call back: an explicit site URL in production, the request's own otherwise. */
export function callbackOrigin(request: Request): string {
  const configured = process.env.RESEARCH_WORKER_ORIGIN?.trim() || (process.env.NODE_ENV === "production" ? process.env.NEXT_PUBLIC_SITE_URL?.trim() : undefined);
  if (configured) {
    try {
      return new URL(configured).origin;
    } catch {
      /* fall through */
    }
  }
  return new URL(request.url).origin;
}
