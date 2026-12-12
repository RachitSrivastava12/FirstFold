import { ERROR_CATALOG, type ErrorCode, type StageError } from "@/lib/analysis/errors";

/**
 * An error we understand. `code` maps to founder-facing copy; `detail` is for
 * logs only and is never sent to the browser.
 */
export class AppError extends Error {
  readonly code: ErrorCode;
  readonly detail: string;
  readonly retryAfterSeconds: number | undefined;

  constructor(code: ErrorCode, detail?: string, options?: { cause?: unknown; retryAfterSeconds?: number }) {
    super(detail ? `${code}: ${detail}` : code, { cause: options?.cause });
    this.name = "AppError";
    this.code = code;
    this.detail = detail ?? "";
    this.retryAfterSeconds = options?.retryAfterSeconds;
  }

  get retryable(): boolean {
    return ERROR_CATALOG[this.code].retryable;
  }

  toStageError(): StageError {
    const info = ERROR_CATALOG[this.code];
    return { code: this.code, message: info.message, retryable: info.retryable };
  }
}

export function toAppError(error: unknown): AppError {
  if (error instanceof AppError) return error;
  return new AppError("internal", error instanceof Error ? error.message : String(error), { cause: error });
}
