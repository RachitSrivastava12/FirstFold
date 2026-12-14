import { Navbar } from "@/components/landing/navbar";
import { accountsEnabled, currentUser } from "@/lib/server/auth";

/**
 * The landing navigation with the visitor's account state, read on the
 * server from the Supabase session (never a client-supplied value). Locally
 * without Supabase there are no accounts and the workspaces page is open, so
 * it links there.
 */
export async function NavbarWithAccount() {
  let signedIn = false;
  try {
    signedIn = !accountsEnabled() || (await currentUser()) !== null;
  } catch {
    // An auth hiccup never breaks the landing page: offer "Sign in".
  }
  return <Navbar account={signedIn ? "signed-in" : "signed-out"} />;
}
