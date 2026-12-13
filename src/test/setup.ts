import { beforeEach } from "vitest";
import { resetMemoryProductStore } from "@/lib/server/product-store";

// Plans and workspaces live in one in-memory store per process; every test starts empty.
beforeEach(() => resetMemoryProductStore());
