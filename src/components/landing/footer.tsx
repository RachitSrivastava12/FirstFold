import { cacheLife } from "next/cache";
import { Logo } from "@/components/brand/logo";

const links = [
  { href: "#how-it-works", label: "How it works" },
  { href: "#demo", label: "Example report" },
  { href: "#pricing", label: "Pricing" },
] as const;

async function currentYear() {
  "use cache";
  cacheLife("days");
  return new Date().getFullYear();
}

/** Only shown when a real inbox is configured, so there's never a dead link. */
function contactEmail(): string | null {
  const email = process.env.NEXT_PUBLIC_CONTACT_EMAIL?.trim();
  return email && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) ? email : null;
}

export async function Footer() {
  const year = await currentYear();
  const email = contactEmail();

  return (
    <footer className="border-t border-sand-deep/70">
      <div className="page-container flex flex-col gap-8 py-10 sm:flex-row sm:items-center sm:justify-between">
        <div>
          <a href="#top" className="group -m-1 inline-flex rounded-lg p-1" aria-label="FirstFold, back to top">
            <Logo />
          </a>
          <p className="mt-2 text-sm text-muted">Growth intelligence for people who build.</p>
        </div>

        <nav aria-label="Footer">
          <ul className="flex flex-wrap gap-x-6 gap-y-2 text-sm">
            {links.map((link) => (
              <li key={link.href}>
                <a href={link.href} className="inline-flex min-h-10 items-center text-muted transition-colors hover:text-ink">
                  {link.label}
                </a>
              </li>
            ))}
            {email ? (
              <li>
                <a href={`mailto:${email}`} className="inline-flex min-h-10 items-center text-muted transition-colors hover:text-ink">
                  Contact
                </a>
              </li>
            ) : null}
          </ul>
        </nav>
      </div>
      <div className="page-container">
        <p className="border-t border-sand-deep/70 py-6 text-sm text-muted">© {year} FirstFold. All rights reserved.</p>
      </div>
    </footer>
  );
}
