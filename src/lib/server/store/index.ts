import { AppError } from "@/lib/server/app-error";
import { getSupabaseConfig, isProduction } from "@/lib/server/env";
import { MemoryAnalysisStore } from "@/lib/server/store/memory";
import { SupabaseAnalysisStore } from "@/lib/server/store/supabase";
import type { AnalysisStore } from "@/lib/server/store/types";

const globalStore = globalThis as typeof globalThis & { __firstfoldStore?: AnalysisStore };

/**
 * Supabase when configured. Without it, local development falls back to an
 * in-memory store (and the UI says results aren't persisted). Production
 * refuses to run without real persistence rather than silently losing data.
 */
export function getStore(): AnalysisStore {
  if (globalStore.__firstfoldStore) return globalStore.__firstfoldStore;

  const config = getSupabaseConfig();
  let store: AnalysisStore;
  if (config) {
    store = new SupabaseAnalysisStore(config);
  } else if (!isProduction()) {
    store = new MemoryAnalysisStore();
  } else {
    throw new AppError("config_missing", "Supabase is not configured (NEXT_PUBLIC_SUPABASE_URL, SUPABASE_SECRET_KEY)");
  }

  globalStore.__firstfoldStore = store;
  return store;
}
