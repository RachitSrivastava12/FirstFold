import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  /* config options here */
  cacheComponents: true,
  partialPrefetching: true,
  experimental: {
    // Revisiting a workspace page within 30s reuses this browser's copy of it
    // (private to the browser; never shared between users). Tracker saves and
    // research progress call router.refresh(), which drops these copies.
    staleTimes: { dynamic: 30 },
  },
  turbopack: {
    // A stray lockfile in the home folder would otherwise be picked as the root.
    root: process.cwd(),
    rules: {
      "*.css": {
        loaders: ["@tailwindcss/turbopack"],
        as: "*.css",
      },
    },
  },
};

export default nextConfig;
