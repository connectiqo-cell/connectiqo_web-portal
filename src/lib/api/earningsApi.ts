import { createClient } from "@/lib/supabase/client";
import { getSupabaseErrorMessage } from "@/lib/supabase/errorHandler";

export interface EarningRow {
  id: string;
  amount: string | number;
  status: string;
  created_at: string;
  booking_id: string | null;
  /** "booking" for 1:1 sessions, "campaign_win" for a brand's campaign video unlock. */
  source: string | null;
  notes: string | null;
  bookings: {
    id: string;
    learner_id: string;
    created_at: string;
    profiles: { name: string | null } | null;
  } | null;
}

/** Ported (subset used by the mentor earnings dashboard) from connectfront/src/api/earningsApi.js. */
export const earningsApi = {
  getEarningsByMentor: async (mentorId: string): Promise<EarningRow[]> => {
    const supabase = createClient();
    try {
      const { data, error } = await supabase
        .from("earnings")
        .select(
          `*, bookings ( id, learner_id, created_at, profiles!learner_id ( name ) )`,
        )
        .eq("mentor_id", mentorId)
        .neq("status", "pending")
        .order("created_at", { ascending: false });
      if (error) throw error;
      return (data as unknown as EarningRow[]) || [];
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  /** Last 7 days of credited earnings, grouped by day — powers the dashboard bar chart. */
  getEarningsByWeek: async (mentorId: string): Promise<{ date: string; amount: number }[]> => {
    const supabase = createClient();
    try {
      const today = new Date();
      const weekStart = new Date(today);
      weekStart.setDate(today.getDate() - 6);
      const startStr = weekStart.toISOString().split("T")[0];

      const { data, error } = await supabase
        .from("earnings")
        .select("amount, created_at")
        .eq("mentor_id", mentorId)
        .neq("status", "pending")
        .gte("created_at", startStr);
      if (error) throw error;

      const grouped: Record<string, number> = {};
      for (let i = 0; i < 7; i++) {
        const d = new Date(weekStart);
        d.setDate(weekStart.getDate() + i);
        grouped[d.toISOString().split("T")[0]] = 0;
      }
      (data || []).forEach((earning) => {
        const day = earning.created_at.split("T")[0];
        if (day in grouped) grouped[day] += parseFloat(String(earning.amount));
      });

      return Object.entries(grouped).map(([date, amount]) => ({ date, amount }));
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  /** Last 4 weeks of credited earnings, grouped by week-of-month — powers the Month chart. */
  getEarningsByMonth: async (mentorId: string): Promise<{ label: string; amount: number }[]> => {
    const supabase = createClient();
    try {
      const today = new Date();
      const start = new Date(today);
      start.setDate(today.getDate() - 27);
      const startStr = start.toISOString().split("T")[0];

      const { data, error } = await supabase
        .from("earnings")
        .select("amount, created_at")
        .eq("mentor_id", mentorId)
        .neq("status", "pending")
        .gte("created_at", startStr);
      if (error) throw error;

      const buckets = [0, 0, 0, 0];
      (data || []).forEach((earning) => {
        const day = new Date(earning.created_at);
        const daysAgo = Math.floor((today.getTime() - day.getTime()) / 86400000);
        const idx = Math.min(3, Math.max(0, 3 - Math.floor(daysAgo / 7)));
        buckets[idx] += parseFloat(String(earning.amount));
      });

      return buckets.map((amount, i) => ({ label: `W${i + 1}`, amount }));
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  /** Last 12 months of credited earnings, grouped by month — powers the Year chart. */
  getEarningsByYear: async (mentorId: string): Promise<{ label: string; amount: number }[]> => {
    const supabase = createClient();
    try {
      const today = new Date();
      const start = new Date(today.getFullYear(), today.getMonth() - 11, 1);
      const startStr = start.toISOString().split("T")[0];

      const { data, error } = await supabase
        .from("earnings")
        .select("amount, created_at")
        .eq("mentor_id", mentorId)
        .neq("status", "pending")
        .gte("created_at", startStr);
      if (error) throw error;

      const months: { key: string; label: string; amount: number }[] = [];
      for (let i = 11; i >= 0; i--) {
        const d = new Date(today.getFullYear(), today.getMonth() - i, 1);
        months.push({
          key: `${d.getFullYear()}-${d.getMonth()}`,
          label: d.toLocaleDateString("en-IN", { month: "short" }),
          amount: 0,
        });
      }
      const byKey = new Map(months.map((m) => [m.key, m]));
      (data || []).forEach((earning) => {
        const d = new Date(earning.created_at);
        const key = `${d.getFullYear()}-${d.getMonth()}`;
        const bucket = byKey.get(key);
        if (bucket) bucket.amount += parseFloat(String(earning.amount));
      });

      return months.map(({ label, amount }) => ({ label, amount }));
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },

  getTotalEarnings: async (mentorId: string): Promise<number> => {
    const supabase = createClient();
    try {
      const { data, error } = await supabase
        .from("earnings")
        .select("amount")
        .eq("mentor_id", mentorId)
        .eq("status", "completed");
      if (error) throw error;
      return (data || []).reduce((sum, e) => sum + parseFloat(String(e.amount)), 0);
    } catch (error) {
      throw new Error(getSupabaseErrorMessage(error));
    }
  },
};
