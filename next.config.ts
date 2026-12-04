import type { NextConfig } from "next";
const config: NextConfig = {
  poweredByHeader: false,
  images: { unoptimized: true },
  // Deposit receipts are photos; the default 1 MB action body limit answered 413 and the button looked dead.
  experimental: { serverActions: { bodySizeLimit: "5mb" } },
};
export default config;