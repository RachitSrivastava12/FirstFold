import { z } from "zod";
import { AppError } from "@/lib/server/app-error";
import { currentUser, deleteAccount } from "@/lib/server/auth";
import { assertSameOrigin, errorResponse, json, readJson } from "@/lib/server/http";

/** Permanently deletes the signed-in account. The browser must send the typed confirmation. */
export async function POST(request: Request) {
  try {
    assertSameOrigin(request);
    const parsed = z.object({ confirm: z.literal("delete") }).safeParse(await readJson(request));
    if (!parsed.success) throw new AppError("invalid_url", "Type delete to confirm.");
    const user = await currentUser();
    if (!user) throw new AppError("auth_required");
    await deleteAccount(user);
    return json({ deleted: true });
  } catch (error) { return errorResponse(error); }
}
