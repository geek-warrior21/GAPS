import path from "node:path";
import { loadRootEnv } from "@gaps/db";
import type { NextConfig } from "next";

loadRootEnv({ startDir: import.meta.dirname });

const nextConfig: NextConfig = {
  ...(process.env.NEXT_DIST_DIR ? { distDir: process.env.NEXT_DIST_DIR } : {}),
  output: "standalone",
  outputFileTracingRoot: path.join(import.meta.dirname, "../../"),
  transpilePackages: [
    "@gaps/contracts",
    "@gaps/domain",
    "@gaps/content",
    "@gaps/db",
    "@gaps/ai",
    "@gaps/registry",
    "@gaps/intelligence",
  ],
};

export default nextConfig;
