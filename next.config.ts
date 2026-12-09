import type { NextConfig } from "next";

const nextConfig: NextConfig = {
  // Hosted read-only demo: bundle the database snapshot with the server functions.
  outputFileTracingIncludes: { "/**/*": ["./data/insightlab-demo.db"] },
  env: { NEXT_PUBLIC_INSIGHTLAB_READONLY: process.env.INSIGHTLAB_READONLY === "1" ? "1" : "0" },
};

export default nextConfig;
