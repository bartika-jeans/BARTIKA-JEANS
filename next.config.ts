import type { NextConfig } from "next";

// Device build: the whole Supabase stack runs locally and the app talks to one
// origin, exactly like production. /rest/v1 goes to local PostgREST, /auth/v1 to
// the local device server. On Vercel nothing changes.
const isDevice = process.env.DEVICE_LOCAL === "1";

// The device marker relaxes one CSRF check to the device's own local origin. It must never be
// present in a hosted build, so a deploy that has it set fails here instead of shipping.
if (isDevice && (process.env.VERCEL || process.env.CI_DEPLOY_TARGET === "web")) {
  throw new Error(
    "DEVICE_LOCAL is set in a hosted build. The device-only origin rule must never reach the website.",
  );
}

const config: NextConfig = {
  poweredByHeader: false,
  images: { unoptimized: true },
  // Deposit receipts are photos; the default 1 MB action body limit answered 413 and the button looked dead.
  experimental: { serverActions: { bodySizeLimit: "5mb" } },
  // The Electron shell serves the standalone server.js from resources.
  ...(isDevice ? { output: "standalone" } : {}),
  // One storefront: /shop. The old /store tree moved under /shop, so its public links
  // (shared on Instagram and WhatsApp) keep working and land on the same model page.
  ...(isDevice
    ? {}
    : {
        async redirects() {
          return [
            { source: "/store", destination: "/shop", permanent: true },
            { source: "/store/shop", destination: "/shop/catalog", permanent: true },
            { source: "/store/p/:sku", destination: "/shop/p/:sku", permanent: true },
            { source: "/store/cart", destination: "/shop/cart", permanent: true },
            { source: "/store/:path*", destination: "/shop", permanent: false },
          ];
        },
      }),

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
