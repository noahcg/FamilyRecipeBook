import { headers } from "next/headers";
import { redirect } from "next/navigation";
import { requireUser } from "@/lib/auth";
import { getFirstBookId } from "@/lib/actions/books";
import { isAdminEmail } from "@/lib/admin";
import { AccountProvider } from "@/lib/context/AccountContext";
import { RouteHistoryTracker } from "@/components/layout/RouteHistoryTracker";
import { getEffectiveEntitlements } from "@/lib/entitlements";
import { createClient } from "@/lib/supabase/server";
import { requireProfileName } from "@/lib/profileCompletion";
import { getOfficialCollectionLibrary } from "@/lib/officialCollections";

export default async function AppLayout({
  children,
}: {
  children: React.ReactNode;
}) {
  // Ensure authenticated
  const user = await requireUser();
  // A free official collection is enough to use the app. Its readers do not
  // need to create a personal cookbook or acquire family membership first.
  const bookId = await getFirstBookId();
  if (!bookId && (await getOfficialCollectionLibrary()).length === 0) {
    redirect("/onboarding");
  }
  // New members provide their name on the same screen as their first
  // cookbook. Existing members only need to repair their missing name.
  const destination = (await headers()).get("x-home-cooked-destination") ?? "/app";
  await requireProfileName(user.id, destination);
  // Admin status is account-level, so it must be available on the global pages
  // (Home, All Recipes, …) that have no per-book context.
  const billing = await getEffectiveEntitlements(user.id);
  const supabase = await createClient();
  const { data: unitSettings } = await supabase.from("user_settings").select("metric_units").eq("user_id", user.id).maybeSingle();
  return (
    <AccountProvider isAdmin={isAdminEmail(user.email)} plan={billing.plan} initialMetricUnits={unitSettings?.metric_units ?? false}>
      <RouteHistoryTracker />
      {children}
    </AccountProvider>
  );
}
