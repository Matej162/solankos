import type { NextConfig } from "next";

/** Solana Pulse web app. The daily jobs (scripts/) are not part of the build. */
const config: NextConfig = {
  serverExternalPackages: ["pg"],
  poweredByHeader: false,
  /* `npm run check` builds into .next-check so the dev server's .next is left alone. */
  distDir: process.env.NEXT_DIST_DIR || ".next",
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default config;
