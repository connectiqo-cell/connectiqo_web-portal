"use client";

import { usePathname, useRouter } from "next/navigation";
import { useEffect, useState } from "react";

import { DashboardSidebar } from "@/components/home/DashboardSidebar";
import { InterestsPromptBar } from "@/components/InterestsPromptBar";
import { AppTopBar } from "@/components/layout/AppTopBar";
import { ProfileCompletenessPromptBar } from "@/components/ProfileCompletenessPromptBar";
import { useAuth } from "@/contexts/AuthContext";
import { ROUTES } from "@/lib/routes";

/** Routes that keep their own full-bleed layout — no persistent app chrome. */
const NO_SIDEBAR_PREFIXES = [
  "/login",
  "/signup",
  "/forgot-password",
  "/onboarding",
  "/call",
  "/admin",
];

export function AppShell({ children }: { children: React.ReactNode }) {
  const pathname = usePathname();
  const router = useRouter();
  const { user, profile, profileConfirmedMissing, loading } = useAuth();
  const [mobileNavOpen, setMobileNavOpen] = useState(false);

  // A signed-in user with no profile row yet is a Google sign-in mid-signup
  // (see AuthContext/recoverProfile) — send them to finish it before they can
  // reach anywhere else in the app. Gated on profileConfirmedMissing, not
  // just `!profile`: profile is also null while a fetch is still in flight
  // or just failed (timeout, network blip), and an existing user shouldn't
  // get bounced into re-entering their phone number because of that.
  useEffect(() => {
    if (!loading && user && !profile && profileConfirmedMissing && pathname !== ROUTES.signupFinish) {
      router.replace(ROUTES.signupFinish);
    }
  }, [loading, user, profile, profileConfirmedMissing, pathname, router]);

  // Close the mobile drawer whenever the route changes (e.g. browser back/forward while
  // it's open) — compared during render rather than in an effect, per React's guidance on
  // adjusting state when a prop changes without an extra render pass.
  const [lastPathname, setLastPathname] = useState(pathname);
  if (pathname !== lastPathname) {
    setLastPathname(pathname);
    setMobileNavOpen(false);
  }

  const showSidebar =
    !loading && !!user && !NO_SIDEBAR_PREFIXES.some((prefix) => pathname.startsWith(prefix));

  // A drag that strays even slightly outside a drop-zone's own onDrop (easy
  // to do with a large video file) hits the browser's native default: it
  // navigates the whole tab to open the dropped file, which looks exactly
  // like an unexplained page refresh. Every upload surface in the app
  // (CollabHub submission, mentor video upload, avatar/cover photo, campaign
  // cover image) has its own onDrop for the zone itself, but nothing
  // guarded the rest of the page — so this blocks the browser default
  // app-wide; specific drop zones' own onDrop handlers still run normally.
  useEffect(() => {
    const prevent = (e: DragEvent) => e.preventDefault();
    window.addEventListener("dragover", prevent);
    window.addEventListener("drop", prevent);
    return () => {
      window.removeEventListener("dragover", prevent);
      window.removeEventListener("drop", prevent);
    };
  }, []);

  if (!showSidebar) return <>{children}</>;

  return (
    <div className="flex flex-1 flex-col">
      <AppTopBar onMenuClick={() => setMobileNavOpen(true)} />
      <InterestsPromptBar />
      <ProfileCompletenessPromptBar />
      <div className="flex flex-1">
        <DashboardSidebar mobileOpen={mobileNavOpen} onMobileClose={() => setMobileNavOpen(false)} />
        <div className="flex min-w-0 flex-1 flex-col">{children}</div>
      </div>
    </div>
  );
}
