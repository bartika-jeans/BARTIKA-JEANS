import type { NextConfig } from "next";

// Device build: the whole Supabase stack runs locally and the app talks to one
// origin, exactly like production. /rest/v1 goes to local PostgREST, /auth/v1 to
// the local device server. On Vercel nothing changes.
const isDevice = process.env.DEVICE_LOCAL === "1";

const config: NextConfig = {
  poweredByHeader: false,
  images: { unoptimized: true },
  // Deposit receipts are photos; the default 1 MB action body limit answered 413 and the button looked dead.
  experimental: { serverActions: { bodySizeLimit: "5mb" } },
  // The Electron shell serves the standalone server.js from resources.
  ...(isDevice ? { output: "standalone" } : {}),
  ...(isDevice
    ? {
        async redirects() {
          // The desktop app is the admin. The storefront belongs to the website.
          return ["/shop", "/store", "/site-preview", "/links"].flatMap((base) => [
            { source: base, destination: "/dashboard", permanent: false },
            { source: `${base}/:path*`, destination: "/dashboard", permanent: false },
          ]);
        },
        async rewrites() {
          return [
            { source: "/rest/v1/:path*", destination: "http://127.0.0.1:3001/:path*" },
            { source: "/auth/v1/:path*", destination: "http://127.0.0.1:3002/auth/v1/:path*" },
            { source: "/device-assets/:path*", destination: "http://127.0.0.1:3002/device-assets/:path*" },
            { source: "/device-status", destination: "http://127.0.0.1:3002/device/status" },
          ];
        },
      }
    : {}),
};
export default config;
