import "server-only";

import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { isValidDisplayName } from "@/lib/validators/profile";

// Legacy profiles and provider metadata must meet exactly the same standard as
// a name submitted today. A failed read must never look like an empty field.
export async function getDisplayName(userId: string): Promise<string | null> {
  const supabase = await createClient();
  const { data, error } = await supabase.from("profiles").select("full_name").eq("id", userId).maybeSingle();
  if (error || !data) throw new Error("Unable to load your profile. Please try again.");
  return isValidDisplayName(data.full_name) ? data.full_name.trim() : null;
}

// An empty shelf can also belong to a returning member. Only skip the name
// field for completed accounts whose saved name still passes validation.
export async function getSetupProfile(userId: string) {
  const supabase = await createClient();
  const [name, { data }] = await Promise.all([
    getDisplayName(userId),
    supabase.rpc("has_completed_onboarding"),
  ]);
  return { name: name ?? "", returning: Boolean(name && data === true) };
}

export async function needsProfileName(userId: string): Promise<boolean> {
  return (await getDisplayName(userId)) === null;
}

export async function requireProfileName(userId: string, nextPath: string): Promise<void> {
  if (await needsProfileName(userId)) {
    redirect(`/complete-profile?next=${encodeURIComponent(nextPath)}`);
  }
}
