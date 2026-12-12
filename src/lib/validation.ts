import { z } from "zod";

const MAX_URL_LENGTH = 2048;
const HAS_SCHEME = /^[a-z][a-z\d+.-]*:\/\//i;
const DOMAIN_LABEL = /^(?!-)[a-z\d-]{1,63}(?<!-)$/i;
const TOP_LEVEL_DOMAIN = /^(?:[a-z]{2,63}|xn--[a-z\d-]{2,59})$/i;
const IPV4 = /^\d{1,3}(?:\.\d{1,3}){3}$/;
/** Suffixes that never resolve to a public website (RFC 6761, RFC 8375 and common internal zones). */
const NON_PUBLIC_SUFFIXES = [
  "localhost",
  "local",
  "internal",
  "intranet",
  "lan",
  "home",
  "corp",
  "private",
  "home.arpa",
  "arpa",
  "test",
  "example",
  "invalid",
  "onion",
];

const messages = {
  empty: "Enter your website address.",
  tooLong: "That address is too long. Try just your domain, like yourproduct.com.",
  spaces: "Website addresses can't contain spaces.",
  protocol: "Use a web address that starts with http:// or https://.",
  invalid: "That doesn't look like a website address. Try something like yourproduct.com.",
  private: "Enter a public website address, not a local or IP address.",
  credentials: "Remove the username or password from the address.",
  port: "Use the standard web address without a port number.",
} as const;

/** Adds https:// when the visitor typed a bare domain such as `acme.com`. */
export function withProtocol(input: string): string {
  return HAS_SCHEME.test(input) ? input : `https://${input}`;
}

function isPublicHostname(hostname: string): boolean {
  if (IPV4.test(hostname) || hostname.startsWith("[")) return false;
  const labels = hostname.split(".");
  if (labels.length < 2) return false;
  const tld = labels[labels.length - 1];
  return labels.every((label) => DOMAIN_LABEL.test(label)) && TOP_LEVEL_DOMAIN.test(tld);
}

/**
 * Accepts what people actually type (`acme.com`, `www.acme.com/pricing`,
 * `https://acme.com`) and outputs a normalised absolute https/http URL.
 */
export const websiteUrlSchema = z
  .string()
  .trim()
  .min(1, messages.empty)
  .max(MAX_URL_LENGTH, messages.tooLong)
  .refine((value) => !/\s/.test(value), messages.spaces)
  .transform((value, ctx) => {
    let url: URL;
    try {
      url = new URL(withProtocol(value));
    } catch {
      ctx.addIssue({ code: "custom", message: messages.invalid });
      return z.NEVER;
    }

    if (url.protocol !== "https:" && url.protocol !== "http:") {
      ctx.addIssue({ code: "custom", message: messages.protocol });
      return z.NEVER;
    }
    if (url.username || url.password) {
      ctx.addIssue({ code: "custom", message: messages.credentials });
      return z.NEVER;
    }

    const hostname = url.hostname.replace(/\.$/, "").toLowerCase();
    if (
      hostname === "localhost" ||
      IPV4.test(hostname) ||
      hostname.startsWith("[") ||
      NON_PUBLIC_SUFFIXES.some((suffix) => hostname === suffix || hostname.endsWith(`.${suffix}`))
    ) {
      ctx.addIssue({ code: "custom", message: messages.private });
      return z.NEVER;
    }
    if (!isPublicHostname(hostname)) {
      ctx.addIssue({ code: "custom", message: messages.invalid });
      return z.NEVER;
    }

    if (url.port !== "") {
      ctx.addIssue({ code: "custom", message: messages.port });
      return z.NEVER;
    }

    url.hash = "";
    url.hostname = hostname;
    return { url: url.href, hostname: hostname.replace(/^www\./, "") };
  });

export type WebsiteUrl = z.output<typeof websiteUrlSchema>;

export type WebsiteUrlResult =
  | { success: true; data: WebsiteUrl }
  | { success: false; error: string };

export function parseWebsiteUrl(input: string): WebsiteUrlResult {
  const result = websiteUrlSchema.safeParse(input);
  if (result.success) return { success: true, data: result.data };
  return { success: false, error: result.error.issues[0]?.message ?? messages.invalid };
}
