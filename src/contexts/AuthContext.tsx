"use client";

import type { Session, User } from "@supabase/supabase-js";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
} from "react";

import { createClient } from "@/lib/supabase/client";
import { isMentorFreezeActive } from "@/lib/utils/mentorFreeze";

const SESSION_BOOTSTRAP_TIMEOUT_MS = 10000;

export interface Profile {
  id: string;
  email: string;
  name: string;
  role: "mentor" | "learner" | "both" | "brand";
  username: string;
  avatar_url?: string | null;
  phone?: string | null;
  is_frozen?: boolean;
  is_admin?: boolean;
  created_at?: string;
}

export interface MentorFreezeState {
  active: boolean;
  until: string | null;
  reason: string | null;
}



function withTimeout<T>(promise: Promise<T>, ms: number, label = "Operation"): Promise<T> {
  return Promise.race([
    promise,
    new Promise<T>((_, reject) => {
      setTimeout(() => reject(new Error(`${label} timed out after ${ms}ms`)), ms);
    }),
  ]);
}

interface AuthContextValue {
  session: Session | null;
  user: User | null;
  profile: Profile | null;
  profileConfirmedMissing: boolean;
  loading: boolean;
  signOut: () => Promise<void>;
  refreshProfile: () => void;
  pendingPasswordReset: boolean;
  setPendingPasswordReset: (value: boolean) => void;
  frozenNotice: boolean;
  clearFrozenNotice: () => void;
  mentorFreeze: MentorFreezeState | null;
  isMentorSideFrozen: boolean;
}

const AuthContext = createContext<AuthContextValue | null>(null);

