import { describe, expect, it } from "vitest";
import { guardClaims, splitSentences } from "@/lib/server/intelligence/claims";

describe("sentence splitting", () => {
  // Stored in production for Ratel and SendURL as "' section highlighting…" and ", 'Pro feature')."
  it("never drops text around quotes, abbreviations, domains or prices", () => {
    const ratel = "Add a 'Why Ratel?' section highlighting the specific 'context gateway' benefits over standard tracing tools.";
    const sendurl = "Label each feature with the plan it belongs to (e.g., 'Free', 'Pro feature').";
    const prices = "Start at $9.99/month on ratel.sh. Then test the annual plan.";
    expect(guardClaims(ratel).text).toBe(ratel);
    expect(guardClaims(sendurl).text).toBe(sendurl);
    expect(splitSentences(prices)).toEqual(["Start at $9.99/month on ratel.sh.", "Then test the annual plan."]);
  });

  it("still drops an unsupported sentence and keeps the rest intact", () => {
    const result = guardClaims("Add a 'Why Ratel?' section. Developers love this approach. Link it from the hero.");
    expect(result.text).toBe("Add a 'Why Ratel?' section. Link it from the hero.");
    expect(result.dropped).toEqual(["Developers love this approach."]);
  });

  it("splits after a closing quote or bracket", () => {
    expect(splitSentences("They say “fast.” Test it (twice.) Then ship.")).toEqual(["They say “fast.”", "Test it (twice.)", "Then ship."]);
  });
});

describe("stored reviews written before the splitter fix", () => {
  it("hides fragments and keeps intact fields", async () => {
    const { repairFragments } = await import("@/lib/server/store/supabase");
    const fix = { title: "Explain 'why' compared to alternatives", priority: "high", dimension: "differentiation", location: "", problem: "' section lists features but doesn't explain why.", whyItMatters: "Visitors may dismiss it.", suggestion: "' section highlighting the specific benefits.", howToValidate: "Interview 5 developers." };
    const repaired = repairFragments({ fixes: [fix] } as never);
    expect(repaired.fixes[0]).toMatchObject({ problem: "", suggestion: "Explain 'why' compared to alternatives.", whyItMatters: "Visitors may dismiss it." });
  });
});
