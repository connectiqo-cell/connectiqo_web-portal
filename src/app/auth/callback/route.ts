import { createServerClient } from "@supabase/ssr";
import { NextResponse, type NextRequest } from "next/server";

import { ROUTES } from "@/lib/routes";
import { SUPABASE_ANON_KEY, SUPABASE_URL } from "@/lib/supabase/env";

/** Where Supabase sends the browser back after Google's consent screen.
 * Exchanges the auth code for a session, then decides where a signed-in
 * user actually belongs: existing accounts go straight to their dashboard,
 * brand-new ones (no `profiles` row yet — Google doesn't hand us a phone
 * number or role) go to /signup/finish to complete that step first. */
export async function GET(request: NextRequest) {
  // Production runs behind Caddy, which terminates TLS and proxies plain
  // HTTP to the container — request.nextUrl.origin reflects that internal
  // connection (e.g. 0.0.0.0:3000), not the public host. Prefer the
  // standard reverse-proxy headers Caddy sets by default, falling back to
  // nextUrl.origin for local dev where there's no proxy in front.
  const forwardedHost = request.headers.get("x-forwarded-host");
  const origin = forwardedHost
    ? `${request.headers.get("x-forwarded-proto") ?? "https"}://${forwardedHost}`
    : request.nextUrl.origin;

  try {
    const code = request.nextUrl.searchParams.get("code");
    if (!code) {
      return NextResponse.redirect(`${origin}${ROUTES.login}?error=oauth_failed`);
    }

    // NextResponse.next() is middleware-only in this Next.js version — route
    // handlers throw if it's used here. Collect the cookies Supabase wants to
    // set and apply them to whichever NextResponse we end up returning.
    let pendingCookies: { name: string; value: string; options?: Record<string, unknown> }[] = [];
    const supabase = createServerClient(SUPABASE_URL!, SUPABASE_ANON_KEY!, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          pendingCookies = cookiesToSet;
        },
      },
    });

    const applyCookies = (response: NextResponse) => {
      pendingCookies.forEach(({ name, value, options }) => response.cookies.set(name, value, options));
      return response;
    };

    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (error || !data.user) {
      return applyCookies(NextResponse.redirect(`${origin}${ROUTES.login}?error=oauth_failed`));
    }

    const { data: profile } = await supabase
      .from("profiles")
      .select("role")
      .eq("id", data.user.id)
      .maybeSingle();

    const destination = !profile
      ? ROUTES.signupFinish
      : profile.role === "brand"
        ? ROUTES.brandCampaigns
        : ROUTES.home;

    return applyCookies(NextResponse.redirect(`${origin}${destination}`));
  } catch {
    // Any unexpected failure here (network blip, Supabase outage) should land
    // the user back on a normal login screen, never a raw 500 — and never
    // touches the email/password path, which doesn't run through this route.
    return NextResponse.redirect(`${origin}${ROUTES.login}?error=oauth_failed`);
  }
}
