import { createClient } from "@/lib/supabase/client";
import { getSupabaseErrorMessage } from "@/lib/supabase/errorHandler";

export interface MentorProfileFields {
  id: string;
  specialization: string | null;
  bio: string | null;
  experience_years: number | null;
  price_per_hour: number | null;
  rating: number | null;
  total_sessions: number | null;
  unlock_price: number | null;
  category: string | null;
  cover_image_url: string | null;
  location: string | null;
  website: string | null;
  linkedin_url: string | null;
  x_url: string | null;
  instagram_url: string | null;
  youtube_url: string | null;
  skills: string[] | null;
}

/**
 * Ported (subset used by auth/onboarding/dashboard) from connectfront/src/api/profileApi.js.
 */
export const profileApi = {
  getProfile: async (userId: string) => {
    const supabase = createClient();
    try {
      const { data, error } = await supabase
        .from("profiles")
        // phone excluded — authenticated has no column-level SELECT grant on
        // it (see get_my_phone()); use getMyPhone() below if it's needed.
        .select("id, name, avatar_url, email, role, username")
        .eq("id", userId)
        .single();
      if (error) throw error;
      return data;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  getLearnerProfile: async (learnerId: string) => {
    const supabase = createClient();
    try {
      const { data, error } = await supabase
        .from("learner_profiles")
        .select("id, bio, interests")
        .eq("id", learnerId)
        .single();
      if (error) throw error;
      return data;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  updateLearnerProfile: async ({
    userId,
    bio,
    interests,
  }: {
    userId: string;
    bio?: string;
    interests?: string[];
  }) => {
    const supabase = createClient();
    try {
      const { data, error } = await supabase
        .from("learner_profiles")
        .upsert(
          { id: userId, bio: bio || "", interests: interests ?? [] },
          { onConflict: "id" },
        )
        .select()
        .single();
      if (error) throw error;
      return data;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  createMentorProfile: async (userId: string) => {
    const supabase = createClient();
    try {
      const { data, error } = await supabase
        .from("mentor_profiles")
        .upsert(
          {
            id: userId,
            specialization: "",
            bio: "",
            experience_years: 0,
            price_per_hour: 0,
            rating: 0,
            total_sessions: 0,
            category: "",
          },
          { onConflict: "id" },
        )
        .select()
        .single();
      if (error) throw error;
      return data;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  createLearnerProfile: async (userId: string) => {
    const supabase = createClient();
    try {
      const { data, error } = await supabase
        .from("learner_profiles")
        .upsert({ id: userId, bio: "", interests: [] }, { onConflict: "id" })
        .select()
        .single();
      if (error) throw error;
      return data;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },


  /** CollabHub: created once, right after a brand finishes signup (src/app/(main)/signup/brand/page.tsx). */
  createBrandProfile: async ({
    userId,
    companyName,
    workEmail,
  }: {
    userId: string;
    companyName: string;
    workEmail: string;
  }) => {
    const supabase = createClient();
    try {
      const { data, error } = await supabase
        .from("brand_profiles")
        .upsert({ id: userId, company_name: companyName, work_email: workEmail }, { onConflict: "id" })
        .select()
        .single();
      if (error) throw error;
      return data;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  /**
   * Case-insensitive exact-name check against every existing brand account
   * (brand_profiles is publicly readable — see brand_profiles_select_public).
   * Signup forms call this before creating a new brand account, so two
   * people don't end up registering the same real-world company twice under
   * slightly different-looking accounts (e.g. "miniso" vs a second "miniso").
   */
  isCompanyNameTaken: async (companyName: string, excludeUserId?: string): Promise<boolean> => {
    const supabase = createClient();
    try {
      let query = supabase
        .from("brand_profiles")
        .select("id")
        .ilike("company_name", companyName.trim());
      if (excludeUserId) query = query.neq("id", excludeUserId);
      const { data, error } = await query.limit(1);
      if (error) throw error;
      return Boolean(data?.length);
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  getBrandProfile: async (userId: string) => {
    const supabase = createClient();
    try {
      const { data, error } = await supabase.from("brand_profiles").select("*").eq("id", userId).maybeSingle();
      if (error) throw error;
      return data;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  /** Brand onboarding (src/app/(main)/onboarding/brand/page.tsx) — campaign creation is gated on this being filled in. */
  updateBrandProfile: async ({
    userId,
    companyName,
    logoUrl,
    website,
    industry,
    description,
  }: {
    userId: string;
    companyName?: string;
    logoUrl?: string | null;
    website?: string;
    industry?: string;
    description?: string;
  }) => {
    const supabase = createClient();
    try {
      const { data, error } = await supabase
        .from("brand_profiles")
        .upsert(
          {
            id: userId,
            ...(companyName !== undefined ? { company_name: companyName } : {}),
            ...(logoUrl !== undefined ? { logo_url: logoUrl } : {}),
            ...(website !== undefined ? { website } : {}),
            ...(industry !== undefined ? { industry } : {}),
            ...(description !== undefined ? { description } : {}),
          },
          { onConflict: "id" },
        )
        .select()
        .single();
      if (error) throw error;
      return data;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  /** Server-computed score (0-100) kept up to date by DB triggers on
   * mentor_profiles — see creator_profile_completeness() / the
   * set_creator_profile_completeness trigger. Not derivable client-side
   * from MentorProfileFields alone (it also factors in profiles.avatar_url). */
  getProfileCompleteness: async (mentorId: string): Promise<number> => {
    const supabase = createClient();
    try {
      const { data, error } = await supabase
        .from("mentor_profiles")
        .select("profile_completeness")
        .eq("id", mentorId)
        .single();
      if (error) throw error;
      return (data?.profile_completeness as number) ?? 0;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  /**
   * The signed-in user's own phone number.
   *
   * profiles.phone has no column-level SELECT grant for `authenticated`, so it
   * cannot be read through a normal select at all — this RPC returns just that
   * one value for whoever is authenticated. Null when unset or unreadable, so
   * a caller can tell "no number" from a thrown error.
   */
  getMyPhone: async (): Promise<string | null> => {
    const supabase = createClient();
    try {
      const { data, error } = await supabase.rpc("get_my_phone");
      if (error) return null;
      return (data as string | null) ?? null;
    } catch {
      return null;
    }
  },

  getMentorProfile: async (mentorId: string): Promise<MentorProfileFields> => {
    const supabase = createClient();
    try {
      const { data, error } = await supabase
        .from("mentor_profiles")
        .select(
          "id, specialization, bio, experience_years, price_per_hour, rating, total_sessions, unlock_price, category, cover_image_url, location, website, linkedin_url, x_url, instagram_url, youtube_url, skills",
        )
        .eq("id", mentorId)
        .single();
      if (error) throw error;
      return data as unknown as MentorProfileFields;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  /**
   * Case-insensitive check, excluding the current user's own row (so re-saving your own username doesn't flag itself).
   * Goes through the is_username_available RPC rather than a direct `profiles` read — RLS
   * doesn't allow reading another user's profile row directly (see the migration for is_username_available).
   */
  isUsernameAvailable: async (username: string, currentUserId: string): Promise<boolean> => {
    const supabase = createClient();
    try {
      const { data, error } = await supabase.rpc("is_username_available", {
        p_username: username,
        p_user_id: currentUserId,
      });
      if (error) throw error;
      return Boolean(data);
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  updateProfile: async ({
    userId,
    name,
    avatarUrl,
    username,
    phone,
  }: {
    userId: string;
    name?: string;
    avatarUrl?: string;
    username?: string;
    phone?: string;
  }) => {
    const supabase = createClient();
    try {
      const { data, error } = await supabase
        .from("profiles")
        .update({
          ...(name && { name }),
          ...(avatarUrl && { avatar_url: avatarUrl }),
          ...(username && { username }),
          ...(phone !== undefined && { phone: phone || null }),
        })
        .eq("id", userId)
        // Explicit list, excluding phone — authenticated has no SELECT grant
        // on that column (see get_my_phone()), so a bare .select() here
        // would fail whenever phone is part of this update.
        .select("id, name, avatar_url, username")
        .single();
      if (error) throw error;
      return data;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  /** Web equivalent of profileApi.uploadAvatar (mobile used base64+XHR; the browser can upload a File directly). */
  uploadAvatar: async ({ userId, file }: { userId: string; file: File }): Promise<string> => {
    const supabase = createClient();
    try {
      const ext = (file.name.split(".").pop() || "jpg").toLowerCase();
      const filePath = `${userId}/avatar.${ext}`;

      const { error: uploadError } = await supabase.storage
        .from("connectiqo_avatar")
        .upload(filePath, file, { contentType: file.type || "image/jpeg", upsert: true });
      if (uploadError) throw uploadError;

      const { data } = supabase.storage.from("connectiqo_avatar").getPublicUrl(filePath);
      const avatarUrl = `${data.publicUrl}?t=${Date.now()}`;

      const { error: profileError } = await supabase
        .from("profiles")
        .update({ avatar_url: avatarUrl })
        .eq("id", userId);
      if (profileError) throw profileError;

      return avatarUrl;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  /** Clears the profile photo — best-effort storage cleanup, DB pointer is the source of truth. */
  removeAvatar: async ({ userId }: { userId: string }): Promise<void> => {
    const supabase = createClient();
    try {
      const { error } = await supabase.from("profiles").update({ avatar_url: null }).eq("id", userId);
      if (error) throw error;

      // Best-effort: the extension isn't known here, so try the common ones.
      // A failed/missing removal is harmless — avatar_url is already cleared.
      await supabase.storage
        .from("connectiqo_avatar")
        .remove(["jpg", "jpeg", "png", "webp"].map((ext) => `${userId}/avatar.${ext}`))
        .catch(() => undefined);
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  /** Same pattern as uploadAvatar, but writes mentor_profiles.cover_image_url instead. */
  uploadCoverImage: async ({ userId, file }: { userId: string; file: File }): Promise<string> => {
    const supabase = createClient();
    try {
      const ext = (file.name.split(".").pop() || "jpg").toLowerCase();
      const filePath = `${userId}/cover.${ext}`;

      const { error: uploadError } = await supabase.storage
        .from("cover_image")
        .upload(filePath, file, { contentType: file.type || "image/jpeg", upsert: true });
      if (uploadError) throw uploadError;

      const { data } = supabase.storage.from("cover_image").getPublicUrl(filePath);
      const coverUrl = `${data.publicUrl}?t=${Date.now()}`;

      const { error: profileError } = await supabase
        .from("mentor_profiles")
        .update({ cover_image_url: coverUrl })
        .eq("id", userId);
      if (profileError) throw profileError;

      return coverUrl;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  /** Clears the cover photo — best-effort storage cleanup, DB pointer is the source of truth. */
  removeCoverImage: async ({ userId }: { userId: string }): Promise<void> => {
    const supabase = createClient();
    try {
      const { error } = await supabase
        .from("mentor_profiles")
        .update({ cover_image_url: null })
        .eq("id", userId);
      if (error) throw error;

      await supabase.storage
        .from("cover_image")
        .remove(["jpg", "jpeg", "png", "webp"].map((ext) => `${userId}/cover.${ext}`))
        .catch(() => undefined);
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  updateMentorProfile: async ({
    userId,
    specialization,
    bio,
    experienceYears,
    pricePerHour,
    category,
    location,
    website,
    linkedinUrl,
    xUrl,
    instagramUrl,
    youtubeUrl,
    skills,
  }: {
    userId: string;
    specialization?: string;
    bio?: string;
    experienceYears?: number;
    pricePerHour?: number;
    category?: string;
    location?: string;
    website?: string;
    linkedinUrl?: string;
    xUrl?: string;
    instagramUrl?: string;
    youtubeUrl?: string;
    skills?: string[];
  }) => {
    const supabase = createClient();
    try {
      const { data, error } = await supabase
        .from("mentor_profiles")
        .upsert(
          {
            id: userId,
            specialization: specialization || "",
            bio: bio || "",
            experience_years: experienceYears ?? 0,
            price_per_hour: pricePerHour ?? 0,
            ...(category !== undefined ? { category: category || "" } : {}),
            ...(location !== undefined ? { location: location || null } : {}),
            ...(website !== undefined ? { website: website || null } : {}),
            ...(linkedinUrl !== undefined ? { linkedin_url: linkedinUrl || null } : {}),
            ...(xUrl !== undefined ? { x_url: xUrl || null } : {}),
            ...(instagramUrl !== undefined ? { instagram_url: instagramUrl || null } : {}),
            ...(youtubeUrl !== undefined ? { youtube_url: youtubeUrl || null } : {}),
            ...(skills !== undefined ? { skills } : {}),
          },
          { onConflict: "id" },
        )
        .select()
        .single();
      if (error) throw error;
      return data;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  /** Soft-deletes the current user's own account via delete_my_account() —
   * scrubs PII and locks the account out (is_frozen), but keeps financial
   * rows intact. Throws with the guard's message if a wallet balance,
   * pending withdrawal, or unresolved booking blocks it. */
  deleteAccount: async (): Promise<void> => {
    const supabase = createClient();
    try {
      const { error } = await supabase.rpc("delete_my_account");
      if (error) throw error;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },
};
