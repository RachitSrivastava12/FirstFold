import { describe, expect, it } from "vitest";
import { workspaceDomain } from "@/lib/workspace/domain";

describe("workspaceDomain", () => {
  it("groups subdomains and www under the registrable domain", () => {
    expect(workspaceDomain("www.Acme.com").workspace).toBe("acme.com");
    expect(workspaceDomain("app.acme.com")).toEqual({ workspace: "acme.com", host: "app.acme.com" });
    expect(workspaceDomain("shop.acme.co.uk").workspace).toBe("acme.co.uk");
  });
  it("keeps sites on shared hosting suffixes apart", () => {
    expect(workspaceDomain("first.vercel.app").workspace).toBe("first.vercel.app");
    expect(workspaceDomain("second.vercel.app").workspace).toBe("second.vercel.app");
    expect(workspaceDomain("someone.github.io").workspace).toBe("someone.github.io");
  });
  it("falls back to the host where there is no registrable domain", () => {
    expect(workspaceDomain("localhost").workspace).toBe("localhost");
    expect(workspaceDomain("93.184.216.34").workspace).toBe("93.184.216.34");
  });
});
