import { geminiAssistantStream } from "@/lib/server/assistant/model";
import { handleAssistantRequest } from "@/lib/server/assistant/service";
import { requireAccountOwner } from "@/lib/server/http";
import { getStore } from "@/lib/server/store";

/**
 * Ask FirstFold. POST { page, messages } → a streamed Markdown answer
 * (text/plain). Signed-in owner only; read-only; never spends research credits.
 */
export const maxDuration = 60;

export async function POST(request: Request, context: RouteContext<"/api/analyses/[id]/assistant">) {
  const { id } = await context.params;
  return handleAssistantRequest(request, id, {
    store: getStore(),
    owner: () => requireAccountOwner(),
    model: geminiAssistantStream,
  });
}
