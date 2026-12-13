/**
 * Every failure the founder can see, with copy written for them rather than
 * for us. Shared by server (to classify) and client (to render).
 */
export const ERROR_CODES = [
  "invalid_url",
  "unsafe_url",
  "dns_not_found",
  "unreachable",
  "blocked",
  "insufficient_content",
  "extraction_failed",
  "llm_failed",
  "invalid_output",
  "rate_limited",
  "provider_busy",
  "provider_quota",
  "config_missing",
  "budget_exceeded",
  "storage_failed",
  "not_found",
  "forbidden",
  "workspace_limit",
  "workspace_locked",
  "upgrade_required",
  "auth_required",
  "refresh_cooldown",
  "internal",
] as const;

export type ErrorCode = (typeof ERROR_CODES)[number];

export type ErrorInfo = {
  title: string;
  message: string;
  /** Whether trying the same thing again could plausibly succeed. */
  retryable: boolean;
  httpStatus: number;
};

export const ERROR_CATALOG: Record<ErrorCode, ErrorInfo> = {
  invalid_url: {
    title: "That address doesn't look right",
    message: "Check the address and try again, for example yourproduct.com.",
    retryable: false,
    httpStatus: 400,
  },
  unsafe_url: {
    title: "We can only read public websites",
    message: "That address points to a private or local network, so we didn't visit it.",
    retryable: false,
    httpStatus: 400,
  },
  dns_not_found: {
    title: "We couldn't find that website",
    message: "The domain doesn't seem to exist. Check the spelling and try again.",
    retryable: false,
    httpStatus: 422,
  },
  unreachable: {
    title: "Your website didn't respond",
    message: "We couldn't load the page. If the site is up, it may be slow or temporarily down. Try again in a minute.",
    retryable: true,
    httpStatus: 502,
  },
  blocked: {
    title: "Your website blocked our visit",
    message: "Bot protection (such as a firewall or challenge page) stopped us reading the page. Allow-listing crawlers or trying again later usually helps.",
    retryable: true,
    httpStatus: 502,
  },
  insufficient_content: {
    title: "There wasn't enough to read",
    message: "The page loaded, but it had too little text for us to understand the product. Sites that are mostly images or behind a login are hard to read.",
    retryable: true,
    httpStatus: 422,
  },
  extraction_failed: {
    title: "We couldn't read your website",
    message: "Something went wrong while extracting the page. Trying again usually works.",
    retryable: true,
    httpStatus: 502,
  },
  llm_failed: {
    title: "Our analysis service had a problem",
    message: "The model we use to understand your product didn't respond properly. Nothing was made up in its place. Try again.",
    retryable: true,
    httpStatus: 502,
  },
  invalid_output: {
    title: "The analysis didn't pass our checks",
    message: "The result came back incomplete, so we discarded it rather than show you something unreliable. Try again.",
    retryable: true,
    httpStatus: 502,
  },
  rate_limited: {
    title: "You've started a lot of analyses",
    message: "To keep FirstFold free to explore, analyses are limited per hour. Please wait a little and try again.",
    retryable: true,
    httpStatus: 429,
  },
  provider_busy: {
    title: "Our providers are busy right now",
    message: "One of the services we rely on asked us to slow down. Wait a moment and try again.",
    retryable: true,
    httpStatus: 503,
  },
  provider_quota: {
    title: "We've used today's free analysis capacity",
    message:
      "The AI model behind FirstFold has a daily free limit, and it's been reached. Everything found so far is saved. Try again after the limit resets at midnight Pacific time.",
    retryable: true,
    httpStatus: 503,
  },
  config_missing: {
    title: "Analysis isn't configured yet",
    message: "This FirstFold server is missing a provider credential, so the analysis can't run. Nothing was simulated.",
    retryable: false,
    httpStatus: 503,
  },
  budget_exceeded: {
    title: "We've hit today's analysis limit",
    message: "FirstFold caps daily usage to control costs. Please come back later.",
    retryable: false,
    httpStatus: 503,
  },
  storage_failed: {
    title: "We couldn't save your analysis",
    message: "Our database didn't respond. Try again in a moment.",
    retryable: true,
    httpStatus: 503,
  },
  not_found: {
    title: "We couldn't find this analysis",
    message: "It may have been started in another browser, or the link is incomplete.",
    retryable: false,
    httpStatus: 404,
  },
  forbidden: {
    title: "That request wasn't allowed",
    message: "Reload the page and try again.",
    retryable: false,
    httpStatus: 403,
  },
  workspace_limit: {
    title: "Your workspaces are full",
    message: "Explorer includes one website workspace and Founder Pass includes five. Open an existing workspace from Workspaces; re-analysing the same website never uses another one.",
    retryable: false,
    httpStatus: 403,
  },
  workspace_locked: {
    title: "This workspace is locked",
    message: "It came from work you did before signing in and is over your plan's workspace limit. You can still read it; Founder Pass unlocks it.",
    retryable: false,
    httpStatus: 403,
  },
  upgrade_required: {
    title: "This needs Founder Pass",
    message: "You've used what Explorer includes. Founder Pass adds five workspaces, ten research credits and unlimited saved prospects.",
    retryable: false,
    httpStatus: 402,
  },
  auth_required: {
    title: "Sign in to continue",
    message: "Customer discovery, market intelligence and your tracker are saved to your account. Sign in with Google or an email code; your website review comes with you.",
    retryable: false,
    httpStatus: 401,
  },
  refresh_cooldown: {
    title: "New research available soon",
    message: "Each workspace can run new research once every 24 hours. Your current results stay available.",
    retryable: false,
    httpStatus: 429,
  },
  internal: {
    title: "Something went wrong on our side",
    message: "An unexpected error stopped the analysis. Try again.",
    retryable: true,
    httpStatus: 500,
  },
};

export type StageError = {
  code: ErrorCode;
  message: string;
  retryable: boolean;
};

export function isErrorCode(value: unknown): value is ErrorCode {
  return typeof value === "string" && (ERROR_CODES as readonly string[]).includes(value);
}
