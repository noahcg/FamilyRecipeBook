import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { isValidDisplayName } from "@/lib/validators/profile";

export const setupLabels = {
  unverified: "Awaiting verification",
  unnamed: "Needs a name",
  started: "Setup in progress",
  complete: "Setup complete",
  unknown: "Setup status unavailable",
} as const;
export type SetupStatus = keyof typeof setupLabels;

export function accountSetup(
  name: string | null,
  verified: boolean | undefined,
  completed: boolean | undefined,
) {
  const valid = isValidDisplayName(name);
  const status: SetupStatus = verified === undefined || completed === undefined ? "unknown"
    : !verified ? "unverified"
    : !valid ? "unnamed"
    : completed ? "complete" : "started";
  return { status, statusLabel: setupLabels[status], name: valid ? name.trim() : "" };
}

// PostgREST and GoTrue both paginate. Never label an account as incomplete
// simply because its completion or auth record fell off the first page.
export async function allRows<T>(fetchPage: (offset: number, limit: number) =>
  PromiseLike<{ data: T[] | null; error: unknown }>) {
  const rows: T[] = [];
  const limit = 500;
  for (;;) {
    const { data, error } = await fetchPage(rows.length, limit);
    if (error || !data) return { data: null, error: true };
    rows.push(...data);
    if (data.length < limit) return { data: rows, error: false };
  }
}

export async function loadAccounts(admin: SupabaseClient) {
  const [profiles, auth, completions, config] = await Promise.all([
    allRows((offset, limit) => admin.from("profiles").select("id,full_name,created_at")
      .order("created_at", { ascending: false }).order("id").range(offset, offset + limit - 1)),
    allRows(async (offset, limit) => {
      const { data, error } = await admin.auth.admin.listUsers({ page: offset / limit + 1, perPage: limit });
      return { data: data?.users ?? null, error };
    }),
    allRows((offset, limit) => admin.from("onboarding_completions").select("user_id,completed_at")
      .order("user_id").range(offset, offset + limit - 1)),
    admin.from("onboarding_config").select("started_at").eq("singleton", true).maybeSingle(),
  ]);
  const users = new Map(auth.data?.map((u) => [u.id, u]));
  const completion = new Map(completions.data?.map((row) => [row.user_id, row.completed_at]));
  const accounts = (profiles.data ?? []).map((profile) => {
    const user = users.get(profile.id);
    const state = accountSetup(profile.full_name, user && Boolean(user.email_confirmed_at),
      completions.error ? undefined : completion.has(profile.id));
    return {
      ...state, id: profile.id, email: user?.email ?? null,
      createdAt: user?.created_at, verifiedAt: user?.email_confirmed_at, completedAt: completion.get(profile.id),
    };
  });
  const startedAt = config.data?.started_at as string | undefined;
  const unavailable = profiles.error || auth.error || completions.error || !startedAt;
  return {
    accounts, unavailable, startedAt, profilesError: profiles.error,
    completed: unavailable ? null : accounts.filter((row) => row.status === "complete").length,
    newSetups: unavailable ? null : accounts.filter((row) => row.completedAt != null).length,
    weeks: unavailable ? [] : weeklySetups(accounts, startedAt),
  };
}

interface SetupDates {
  createdAt?: string;
  verifiedAt?: string;
  completedAt?: string | null;
}

// Use only accounts old enough to have had the full window. An unfinished
// signup from ten minutes ago should not depress a seven-day conversion rate.
export function weeklySetups(accounts: SetupDates[], startedAt: string, now = Date.now()) {
  const day = 86400000;
  const weeks = new Map<string, { week: string; dayTotal: number; dayDone: number; weekTotal: number; weekDone: number }>();
  for (const account of accounts) {
    if (!account.createdAt || !account.verifiedAt || Date.parse(account.createdAt) < Date.parse(startedAt)) continue;
    const start = Date.parse(account.verifiedAt);
    const end = account.completedAt ? Date.parse(account.completedAt) : Infinity;
    const monday = new Date(start);
    monday.setUTCDate(monday.getUTCDate() - (monday.getUTCDay() + 6) % 7);
    const week = monday.toISOString().slice(0, 10);
    const stats = weeks.get(week) ?? { week, dayTotal: 0, dayDone: 0, weekTotal: 0, weekDone: 0 };
    if (start + day <= now) {
      stats.dayTotal++;
      if (end >= start && end <= start + day) stats.dayDone++;
    }
    if (start + 7 * day <= now) {
      stats.weekTotal++;
      if (end >= start && end <= start + 7 * day) stats.weekDone++;
    }
    weeks.set(week, stats);
  }
  return [...weeks.values()].sort((a, b) => b.week.localeCompare(a.week)).slice(0, 8);
}
