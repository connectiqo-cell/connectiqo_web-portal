import type { SupabaseClient } from "@supabase/supabase-js";

import { getSupabaseErrorMessage } from "@/lib/supabase/errorHandler";
import { escapeLikePattern } from "@/lib/utils/username";
import {
  buildCategoryMatchOrFilter,
  isOtherCategoryLabel,
  mentorHasCategory,
  normalizeCategoryBucket,
  OTHER_CATEGORY_LABEL,
  parseMentorCategories,
  quotePostgrestFilterValue,
} from "@/lib/utils/mentorCategories";
import { isMentorFreezeActive, mentorNotFrozenOrFilter } from "@/lib/utils/mentorFreeze";

export interface MentorProfileRow {
  id: string;
  category?: string | null;
  specialization: string | null;
  bio: string | null;
  experience_years: number | null;
  price_per_hour: number | null;
  rating: number | null;
  total_sessions: number | null;
  unlock_price?: number | null;
  cover_image_url?: string | null;
  location?: string | null;
  website?: string | null;
  linkedin_url?: string | null;
  x_url?: string | null;
  instagram_url?: string | null;
  youtube_url?: string | null;
  skills?: string[] | null;
  mentor_frozen?: boolean | null;
  mentor_frozen_until?: string | null;
  mentor_freeze_reason?: string | null;
  profiles: {
    id: string;
    name: string | null;
    avatar_url: string | null;
    username?: string | null;
  } | null;
}

/** Prefer the mentor's username for shareable links; fall back to their id for mentors who haven't set one. */
export function mentorSlug(mentor: Pick<MentorProfileRow, "id" | "profiles">): string {
  return mentor.profiles?.username || mentor.id;
}

export interface PlatformStats {
  mentorCount: number;
  sessionCount: number;
  userCount: number;
  averageRating: number;
}

export const MENTOR_SELECT = `
  id,
  category,
  specialization,
  bio,
  experience_years,
  price_per_hour,
  rating,
  total_sessions,
  mentor_frozen,
  mentor_frozen_until,
  mentor_freeze_reason,
  profiles:id (
    id,
    name,
    avatar_url,
    username
  )
`;

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

function withoutFrozenMentors(rows: MentorProfileRow[] | null | undefined): MentorProfileRow[] {
  return (rows || []).filter((row) => !isMentorFreezeActive(row));
}

/**
 * Ported (subset used by discovery pages) from connectfront/src/api/mentorApi.js.
 * Every function takes the Supabase client as its first argument so it works
 * from both Server Components (server client) and client components (browser client).
 */
