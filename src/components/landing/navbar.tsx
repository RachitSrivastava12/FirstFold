"use client";

import { useEffect, useState } from "react";
import { Menu, X } from "lucide-react";
import { Logo } from "@/components/brand/logo";
import { StartLink } from "@/components/ui/start-link";
import { buttonStyles } from "@/components/ui/button-styles";
import { cn } from "@/lib/utils";

const links = [
  { href: "#how-it-works", label: "How it works" },
  { href: "#pricing", label: "Pricing" },
  { href: "/example", label: "Example" },
] as const;

/** Signed-in state from the server; null while it is still loading (nothing account-related is shown). */
export type NavAccount = "signed-in" | "signed-out" | null;

export function accountLink(account: NavAccount): { href: string; label: string } | null {
  if (account === "signed-in") return { href: "/workspaces", label: "My workspaces" };
  // Returning users land in their workspaces after signing in.
  if (account === "signed-out") return { href: "/signin?next=%2Fworkspaces", label: "Sign in" };
  return null;
}

export function Navbar({ account = null }: { account?: NavAccount }) {
  const [open, setOpen] = useState(false);
  const [scrolled, setScrolled] = useState(false);

  useEffect(() => {
    const onScroll = () => setScrolled(window.scrollY > 8);
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    return () => window.removeEventListener("scroll", onScroll);
  }, []);

  useEffect(() => {
    if (!open) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setOpen(false);
    };
    const desktop = window.matchMedia("(min-width: 64rem)");
    const onResize = () => desktop.matches && setOpen(false);
    window.addEventListener("keydown", onKeyDown);
    desktop.addEventListener("change", onResize);
    return () => {
      window.removeEventListener("keydown", onKeyDown);
      desktop.removeEventListener("change", onResize);
    };
  }, [open]);

  const close = () => setOpen(false);
  const auth = accountLink(account);

  return (
    <header
      className={cn(
        "sticky top-0 z-40 border-b bg-cream/95 transition-[border-color] duration-300",
        scrolled || open ? "border-sand-deep/70" : "border-transparent",
      )}
    >
      <nav aria-label="Main" className="page-container flex h-16 items-center justify-between gap-6">
        <a href="#top" className="group -m-1 flex rounded-lg p-1" aria-label="FirstFold, back to top">
          <Logo />
        </a>

        <ul className="hidden items-center gap-1 lg:flex">
          {links.map((link) => (
            <li key={link.href}>
              <a
                href={link.href}
                className="rounded-full px-3.5 py-2 text-[0.9375rem] text-muted transition-colors hover:text-ink"
              >
                {link.label}
              </a>
            </li>
          ))}
        </ul>

        <div className="flex items-center gap-2">
          {auth ? (
            <a
              href={auth.href}
              className={cn(
                "hidden min-h-10 items-center rounded-full px-2.5 text-sm font-semibold whitespace-nowrap text-ink underline decoration-sun decoration-2 underline-offset-4 transition-colors hover:decoration-ink",
                // Narrow phones keep the short "Sign in" in the bar; every account link is also in the menu.
                account === "signed-in" ? "sm:inline-flex" : "min-[390px]:inline-flex",
              )}
            >
              {auth.label}
            </a>
          ) : (
            <span aria-hidden="true" className="invisible hidden min-h-10 px-2.5 text-sm font-semibold min-[390px]:inline-flex">Sign in</span>
          )}
          <StartLink className={cn(buttonStyles.primary, "min-h-10 px-4 text-sm")}>
            Get started
          </StartLink>
          <button
            type="button"
            className="-mr-2 inline-flex size-11 items-center justify-center rounded-full text-ink transition-colors hover:bg-sand lg:hidden"
            aria-expanded={open}
            aria-controls="mobile-menu"
            onClick={() => setOpen((value) => !value)}
          >
            <span className="sr-only">{open ? "Close menu" : "Open menu"}</span>
            {open ? <X aria-hidden="true" className="size-5" /> : <Menu aria-hidden="true" className="size-5" />}
          </button>
        </div>
      </nav>

      <div id="mobile-menu" hidden={!open} className="border-t border-sand-deep/70 lg:hidden">
        <ul className="page-container flex flex-col py-3">
          {links.map((link) => (
            <li key={link.href}>
              <a
                href={link.href}
                onClick={close}
                className="flex min-h-12 items-center font-display text-xl font-semibold tracking-tight"
              >
                {link.label}
              </a>
            </li>
          ))}
          {auth && (
            <li className="mt-1 border-t border-sand-deep/70 pt-1">
              <a href={auth.href} onClick={close} className="flex min-h-12 items-center font-display text-xl font-semibold tracking-tight">
                {auth.label}
              </a>
            </li>
          )}
        </ul>
      </div>
    </header>
  );
}
