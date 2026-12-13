import { cookies } from "next/headers";
import { authClient, LEGACY_ACCOUNT_COOKIE } from "@/lib/server/auth";
import { assertSameOrigin, errorResponse, json } from "@/lib/server/http";

/** Ends the Supabase session on this device. */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const client = await authClient();
    await client.auth.signOut({ scope: "local" });
    (await cookies()).delete(LEGACY_ACCOUNT_COOKIE);
    return json({ signedOut: true });
  } catch (error) { return errorResponse(error); }
}
