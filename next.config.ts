import type { NextConfig } from "next";

/** Solana Pulse web app. The daily jobs (scripts/) are not part of the build. */
const config: NextConfig = {
  serverExternalPackages: ["pg"],
  poweredByHeader: false,
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default config;
