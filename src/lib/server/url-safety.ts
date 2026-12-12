import { lookup as dnsLookup } from "node:dns/promises";
import { BlockList, isIP } from "node:net";
import { parseWebsiteUrl, type WebsiteUrl } from "@/lib/validation";
import { AppError } from "@/lib/server/app-error";

/**
 * SSRF protection.
 *
 * FirstFold never fetches founder URLs itself (Firecrawl does), but we still
 * refuse anything that resolves to a private, loopback, link-local, metadata or
 * otherwise non-public address, both before extraction and for the final URL
 * after redirects. That keeps a malicious domain (or one that redirects to
 * 169.254.169.254) from turning us or our provider into a proxy for internal
 * networks.
 */

const blocked = new BlockList();
for (const [network, prefix] of [
  ["0.0.0.0", 8], // "this" network
  ["10.0.0.0", 8], // private
  ["100.64.0.0", 10], // carrier-grade NAT
  ["127.0.0.0", 8], // loopback
  ["169.254.0.0", 16], // link-local, cloud metadata
  ["172.16.0.0", 12], // private
  ["192.0.0.0", 24], // IETF protocol assignments
  ["192.0.2.0", 24], // documentation
  ["192.88.99.0", 24], // 6to4 relay
  ["192.168.0.0", 16], // private
  ["198.18.0.0", 15], // benchmarking
  ["198.51.100.0", 24], // documentation
  ["203.0.113.0", 24], // documentation
  ["224.0.0.0", 4], // multicast
  ["240.0.0.0", 4], // reserved + broadcast
] as const) {
  blocked.addSubnet(network, prefix, "ipv4");
}
for (const [network, prefix] of [
  ["::", 128], // unspecified
  ["::1", 128], // loopback
  ["64:ff9b::", 96], // NAT64 (can embed private IPv4)
  ["64:ff9b:1::", 48], // local-use NAT64
  ["100::", 64], // discard
  ["2001::", 32], // Teredo
  ["2001:db8::", 32], // documentation
  ["2002::", 16], // 6to4 (can embed private IPv4)
  ["fc00::", 7], // unique local
  ["fe80::", 10], // link-local
  ["fec0::", 10], // site-local (deprecated)
  ["ff00::", 8], // multicast
] as const) {
  blocked.addSubnet(network, prefix, "ipv6");
}

const IPV4_MAPPED = /^::ffff:(\d{1,3}(?:\.\d{1,3}){3})$/i;
const IPV4_MAPPED_HEX = /^::ffff:([\da-f]{1,4}):([\da-f]{1,4})$/i;

/** True only for globally routable unicast addresses. */
export function isPublicAddress(address: string): boolean {
  const ip = address.trim().replace(/^\[|\]$/g, "").split("%")[0];
  const version = isIP(ip);
  if (version === 4) return !blocked.check(ip, "ipv4");
  if (version !== 6) return false;

  const mapped = ip.match(IPV4_MAPPED);
  if (mapped) return isPublicAddress(mapped[1]);
  const mappedHex = ip.match(IPV4_MAPPED_HEX);
  if (mappedHex) {
    const high = Number.parseInt(mappedHex[1], 16);
    const low = Number.parseInt(mappedHex[2], 16);
    return isPublicAddress(`${high >> 8}.${high & 255}.${low >> 8}.${low & 255}`);
  }
  if (/^::ffff:/i.test(ip)) return false;
  return !blocked.check(ip, "ipv6");
}

export type LookupFn = (hostname: string) => Promise<Array<{ address: string }>>;

const defaultLookup: LookupFn = (hostname) => dnsLookup(hostname, { all: true, verbatim: true });

const DNS_TIMEOUT_MS = 4000;

/** Resolves the hostname and fails unless every address is public. */
export async function assertPublicHost(hostname: string, lookup: LookupFn = defaultLookup): Promise<void> {
  if (isIP(hostname.replace(/^\[|\]$/g, ""))) {
    throw new AppError("unsafe_url", `IP literal ${hostname}`);
  }

  let addresses: Array<{ address: string }>;
  try {
    addresses = await Promise.race([
      lookup(hostname),
      new Promise<never>((_, reject) =>
        setTimeout(() => reject(new AppError("unreachable", `DNS lookup timed out for ${hostname}`)), DNS_TIMEOUT_MS),
      ),
    ]);
  } catch (error) {
    if (error instanceof AppError) throw error;
    const code = (error as NodeJS.ErrnoException | undefined)?.code;
    if (code === "ENOTFOUND" || code === "ENODATA") {
      throw new AppError("dns_not_found", `${hostname} does not resolve`, { cause: error });
    }
    throw new AppError("unreachable", `DNS lookup failed for ${hostname}: ${code ?? "unknown"}`, { cause: error });
  }

  if (addresses.length === 0) throw new AppError("dns_not_found", `${hostname} has no addresses`);
  const unsafe = addresses.find((entry) => !isPublicAddress(entry.address));
  if (unsafe) throw new AppError("unsafe_url", `${hostname} resolves to non-public ${unsafe.address}`);
}

/** Parses user input and verifies it points at a public website. */
export async function resolveSafeWebsite(input: string, lookup?: LookupFn): Promise<WebsiteUrl> {
  const parsed = parseWebsiteUrl(input);
  if (!parsed.success) {
    const code = /private|local/i.test(parsed.error) ? "unsafe_url" : "invalid_url";
    throw new AppError(code, parsed.error);
  }
  await assertPublicHost(new URL(parsed.data.url).hostname, lookup);
  return parsed.data;
}

/**
 * For URLs we didn't receive from the founder (redirect targets, internal
 * links): must be http(s), pass the same validation, and resolve publicly.
 */
export async function assertSafeFetchedUrl(url: string, lookup?: LookupFn): Promise<WebsiteUrl> {
  return resolveSafeWebsite(url, lookup);
}

/** Two hostnames belong to the same site if they match ignoring a leading www. */
export function isSameSite(a: string, b: string): boolean {
  const strip = (host: string) => host.toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  return strip(a) === strip(b);
}
