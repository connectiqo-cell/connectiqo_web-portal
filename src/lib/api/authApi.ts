import { FunctionsHttpError } from "@supabase/supabase-js";

import { createClient } from "@/lib/supabase/client";
import { getSupabaseErrorMessage } from "@/lib/supabase/errorHandler";

function generateUsername(email: string) {
  const prefix = email
    .split("@")[0]
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .substring(0, 15);
  const suffix = Math.random().toString(36).substring(2, 6);
  return `${prefix}_${suffix}`;
}

export type SignUpParams = {
  email: string;
  password: string;
  name: string;
  role: "mentor" | "learner" | "both" | "brand";
};

/** Ported from connectfront/src/api/authApi.js — same Supabase project, same auth flow. */
export const authApi = {
  /** Only creates the auth.users row — does NOT create the `profiles` row
   * anymore. That insert requires auth.uid() = id under RLS, which means it
   * needs an active session; signUp() returns session: null whenever email
   * confirmation is required (Supabase doesn't grant one until the OTP is
   * verified). Call createProfile() below once a session actually exists —
   * immediately if session is non-null here, or after verifySignupOtp()
   * succeeds if it's null. */
  signUp: async ({ email, password }: Omit<SignUpParams, "name" | "role">) => {
    const supabase = createClient();
    try {
      const { data: authData, error: authError } = await supabase.auth.signUp({
        email,
        password,
      });
      if (authError) throw authError;

      // Supabase deliberately returns no error for an already-registered
      // email (to avoid leaking which emails exist) — it comes back with a
      // user object but an empty `identities` array instead. Without this
      // check the caller proceeds to the OTP step for a code that never
      // gets sent, leaving the user stuck.
      if (authData.user && authData.user.identities?.length === 0) {
        throw new Error("An account with this email already exists. Please log in instead.");
      }

      return {
        user: authData.user,
        session: authData.session,
        needsVerification: !authData.session,
      };
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  /** Creates the `profiles` row — call only once a session exists (see signUp above). */
  createProfile: async ({
    userId,
    email,
    name,
    role,
    phone,
  }: {
    userId: string;
    email: string;
    name: string;
    role: "mentor" | "learner" | "both" | "brand";
    phone: string;
  }) => {
    const supabase = createClient();
    try {
      const username = generateUsername(email);
      const { data, error } = await supabase
        .from("profiles")
        .upsert(
          [
            {
              id: userId,
              email,
              name,
              role,
              username,
              phone,
              created_at: new Date().toISOString(),
            },
          ],
          // Retrying after a partial failure (e.g. this succeeds but the
          // mentor/learner/brand profile insert right after it doesn't) must
          // not get permanently stuck re-hitting a primary-key conflict on
          // the same id — update in place instead. A genuine conflict on a
          // different unique column (email, phone, username) still fails
          // normally; only the id itself is treated as idempotent.
          { onConflict: "id" },
        )
        // phone excluded — authenticated has no column-level SELECT grant on
        // it; the insert still writes it, this just avoids the post-insert
        // select failing against the revoked column.
        .select("id, role, name, email, avatar_url, created_at, is_frozen, fcm_token, username, deleted_at, app_build, app_platform")
        .single();
      if (error) throw error;
      return data;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  /** Redirects to Google's consent screen; Supabase handles the OAuth
   * exchange and sends the browser back to /auth/callback with a code. That
   * route handler exchanges it for a session, so there's nothing to await
   * here — the browser is navigating away. */
  signInWithGoogle: async () => {
    const supabase = createClient();
    try {
      const { error } = await supabase.auth.signInWithOAuth({
        provider: "google",
        options: { redirectTo: `${window.location.origin}/auth/callback` },
      });
      if (error) throw error;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  /** Routed through the login-with-lockout edge function so repeated failed
   * attempts for the same email get locked out for a cooldown window, instead
   * of calling Supabase Auth directly from the browser. */
  signIn: async ({ email, password }: { email: string; password: string }) => {
    const supabase = createClient();
    try {
      const { data, error } = await supabase.functions.invoke("login-with-lockout", {
        body: { email, password },
      });

      if (error) {
        let message = error.message;
        if (error instanceof FunctionsHttpError) {
          try {
            const body = await error.context.json();
            if (body?.error) message = body.error;
          } catch {
            // response body wasn't JSON; fall back to the generic error message
          }
        }
        throw new Error(message);
      }

      const { access_token: accessToken, refresh_token: refreshToken } = data as {
        access_token?: string;
        refresh_token?: string;
      };
      if (!accessToken || !refreshToken) throw new Error("Sign in did not return a session.");

      const { data: sessionData, error: sessionError } = await supabase.auth.setSession({
        access_token: accessToken,
        refresh_token: refreshToken,
      });
      if (sessionError) throw sessionError;

      return { user: sessionData.user, session: sessionData.session };
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  sendPasswordResetOtp: async (email: string) => {
    const supabase = createClient();
    try {
      const { error } = await supabase.auth.signInWithOtp({
        email: email.trim().toLowerCase(),
        options: { shouldCreateUser: false },
      });
      if (error) throw error;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  verifyOtp: async (email: string, otp: string) => {
    const supabase = createClient();
    try {
      const { error } = await supabase.auth.verifyOtp({
        email: email.trim().toLowerCase(),
        token: otp.trim(),
        type: "email",
      });
      if (error) throw error;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  /** Confirms the 6-digit code from the "Confirm signup" email — distinct
   * from verifyOtp above, which is for the passwordless-login/password-reset
   * OTP (type "email"). A fresh signup's code must be verified as type
   * "signup", or Supabase rejects it even though the code itself is valid. */
  verifySignupOtp: async (email: string, otp: string) => {
    const supabase = createClient();
    try {
      const { data, error } = await supabase.auth.verifyOtp({
        email: email.trim().toLowerCase(),
        token: otp.trim(),
        type: "signup",
      });
      if (error) throw error;
      return { user: data.user, session: data.session };
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  /** Re-sends the signup confirmation code (e.g. the first one expired or never arrived). */
  resendSignupOtp: async (email: string) => {
    const supabase = createClient();
    try {
      const { error } = await supabase.auth.resend({
        type: "signup",
        email: email.trim().toLowerCase(),
      });
      if (error) throw error;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  updatePassword: async (newPassword: string) => {
    const supabase = createClient();
    try {
      const { error } = await supabase.auth.updateUser({ password: newPassword });
      if (error) throw error;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  signOut: async () => {
    const supabase = createClient();
    try {
      const { error } = await supabase.auth.signOut();
      if (error) throw error;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  getProfile: async (userId: string) => {
    const supabase = createClient();
    try {
      const { data, error } = await supabase
        .from("profiles")
        // phone excluded — authenticated has no column-level SELECT grant on
        // it (protected PII); fetch it via the get_my_phone() RPC instead.
        .select("id, role, name, email, avatar_url, created_at, is_frozen, fcm_token, username, deleted_at, app_build, app_platform")
        .eq("id", userId)
        .single();
      if (error) throw error;
      return data;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  /** Calls the delete-account Edge Function (service-role deletion of auth + profile data). */
  deleteAccount: async () => {
    const supabase = createClient();
    try {
      const { error } = await supabase.functions.invoke("delete-account");
      if (error) throw error;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },
};