/** Ported from connectfront/src/contexts/AuthContext.js (session/profile bootstrap, dual-role, frozen-account handling). */
export function AuthProvider({ children }: { children: ReactNode }) {
  const supabase = useMemo(() => createClient(), []);
  const [session, setSession] = useState<Session | null>(null);
  const [user, setUser] = useState<User | null>(null);
  const [profile, setProfile] = useState<Profile | null>(null);
  // Distinct from `profile === null`, which is also the initial/unknown
  // state while a fetch is in flight or just failed (timeout, network blip,
  // a Supabase hiccup) — AppShell must only send someone to /signup/finish
  // once this is explicitly true, not just because profile hasn't loaded yet.
  const [profileConfirmedMissing, setProfileConfirmedMissing] = useState(false);
  const [loading, setLoading] = useState(true);
  const [pendingPasswordReset, setPendingPasswordReset] = useState(false);
  const [frozenNotice, setFrozenNotice] = useState(false);
  const [mentorFreeze, setMentorFreeze] = useState<MentorFreezeState | null>(null);
  const cancelledRef = useRef(false);
  const clearFrozenNotice = useCallback(() => setFrozenNotice(false), []);

  const loadMentorFreeze = useCallback(
    async (userId: string) => {
      try {
        const { data } = await supabase
          .from("mentor_profiles")
          .select("mentor_frozen, mentor_frozen_until, mentor_freeze_reason")
          .eq("id", userId)
          .maybeSingle();
        if (data && isMentorFreezeActive(data)) {
          setMentorFreeze({
            active: true,
            until: data.mentor_frozen_until ?? null,
            reason: data.mentor_freeze_reason ?? null,
          });
        } else {
          setMentorFreeze(null);
        }
      } catch {
        setMentorFreeze(null);
      }
    },
    [supabase],
  );

  const recoverProfile = useCallback(
    async (userId: string) => {
      try {
        const {
          data: { user: authUser },
        } = await supabase.auth.getUser();
        if (!authUser?.email) return false;
        // Only a safety net for the email/password signup race (createProfile's
        // own insert landing concurrently, see below). OAuth sign-ins (Google)
        // intentionally have no profile row yet until the user finishes the
        // role/phone step at /signup/finish — auto-creating one here would
        // silently complete their signup with the wrong role and no phone.
        if (authUser.app_metadata?.provider !== "email") return false;
        const prefix = authUser.email
          .split("@")[0]
          .toLowerCase()
          .replace(/[^a-z0-9]/g, "")
          .substring(0, 15);
        const username = `${prefix}_${Math.random().toString(36).substring(2, 6)}`;
        const { error } = await supabase.from("profiles").insert({
          id: userId,
          email: authUser.email,
          name: authUser.user_metadata?.full_name || authUser.email.split("@")[0],
          role: "both",
          username,
          created_at: new Date().toISOString(),
        });
        // 23505 (unique_violation) means the row already exists — most often
        // authApi.createProfile's own insert landing concurrently with this
        // recovery attempt. That's success, not failure: retrying the SELECT
        // will find it. Anything else is a genuine insert failure.
        if (error && error.code !== "23505") return false;
        return true;
      } catch {
        return false;
      }
    },
    [supabase],
  );

  const fetchProfile = useCallback(
    async function fetchProfileImpl(userId: string): Promise<void> {
      const controller = new AbortController();
      const timeoutId = setTimeout(() => controller.abort(), 8000);
      // Reset for this call — only the confirmed-missing branch below sets
      // this back to true. Any other outcome (success, or any kind of
      // failure) must NOT leave a stale "confirmed missing" from a previous
      // call lying around.
      setProfileConfirmedMissing(false);

      try {
        const [{ data, error }, phoneRes] = await Promise.all([
          supabase
            .from("profiles")
            // phone excluded — authenticated has no column-level SELECT
            // grant on it (PII, protected from the blanket "read any
            // profile" policies), fetched separately below via a
            // security-definer function scoped to the caller's own row.
            .select("id, role, name, email, avatar_url, created_at, is_frozen, fcm_token, username, deleted_at, app_build, app_platform")
            .eq("id", userId)
            .abortSignal(controller.signal)
            .single(),
          supabase.rpc("get_my_phone"),
        ]);
        const phone = phoneRes.error ? null : (phoneRes.data as string | null);

        clearTimeout(timeoutId);

        if (error) {
          console.warn("Profile fetch error:", error.message, error.code || "");

          if (error.code === "PGRST116" || error.message.includes("not found")) {
            const recovered = await recoverProfile(userId);
            if (recovered) {
              await fetchProfileImpl(userId);
              return;
            }
            // A Google sign-in with no profile row yet is mid-signup, not
            // broken — keep the session alive so /signup/finish can use it,
            // instead of signing them out like a genuinely missing profile.
            const {
              data: { user: authUser },
            } = await supabase.auth.getUser();
            if (authUser?.app_metadata?.provider !== "email") {
              setProfile(null);
              setProfileConfirmedMissing(true);
              setMentorFreeze(null);
              setLoading(false);
              return;
            }
            await supabase.auth.signOut({ scope: "local" });
            setSession(null);
            setUser(null);
            setProfile(null);
            setMentorFreeze(null);
            setLoading(false);
            return;
          }
          setLoading(false);
          return;
        }

        if (!data) {
          setProfile(null);
          setMentorFreeze(null);
        } else if (data.is_frozen === true) {
          await supabase.auth.signOut();
          setSession(null);
          setUser(null);
          setProfile(null);
          setMentorFreeze(null);
          setFrozenNotice(true);
          setLoading(false);
          return;
        } else {
          setProfile({ ...data, phone } as Profile);
          void loadMentorFreeze(userId);
        }
        setLoading(false);
      } catch (error) {
        clearTimeout(timeoutId);
        if ((error as Error)?.name === "AbortError") {
          console.warn("Profile fetch timed out after 8s");
          setLoading(false);
          return;
        }
        console.error("Profile fetch exception:", (error as Error)?.message);
        setLoading(false);
      }
    },
    [supabase, recoverProfile, loadMentorFreeze],
  );

  useEffect(() => {
    cancelledRef.current = false;

    const clearLoading = () => {
      if (!cancelledRef.current) setLoading(false);
    };
    const safetyTimer = setTimeout(clearLoading, SESSION_BOOTSTRAP_TIMEOUT_MS);

    const bootstrapSession = async () => {
      try {
        const {
          data: { session: initialSession },
          error,
        } = await withTimeout(
          supabase.auth.getSession(),
          SESSION_BOOTSTRAP_TIMEOUT_MS,
          "Session bootstrap",
        );
        if (error) throw error;
        if (cancelledRef.current) return;

        if (initialSession?.user) {
          setSession(initialSession);
          setUser(initialSession.user);
          fetchProfile(initialSession.user.id);
        } else {
          setSession(null);
          setUser(null);
          setProfile(null);
        }
      } catch (error) {
        console.error("Session bootstrap failed:", (error as Error)?.message || error);
        if (!cancelledRef.current) {
          setSession(null);
          setUser(null);
          setProfile(null);
        }
      } finally {
        clearTimeout(safetyTimer);
        clearLoading();
      }
    };

    bootstrapSession();

    const {
      data: { subscription },
    } = supabase.auth.onAuthStateChange((event, newSession) => {
      if (cancelledRef.current) return;
      if (newSession?.user) {
        setSession(newSession);
        setUser(newSession.user);
        // TOKEN_REFRESHED fires on a timer and whenever the tab regains
        // focus — it's a new access token for the same user, not a reason
        // to re-fetch the profile. Refetching it anyway produced a new
        // `profile` object reference on every refresh, which re-ran effects
        // keyed on `profile` elsewhere (e.g. the edit-profile form resetting
        // its fields) and silently discarded unsaved edits.
        if (event !== "TOKEN_REFRESHED") {
          fetchProfile(newSession.user.id);
        }
      } else {
        setSession(null);
        setUser(null);
        setProfile(null);
        setMentorFreeze(null);
      }
      clearTimeout(safetyTimer);
      clearLoading();
    });

    return () => {
      cancelledRef.current = true;
      clearTimeout(safetyTimer);
      subscription.unsubscribe();
    };
  }, [supabase, fetchProfile]);

  const signOut = useCallback(async () => {
    const { error } = await supabase.auth.signOut();
    if (error) throw error;
    setSession(null);
    setUser(null);
    setProfile(null);
    setMentorFreeze(null);
  }, [supabase]);

  const refreshProfile = useCallback(() => {
    if (user) fetchProfile(user.id);
  }, [user, fetchProfile]);

  const value = useMemo(
    () => ({
      session,
      user,
      profile,
      profileConfirmedMissing,
      loading,
      signOut,
      refreshProfile,
      pendingPasswordReset,
      setPendingPasswordReset,
      frozenNotice,
      clearFrozenNotice,
      mentorFreeze,
      isMentorSideFrozen: Boolean(mentorFreeze?.active),
    }),
    [
      session,
      user,
      profile,
      profileConfirmedMissing,
      loading,
      signOut,
      refreshProfile,
      pendingPasswordReset,
      frozenNotice,
      clearFrozenNotice,
      mentorFreeze,
    ],
  );

  return <AuthContext.Provider value={value}>{children}</AuthContext.Provider>;
}

export function useAuth(): AuthContextValue {
  const ctx = useContext(AuthContext);

  if (!ctx) {
    return {
      session: null,
      user: null,
      profile: null,
      profileConfirmedMissing: false,
      loading: false,
      signOut: async () => {},
      refreshProfile: () => {},
      pendingPasswordReset: false,
      setPendingPasswordReset: () => {},
      frozenNotice: false,
      clearFrozenNotice: () => {},
      mentorFreeze: null,
      isMentorSideFrozen: false,
    };
  }

  return ctx;
}
