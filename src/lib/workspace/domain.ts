import { getDomain } from "tldts";

/**
 * One workspace per website: the registrable domain from the public suffix
 * list. app.acme.com and www.acme.com share acme.com's workspace; two sites on
 * a shared host suffix (a.vercel.app, b.vercel.app) stay separate, because
 * vercel.app is itself a public suffix. Hosts with no registrable domain
 * (localhost, IP addresses) use the host itself.
 */
export function workspaceDomain(hostname: string): { workspace: string; host: string } {
  const host = hostname.trim().toLowerCase().replace(/\.$/, "").replace(/^www\./, "");
  const registrable = getDomain(host, { allowPrivateDomains: true });
  return { workspace: (registrable ?? host).slice(0, 253), host: host.slice(0, 253) };
}
