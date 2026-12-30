import "server-only";

import type { User } from "@supabase/supabase-js";
import { needsProfileName } from "@/lib/profileCompletion";

// Layouts can be reused across navigations. Check the authenticated actor again
// on mutation, especially before the service-role cookbook insert.
export function accountChangeError(user: User, expectedUserId?: string) {
  if (expectedUserId !== undefined && user.id !== expectedUserId) {
    return "Your signed-in account changed. Refresh this page to continue.";
  }
  return null;
}

export async function onboardingAccessError(user: User, expectedUserId?: string): Promise<string | null> {
  const changed = accountChangeError(user, expectedUserId);
  if (changed) return changed;
  if (!user.email_confirmed_at) return "Verify your email before continuing.";
  try {
    return await needsProfileName(user.id)
      ? "Add a name or nickname before continuing."
      : null;
  } catch {
    return "We couldn’t check your profile. Please try again.";
  }
}
