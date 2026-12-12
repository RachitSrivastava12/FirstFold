import { defineConfig } from "vitest/config";
import react from "@vitejs/plugin-react";
import tsconfigPaths from "vite-tsconfig-paths";

/** Research evaluation: `npm run eval:research`. Offline unless a live run is explicitly approved. */
export default defineConfig({
  plugins: [tsconfigPaths(), react()],
  test: {
    environment: "node",
    include: ["src/**/*.eval.ts"],
    testTimeout: 15 * 60_000,
    reporters: ["verbose"],
  },
});
