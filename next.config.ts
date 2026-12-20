import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  output: "export",
  // Next appends two blocks of its own to AGENTS.md. Each has a separate switch.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default nextConfig;