export const mentorApi = {
  /**
   * The public `/mentor/:identifier` route accepts either the mentor's raw
   * UUID (old links, internal callers that only have an id) or their
   * `profiles.username` (new clean/shareable links) — resolves either to
   * the UUID that the rest of the API surface expects.
   *
   * Queries through mentor_profiles with an inner-joined profiles filter
   * (the same shape as MENTOR_SELECT below) rather than `.from("profiles")`
   * directly — RLS allows anonymous visitors to read profiles via that join
   * but denies a bare top-level select on the profiles table outright.
   */
  resolveMentorId: async (supabase: SupabaseClient, identifier: string): Promise<string | null> => {
    if (UUID_RE.test(identifier)) return identifier;
    try {
      const { data, error } = await supabase
        .from("mentor_profiles")
        .select("id, profiles!inner(username)")
        .ilike("profiles.username", escapeLikePattern(identifier))
        .maybeSingle();
      if (error) throw error;
      return data?.id ?? null;
    } catch {
      return null;
    }
  },

  getMentorWithProfile: async (
    supabase: SupabaseClient,
    identifier: string,
  ): Promise<MentorProfileRow | null> => {
    try {
      const mentorId = await mentorApi.resolveMentorId(supabase, identifier);
      if (!mentorId) return null;

      const { data, error } = await supabase
        .from("mentor_profiles")
        .select(
          `id, category, specialization, bio, experience_years, price_per_hour, rating, total_sessions,
           unlock_price, cover_image_url, location, website, linkedin_url, x_url, instagram_url, youtube_url, skills,
           mentor_frozen, mentor_frozen_until, mentor_freeze_reason,
           profiles:id ( id, name, avatar_url, username )`,
        )
        .eq("id", mentorId)
        .single();
      if (error) throw error;
      return data as unknown as MentorProfileRow;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  /** Count of learners with an active (non-expired) video-library subscription. */
  getMentorActiveSubscriberCount: async (
    supabase: SupabaseClient,
    mentorId: string,
  ): Promise<number> => {
    try {
      const { data, error } = await supabase.rpc("mentor_active_subscriber_count", {
        p_mentor_id: mentorId,
      });
      if (error) throw error;
      const n = Number(data);
      return Number.isFinite(n) ? Math.max(0, Math.floor(n)) : 0;
    } catch {
      return 0;
    }
  },

  getMentorsByCategory: async (
    supabase: SupabaseClient,
    limitPerCategory = 6,
  ): Promise<Record<string, MentorProfileRow[]>> => {
    try {
      // category descending, not ascending: an empty string sorts lowest, so
      // descending pushes every mentor with no category set (344 of them —
      // more than this 300-row cap) to the end instead of to the front. With
      // ascending order those profile-incomplete mentors filled the entire
      // cap before a single real category (e.g. "Content & Media") was ever
      // fetched, so every bucket below showed up empty except "Other".
      const { data, error } = await supabase
        .from("mentor_profiles")
        .select(MENTOR_SELECT)
        .or(mentorNotFrozenOrFilter())
        .order("category", { ascending: false })
        .order("rating", { ascending: false })
        .limit(300);
      if (error) throw error;

      const grouped: Record<string, MentorProfileRow[]> = {};
      const keyByLower: Record<string, string> = {};

      withoutFrozenMentors(data as unknown as MentorProfileRow[]).forEach((mentor) => {
        const categories = parseMentorCategories(mentor.category);
        const bucketNames = categories.length ? categories : [normalizeCategoryBucket("")];

        bucketNames.forEach((rawCategory) => {
          const canonical = normalizeCategoryBucket(rawCategory);
          const lower = canonical.toLowerCase();
          const key = keyByLower[lower] || canonical;
          keyByLower[lower] = key;

          if (!grouped[key]) grouped[key] = [];
          if (grouped[key].some((m) => m.id === mentor.id)) return;
          if (grouped[key].length < limitPerCategory) grouped[key].push(mentor);
        });
      });

      return grouped;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  /** Top-rated mentors for homepage "Trending Creators"-style rails. */
  getTrendingMentors: async (
    supabase: SupabaseClient,
    limit = 8,
  ): Promise<MentorProfileRow[]> => {
    try {
      const { data, error } = await supabase
        .from("mentor_profiles")
        .select(MENTOR_SELECT)
        .or(mentorNotFrozenOrFilter())
        .order("rating", { ascending: false })
        .order("total_sessions", { ascending: false })
        .limit(limit);
      if (error) throw error;
      return withoutFrozenMentors(data as unknown as MentorProfileRow[]);
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  /** Homepage stats bar — best-effort counts, defaults to zeros on failure. */
  getPlatformStats: async (supabase: SupabaseClient): Promise<PlatformStats> => {
    try {
      const [mentorsRes, bookingsRes, profilesRes, ratingsRes] = await Promise.all([
        supabase.from("mentor_profiles").select("id", { count: "exact", head: true }),
        supabase.from("bookings").select("id", { count: "exact", head: true }),
        supabase.from("profiles").select("id", { count: "exact", head: true }),
        supabase.from("mentor_profiles").select("rating").gt("rating", 0),
      ]);

      const ratings = ((ratingsRes.data as { rating: number }[] | null) || []).map((r) => r.rating);
      const averageRating = ratings.length
        ? ratings.reduce((sum, r) => sum + r, 0) / ratings.length
        : 0;

      return {
        mentorCount: mentorsRes.count || 0,
        sessionCount: bookingsRes.count || 0,
        userCount: profilesRes.count || 0,
        averageRating,
      };
    } catch {
      return { mentorCount: 0, sessionCount: 0, userCount: 0, averageRating: 0 };
    }
  },

  /** Learner: mentors matching any of their onboarding interests, ranked by rating. */
  getRecommendedMentors: async (
    supabase: SupabaseClient,
    interests: string[],
    page = 0,
    pageSize = 12,
  ): Promise<MentorProfileRow[]> => {
    try {
      const list = (interests || []).map((c) => String(c).trim()).filter(Boolean);
      if (!list.length) return [];

      const from = page * pageSize;
      const to = from + pageSize - 1;
      const orFilter = list.map((interest) => buildCategoryMatchOrFilter(interest)).join(",");

      const { data, error } = await supabase
        .from("mentor_profiles")
        .select(MENTOR_SELECT)
        .or(orFilter)
        .order("rating", { ascending: false })
        .range(from, to);
      if (error) throw error;
      return withoutFrozenMentors(data as unknown as MentorProfileRow[]).filter((mentor) =>
        list.some((interest) => mentorHasCategory(mentor.category, interest)),
      );
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  getMentorsByCategoryName: async (
    supabase: SupabaseClient,
    category: string,
    page = 0,
    pageSize = 12,
  ): Promise<MentorProfileRow[]> => {
    try {
      if (isOtherCategoryLabel(category)) {
        const fetchSize = Math.min(400, Math.max(80, (page + 2) * pageSize * 5));
        const { data, error } = await supabase
          .from("mentor_profiles")
          .select(MENTOR_SELECT)
          .order("rating", { ascending: false })
          .range(0, fetchSize - 1);
        if (error) throw error;

        const matched = withoutFrozenMentors(data as unknown as MentorProfileRow[]).filter((mentor) =>
          mentorHasCategory(mentor.category, OTHER_CATEGORY_LABEL),
        );
        const from = page * pageSize;
        return matched.slice(from, from + pageSize);
      }

      const from = page * pageSize;
      const to = from + pageSize - 1;
      const { data, error } = await supabase
        .from("mentor_profiles")
        .select(MENTOR_SELECT)
        .or(buildCategoryMatchOrFilter(category))
        .order("rating", { ascending: false })
        .range(from, to);
      if (error) throw error;
      return withoutFrozenMentors(data as unknown as MentorProfileRow[]).filter((mentor) =>
        mentorHasCategory(mentor.category, category),
      );
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  searchMentors: async (
    supabase: SupabaseClient,
    query: string,
    page = 0,
    pageSize = 20,
  ): Promise<MentorProfileRow[]> => {
    try {
      const from = page * pageSize;
      const to = from + pageSize - 1;
      const term = query.trim().toLowerCase();
      // Quoted so commas/parentheses in the search term don't get parsed as
      // PostgREST `.or()` condition separators (was a raw 400: PGRST100).
      const likeTerm = quotePostgrestFilterValue(`%${term}%`);

      const [fieldRes, nameRes] = await Promise.all([
        supabase
          .from("mentor_profiles")
          .select(MENTOR_SELECT)
          .or(`specialization.ilike.${likeTerm},category.ilike.${likeTerm},bio.ilike.${likeTerm}`)
          .order("rating", { ascending: false })
          .range(from, to),
        supabase.from("profiles").select("id").or(`name.ilike.${likeTerm},username.ilike.${likeTerm}`),
      ]);

      if (fieldRes.error) throw fieldRes.error;

      let results = withoutFrozenMentors(fieldRes.data as unknown as MentorProfileRow[]);

      if (nameRes.data?.length) {
        const existingIds = new Set(results.map((m) => m.id));
        const newIds = nameRes.data.map((p) => p.id).filter((id) => !existingIds.has(id));

        if (newIds.length) {
          const { data: byName } = await supabase
            .from("mentor_profiles")
            .select(MENTOR_SELECT)
            .in("id", newIds)
            .order("rating", { ascending: false });
          if (byName?.length) {
            results = [...results, ...withoutFrozenMentors(byName as unknown as MentorProfileRow[])];
          }
        }
      }

      return results;
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },
};
