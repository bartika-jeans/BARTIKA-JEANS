import type { NextRequest } from "next/server";

/**
 * CSRF guard for the offline endpoints.
 *
 * A browser always sends Origin on these POSTs. On the website the request has to come from the
 * site's own origin. The device app serves the same pages from its own server on 127.0.0.1, and
 * there Next's idea of its own origin can differ from the address the page was loaded from, so
 * when the app marks itself as the local device (DEVICE_LOCAL=1) a request whose Origin matches
 * the Host it was sent to is accepted as well. A request from any other site matches neither
 * form and is still refused.
 */
export function isSameOriginRequest(request: NextRequest): boolean {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  if (origin === request.nextUrl.origin) return true;
  if (process.env.DEVICE_LOCAL !== "1") return false;
  const host = request.headers.get("host");
  if (!host) return false;
  return origin === `http://${host}` || origin === `https://${host}`;
}
