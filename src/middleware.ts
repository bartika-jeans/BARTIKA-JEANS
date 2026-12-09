import { NextResponse, type NextRequest } from "next/server";
import { createServerClient } from "@supabase/ssr";

// The session lives in cookies, and a refreshed token has to be written back to the browser.
// A Server Component cannot write cookies, so without this the refresh happened in memory only:
// the cookie kept an expired access token, and the shop machine asked for a password again on the
// next launch. Every request passes through here, so the pair is renewed and stored on the way out.
//
// The refresh token itself sits in the browser's cookie jar, which on the Windows app is the
// Chromium store under the app's own user data folder and is encrypted by the OS (DPAPI), not a
// plain text file beside the database.
export async function middleware(request: NextRequest) {
  let response = NextResponse.next({ request });

  const url = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const key = process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!url || !key) return response;

  const supabase = createServerClient(url, key, {
    cookies: {
      getAll() {
        return request.cookies.getAll();
      },
      setAll(values) {
        values.forEach(({ name, value }) => request.cookies.set(name, value));
        response = NextResponse.next({ request });
        values.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      },
    },
  });

  // Reading the user is what triggers a refresh when the access token is stale. A revoked or
  // expired refresh token simply leaves no user; the screens redirect and say why.
  await supabase.auth.getUser();

  return response;
}

export const config = {
  // Everything the app serves, except the static files and the device's own asset paths: the
  // device routes carry the device token, not a person's session.
  matcher: [
    "/((?!_next/static|_next/image|device-assets|device-status|favicon.ico|.*\\.(?:png|jpg|jpeg|svg|ico|webp|woff|woff2)$).*)",
  ],
};
