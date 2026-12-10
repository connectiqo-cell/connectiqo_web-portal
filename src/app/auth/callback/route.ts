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
  const origin = request.nextUrl.origin;

  try {
    const code = request.nextUrl.searchParams.get("code");
    if (!code) {
      return NextResponse.redirect(`${origin}${ROUTES.login}?error=oauth_failed`);
    }

    const cookieResponse = NextResponse.next();
    const supabase = createServerClient(SUPABASE_URL!, SUPABASE_ANON_KEY!, {
      cookies: {
        getAll() {
          return request.cookies.getAll();
        },
        setAll(cookiesToSet) {
          cookiesToSet.forEach(({ name, value, options }) =>
            cookieResponse.cookies.set(name, value, options),
          );
        },
      },
    });

    const { data, error } = await supabase.auth.exchangeCodeForSession(code);
    if (error || !data.user) {
      return NextResponse.redirect(`${origin}${ROUTES.login}?error=oauth_failed`, {
        headers: cookieResponse.headers,
      });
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

    return NextResponse.redirect(`${origin}${destination}`, { headers: cookieResponse.headers });
  } catch {
    // Any unexpected failure here (network blip, Supabase outage) should land
    // the user back on a normal login screen, never a raw 500 — and never
    // touches the email/password path, which doesn't run through this route.
    return NextResponse.redirect(`${origin}${ROUTES.login}?error=oauth_failed`);
  }
}
